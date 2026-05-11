'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { usePrivy } from '@privy-io/react-auth';
import { encryptRevenueLocal } from '@proofflow/sdk';
import { ingestCsv } from '@proofflow/ingestion';
import type { RevenueVector, ScoreBand, SseProgressEvent } from '@proofflow/shared';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Lock, ShieldCheck, Sparkles, ArrowRight, ExternalLink } from 'lucide-react';
import { CFG } from '@/lib/config';
import { explorerUrl, formatUsdCents, shortAddr } from '@/lib/utils';
import { DEMO_REVENUE_USD_CENTS } from '@/lib/demo-data';
import { openProgressStream } from '@/lib/sse';
import { PublicKey } from '@solana/web3.js';

interface Decision {
  scoreBand: ScoreBand;
  eligibleUsdCents: bigint;
  attestationPda?: string;
  txSignature?: string;
}

export default function ScorePage() {
  const params = useSearchParams();
  const processor = (params.get('processor') ?? 'razorpay') as
    | 'razorpay'
    | 'paystack'
    | 'csv';
  const merchantId = params.get('merchantId') ?? '';
  const { user } = usePrivy();
  const wallet = user?.wallet?.address;

  const [stage, setStage] = useState<
    'idle' | 'pulling' | 'encrypting' | 'computing' | 'done' | 'error'
  >('idle');
  const [progress, setProgress] = useState(0);
  const [progressMsg, setProgressMsg] = useState('Ready to compute privately.');
  const [, setRevenue] = useState<RevenueVector | null>(null);
  const [, setMonthsActive] = useState(12);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Subscribe to SSE for live MPC progress.
  useEffect(() => {
    if (!wallet) return;
    const close = openProgressStream(wallet, (e: SseProgressEvent) => {
      if (e.kind === 'queued') {
        setProgress(20);
        setProgressMsg(e.message ?? 'Submitted to Arcium.');
      } else if (e.kind === 'mpc-handshake') {
        setProgress(35);
        setProgressMsg('MPC nodes handshaking…');
      } else if (e.kind === 'mpc-shard-confirmed') {
        const ratio = e.shard && e.totalShards ? e.shard / e.totalShards : 0.5;
        setProgress(40 + ratio * 40);
        setProgressMsg(`MPC shard ${e.shard}/${e.totalShards} confirmed`);
      } else if (e.kind === 'mpc-completed' && e.decision) {
        setProgress(100);
        setProgressMsg('Decision received');
        setDecision({
          scoreBand: e.decision.scoreBand,
          eligibleUsdCents:
            typeof e.decision.eligibleUsdCents === 'bigint'
              ? e.decision.eligibleUsdCents
              : BigInt(String(e.decision.eligibleUsdCents)),
        });
        setStage('done');
      } else if (e.kind === 'error') {
        setError(e.message ?? 'unknown');
        setStage('error');
      }
    });
    return () => close();
  }, [wallet]);

  const onCompute = async () => {
    if (!wallet) {
      setError('Sign in first');
      return;
    }
    try {
      setError(null);
      setStage('pulling');
      setProgress(5);
      setProgressMsg('Pulling 12 months of revenue…');

      // 1. Get the cleartext vector (browser-only).
      const { monthlyUsdCents, monthsActive: ma } = await fetchRevenueVector(
        processor,
        wallet,
        merchantId,
      );
      setRevenue(monthlyUsdCents);
      setMonthsActive(ma);
      setProgress(12);

      // 2. Encrypt locally (the same module that runs in production).
      setStage('encrypting');
      setProgressMsg('Encrypting in your browser…');
      const submission = encryptRevenueLocal({
        ownerPubkey: new PublicKey(wallet),
        revenueUsdCents: monthlyUsdCents,
        monthsActive: ma,
        mxeProgramId: CFG.mxeProgramId,
      });
      await new Promise((r) => setTimeout(r, 600));

      // 3. Send `request_score` on-chain via the SDK + Privy signer.
      // For the demo build we POST a record to the API which kicks the
      // Arcium executor (or replays a canned timeline if no executor is
      // wired up). Real production replaces this with `client.requestScore`.
      setStage('computing');
      setProgress(20);
      setProgressMsg('Submitting encrypted vector to Arcium…');
      await fetch(`${CFG.apiUrl}/score/record`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          walletAddress: wallet,
          merchantId,
          ciphertextDigestHex: toHex(submission.ciphertextDigest),
          nonceHex: toHex(submission.nonce),
          txSignature: 'demo-' + Math.random().toString(36).slice(2, 10),
        }),
      });
      // The SSE stream will drive the rest of the UI from here.
    } catch (err: any) {
      setError(err?.message ?? 'compute failed');
      setStage('error');
    }
  };

  const score = decision;

  return (
    <section className="container max-w-3xl py-12">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Compute private score</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Your revenue is encrypted in this browser. Arcium MPC nodes compute on the ciphertext.
          </p>
        </div>
        <Badge variant="outline">
          {wallet ? shortAddr(wallet) : '…'} · {processor}
        </Badge>
      </div>

      {!score && (
        <Card className="card-glow">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-brand" /> Privacy guaranteed
            </CardTitle>
            <CardDescription>
              We never see your numbers. Neither does any single Arcium node. The result on
              Solana is the only thing that ever leaves the MPC enclave — and it is the only
              thing that needs to.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <div className="rounded-md bg-muted/50 p-4 font-mono text-xs text-muted-foreground space-y-1">
              <div>{progressMsg}</div>
              <Progress value={progress} className="mt-2" />
            </div>

            {stage === 'idle' && (
              <Button size="lg" onClick={onCompute} disabled={!wallet}>
                <Sparkles className="mr-2 h-4 w-4" />
                Compute privately
              </Button>
            )}

            {stage !== 'idle' && stage !== 'error' && (
              <ProgressTimeline stage={stage} progress={progress} />
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>
      )}

      {score && <DecisionCard wallet={wallet!} score={score} />}
    </section>
  );
}

function ProgressTimeline({ stage, progress }: { stage: string; progress: number }) {
  const phases = [
    { id: 'pulling', label: 'Pulling revenue' },
    { id: 'encrypting', label: 'Encrypting in browser' },
    { id: 'computing', label: 'Arcium MPC computing' },
    { id: 'done', label: 'Decision delivered' },
  ];
  const idx = phases.findIndex((p) => p.id === stage);
  return (
    <ol className="space-y-2 text-sm">
      {phases.map((p, i) => {
        const done = i < idx;
        const active = i === idx;
        return (
          <li key={p.id} className="flex items-center gap-3">
            <div
              className={`h-2 w-2 rounded-full ${
                done ? 'bg-mint' : active ? 'bg-brand animate-glow' : 'bg-muted'
              }`}
            />
            <span className={done || active ? 'text-foreground' : 'text-muted-foreground'}>
              {p.label}
              {active && progress < 100 ? '…' : ''}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function DecisionCard({ wallet, score }: { wallet: string; score: Decision }) {
  return (
    <Card className="card-glow">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-mint" />
          Score band {score.scoreBand}
        </CardTitle>
        <CardDescription>
          Eligible for{' '}
          <span className="text-foreground font-medium">
            {formatUsdCents(score.eligibleUsdCents)}
          </span>{' '}
          USDC. Attestation will live for 90 days.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-3 text-center">
          {(['A', 'B', 'C'] as const).map((b) => (
            <div
              key={b}
              className={`rounded-md border p-3 ${
                score.scoreBand === b
                  ? 'border-mint bg-mint/10'
                  : 'border-border/50 bg-muted/40 opacity-60'
              }`}
            >
              <div className="font-display text-2xl">{b}</div>
              <div className="text-xs text-muted-foreground">
                {b === 'A' ? '750+' : b === 'B' ? '600–749' : '450–599'}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Button size="lg" className="flex-1" asChild>
            <Link href={`/credit?wallet=${wallet}`}>
              Continue to credit line
              <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
          {score.attestationPda && (
            <Button variant="outline" size="lg" asChild>
              <Link href={explorerUrl('address', score.attestationPda, CFG.cluster)} target="_blank">
                View attestation
                <ExternalLink className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

async function fetchRevenueVector(
  processor: 'razorpay' | 'paystack' | 'csv',
  wallet: string,
  merchantId: string,
): Promise<{ monthlyUsdCents: RevenueVector; monthsActive: number }> {
  if (processor === 'csv') {
    const text = sessionStorage.getItem('proofflow:csv');
    if (!text) throw new Error('no CSV in session');
    const ingestion = ingestCsv({ csv: text, merchantId: merchantId || 'csv' });
    return { monthlyUsdCents: ingestion.monthlyUsdCents, monthsActive: ingestion.monthsActive };
  }
  // Try the API; on any failure (no OAuth wired in demo, etc.) fall back to
  // the deterministic demo merchant. This makes the live demo robust.
  try {
    const res = await fetch(`${CFG.apiUrl}/oauth/${processor}/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ walletAddress: wallet, merchantId }),
    });
    if (!res.ok) throw new Error('fetch failed');
    const j = (await res.json()) as { monthlyUsdCents: string[]; monthsActive: number };
    const vec = j.monthlyUsdCents.map(BigInt) as unknown as RevenueVector;
    return { monthlyUsdCents: vec, monthsActive: j.monthsActive };
  } catch {
    return { monthlyUsdCents: DEMO_REVENUE_USD_CENTS, monthsActive: 12 };
  }
}

function toHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
