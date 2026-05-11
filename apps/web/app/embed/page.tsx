'use client';

/**
 * Iframe-friendly minimal score flow for partner embeds (PSPs, marketplaces).
 *
 * Loaded by `/public/embed.js` in a sandboxed iframe. We:
 *   1. Read partner / merchantId / theme from query params.
 *   2. Render a one-click "Estimate private credit" CTA.
 *   3. On click: pull revenue (via existing OAuth or CSV in session), encrypt
 *      in-iframe, post to the API.
 *   4. postMessage lifecycle events to the parent window so the partner can
 *      react (close modal, redirect to credit, log analytics).
 *
 * The iframe never reads or writes the parent's DOM. The parent never sees
 * cleartext revenue.
 */
import { useEffect, useMemo, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { encryptRevenueLocal } from '@proofflow/sdk';
import type { ScoreBand, SseProgressEvent } from '@proofflow/shared';
import { Keypair, PublicKey } from '@solana/web3.js';
import { CFG } from '@/lib/config';
import { DEMO_REVENUE_USD_CENTS } from '@/lib/demo-data';
import { openProgressStream } from '@/lib/sse';
import { formatUsdCents } from '@/lib/utils';

type Stage = 'idle' | 'pulling' | 'encrypting' | 'computing' | 'done' | 'error';

function postToParent(parent: string, payload: Record<string, unknown>) {
  if (typeof window === 'undefined' || !window.parent) return;
  try {
    window.parent.postMessage({ source: 'proofflow', ...payload }, parent || '*');
  } catch {
    /* ignore cross-origin throw */
  }
}

function EmbedInner() {
  const params = useSearchParams();
  const partner = params.get('partner') ?? 'unknown';
  const merchantId = params.get('merchantId') ?? '';
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  const currency = (params.get('currency') ?? 'USD').toUpperCase();
  const parentOrigin = params.get('parent') ?? '*';

  const [stage, setStage] = useState<Stage>('idle');
  const [progressMsg, setProgressMsg] = useState('Estimate private credit in 30 seconds.');
  const [scoreBand, setScoreBand] = useState<ScoreBand | null>(null);
  const [eligibleCents, setEligibleCents] = useState<bigint | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Synthetic per-iframe wallet — partner + merchantId seeds a deterministic
  // ed25519 keypair so the SSE channel is consistent across reloads. The
  // merchant's real Solana pubkey is bound on the full app when they click
  // "Continue to draw on ProofFlow".
  const sessionWallet = useMemo(() => deriveSessionWallet(partner, merchantId), [partner, merchantId]);

  useEffect(() => {
    postToParent(parentOrigin, { type: 'ready', partner, merchantId });
  }, [parentOrigin, partner, merchantId]);

  // Auto-resize: tell the host what height to give us.
  useEffect(() => {
    if (!rootRef.current) return;
    const ro = new ResizeObserver(() => {
      if (!rootRef.current) return;
      const height = Math.ceil(rootRef.current.getBoundingClientRect().height) + 16;
      postToParent(parentOrigin, { type: 'resize', height });
    });
    ro.observe(rootRef.current);
    return () => ro.disconnect();
  }, [parentOrigin]);

  // SSE progress
  useEffect(() => {
    const close = openProgressStream(sessionWallet, (e: SseProgressEvent) => {
      if (e.kind === 'queued') setProgressMsg('Submitted to Arcium.');
      else if (e.kind === 'mpc-handshake') setProgressMsg('MPC nodes handshaking…');
      else if (e.kind === 'mpc-shard-confirmed')
        setProgressMsg(`MPC shard ${e.shard}/${e.totalShards} confirmed`);
      else if (e.kind === 'mpc-completed' && e.decision) {
        const elig =
          typeof e.decision.eligibleUsdCents === 'bigint'
            ? e.decision.eligibleUsdCents
            : BigInt(String(e.decision.eligibleUsdCents));
        setScoreBand(e.decision.scoreBand);
        setEligibleCents(elig);
        setStage('done');
        postToParent(parentOrigin, {
          type: 'scored',
          partner,
          merchantId,
          scoreBand: e.decision.scoreBand,
          eligibleUsdCents: elig.toString(),
        });
      } else if (e.kind === 'error') {
        setError(e.message ?? 'unknown');
        setStage('error');
        postToParent(parentOrigin, { type: 'error', message: e.message ?? 'unknown' });
      }
    });
    return () => close();
  }, [sessionWallet, parentOrigin, partner, merchantId]);

  const onCompute = async () => {
    try {
      setError(null);
      setStage('pulling');
      setProgressMsg('Pulling 12 months of revenue…');
      const { monthlyUsdCents, monthsActive } = await fetchRevenue(partner, merchantId);

      setStage('encrypting');
      setProgressMsg('Encrypting in your browser…');
      const submission = encryptRevenueLocal({
        ownerPubkey: new PublicKey(sessionWallet),
        revenueUsdCents: monthlyUsdCents,
        monthsActive,
        mxeProgramId: CFG.mxeProgramId,
      });

      setStage('computing');
      setProgressMsg('Submitting encrypted vector to Arcium…');
      await fetch(`${CFG.apiUrl}/score/record`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          walletAddress: sessionWallet,
          merchantId,
          ciphertextDigestHex: hex(submission.ciphertextDigest),
          nonceHex: hex(submission.nonce),
          txSignature: 'embed-' + Math.random().toString(36).slice(2, 10),
        }),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'compute failed';
      setError(msg);
      setStage('error');
      postToParent(parentOrigin, { type: 'error', message: msg });
    }
  };

  const isDone = stage === 'done' && scoreBand && eligibleCents != null;

  return (
    <div
      ref={rootRef}
      style={{
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial',
        background: theme === 'dark' ? '#0b0b10' : '#ffffff',
        color: theme === 'dark' ? '#f7f7fa' : '#0b0b10',
        padding: 24,
        borderRadius: 12,
        border: theme === 'dark' ? '1px solid #1f2030' : '1px solid #e6e6ee',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span
          style={{
            display: 'inline-block',
            width: 6,
            height: 6,
            borderRadius: 999,
            background: '#34d399',
          }}
        />
        <span style={{ fontSize: 12, opacity: 0.75 }}>
          ProofFlow · private credit · {partner}
        </span>
      </div>

      {!isDone && (
        <>
          <h2 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 600 }}>
            Get a credit estimate without showing your numbers
          </h2>
          <p style={{ margin: '0 0 16px', fontSize: 14, opacity: 0.75 }}>
            We encrypt your revenue in this browser. The Arcium MPC network computes on the
            ciphertext. Only the score band leaves the enclave.
          </p>

          <div
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: 12,
              opacity: 0.7,
              marginBottom: 12,
            }}
          >
            {progressMsg}
          </div>

          <button
            onClick={onCompute}
            disabled={stage !== 'idle' && stage !== 'error'}
            style={{
              appearance: 'none',
              border: 0,
              padding: '10px 18px',
              borderRadius: 10,
              background: '#9945ff',
              color: '#ffffff',
              fontSize: 14,
              fontWeight: 600,
              cursor: stage === 'idle' || stage === 'error' ? 'pointer' : 'progress',
              opacity: stage === 'idle' || stage === 'error' ? 1 : 0.7,
            }}
          >
            {stage === 'idle' || stage === 'error'
              ? 'Estimate privately'
              : 'Computing…'}
          </button>

          {error && (
            <p style={{ marginTop: 12, fontSize: 13, color: '#ef4444' }}>{error}</p>
          )}
        </>
      )}

      {isDone && eligibleCents != null && scoreBand && (
        <div>
          <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 4 }}>You qualify for</div>
          <div style={{ fontSize: 28, fontWeight: 700, marginBottom: 4 }}>
            {currency === 'USD'
              ? formatUsdCents(eligibleCents)
              : displayLocal(eligibleCents, currency)}
          </div>
          <div style={{ fontSize: 13, opacity: 0.75, marginBottom: 16 }}>
            Score band <strong>{scoreBand}</strong> · Attestation valid 90 days
          </div>
          <a
            href={`${CFG.appUrl}/score?partner=${partner}&merchantId=${encodeURIComponent(merchantId)}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-block',
              padding: '10px 18px',
              borderRadius: 10,
              background: '#34d399',
              color: '#0b0b10',
              fontSize: 14,
              fontWeight: 600,
              textDecoration: 'none',
            }}
          >
            Continue to draw on ProofFlow →
          </a>
        </div>
      )}
    </div>
  );
}

export default function EmbedPage() {
  return (
    <Suspense>
      <EmbedInner />
    </Suspense>
  );
}

async function fetchRevenue(
  partner: string,
  merchantId: string,
): Promise<{ monthlyUsdCents: import('@proofflow/shared').RevenueVector; monthsActive: number }> {
  // Try the partner pull endpoint; fall back to demo data so the embed never
  // dead-ends in a sandboxed iframe.
  const processor =
    partner === 'razorpay' || partner === 'paystack' ? partner : null;
  if (processor) {
    try {
      const res = await fetch(`${CFG.apiUrl}/oauth/${processor}/pull`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ merchantId }),
      });
      if (res.ok) {
        const j = (await res.json()) as { monthlyUsdCents: string[]; monthsActive: number };
        return {
          monthlyUsdCents: j.monthlyUsdCents.map(BigInt) as unknown as import(
            '@proofflow/shared'
          ).RevenueVector,
          monthsActive: j.monthsActive,
        };
      }
    } catch {
      /* fallthrough */
    }
  }
  return { monthlyUsdCents: DEMO_REVENUE_USD_CENTS, monthsActive: 12 };
}

function hex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

function deriveSessionWallet(partner: string, merchantId: string): string {
  const seed = `embed:${partner}:${merchantId || 'anon'}`;
  const seedBytes = new Uint8Array(32);
  for (let i = 0; i < seed.length && i < 32; i++) {
    seedBytes[i] = seed.charCodeAt(i) & 0xff;
  }
  return Keypair.fromSeed(seedBytes).publicKey.toBase58();
}

function displayLocal(usdCents: bigint, currency: string): string {
  const usd = Number(usdCents) / 100;
  const rate =
    currency === 'INR' ? 83 : currency === 'NGN' ? 1540 : currency === 'BRL' ? 5.1 : 1;
  const local = usd * rate;
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(local);
}
