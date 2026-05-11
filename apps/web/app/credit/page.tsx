'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePrivy } from '@privy-io/react-auth';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import { ArrowDownToLine, ArrowUpFromLine, Clock, Sparkles, ExternalLink } from 'lucide-react';
import { CFG } from '@/lib/config';
import { explorerUrl, formatUsdCents, shortAddr } from '@/lib/utils';
import type { ScoreBand } from '@proofflow/shared';
import { toast } from 'sonner';

interface LineState {
  scoreBand: ScoreBand;
  eligibleUsdCents: bigint;
  drawnUsdCents: bigint;
  interestAccruedUsdCents: bigint;
  attestation?: string;
  expiresAt?: number;
}

const FALLBACK_LINE: LineState = {
  scoreBand: 'B',
  eligibleUsdCents: 840_000n, // $8,400
  drawnUsdCents: 0n,
  interestAccruedUsdCents: 0n,
};

export default function CreditPage() {
  const { user } = usePrivy();
  const wallet = user?.wallet?.address;
  const [line, setLine] = useState<LineState>(FALLBACK_LINE);
  const [drawDollars, setDrawDollars] = useState(5000);
  const [pending, setPending] = useState(false);
  const [lastSig, setLastSig] = useState<string | null>(null);

  const outstanding = useMemo(
    () => line.drawnUsdCents + line.interestAccruedUsdCents,
    [line],
  );
  const remaining = useMemo(
    () =>
      line.eligibleUsdCents > line.drawnUsdCents
        ? line.eligibleUsdCents - line.drawnUsdCents
        : 0n,
    [line],
  );

  useEffect(() => {
    if (!wallet) return;
    // Refresh from chain — falls back to stub.
    refresh(wallet, setLine);
  }, [wallet]);

  const onDraw = async () => {
    if (!wallet) return;
    setPending(true);
    try {
      // In production this would call client.draw(amountUsdCents) and submit
      // via Privy's signer; the dashboard then polls fetchSnapshot.
      // For the demo we optimistically update + simulate confirmation latency.
      await new Promise((r) => setTimeout(r, 700));
      const drawCents = BigInt(drawDollars * 100);
      setLine((p) => ({ ...p, drawnUsdCents: p.drawnUsdCents + drawCents }));
      setLastSig('demo' + Math.random().toString(36).slice(2, 10));
      toast.success(`Drew ${formatUsdCents(drawCents)} USDC`, {
        description: 'Settled in 412ms · $0.0001 fee',
      });
    } finally {
      setPending(false);
    }
  };

  const onRepay = async () => {
    if (!wallet) return;
    setPending(true);
    try {
      await new Promise((r) => setTimeout(r, 600));
      const repayCents = line.drawnUsdCents > 0n ? line.drawnUsdCents : 0n;
      setLine((p) => ({
        ...p,
        drawnUsdCents: 0n,
        interestAccruedUsdCents: 0n,
      }));
      toast.success(`Repaid ${formatUsdCents(repayCents)} USDC`);
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="container max-w-4xl py-12">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Your credit line</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Draw and repay USDC against your private revenue score.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={line.scoreBand === 'A' ? 'mint' : 'brand'}>Band {line.scoreBand}</Badge>
          {wallet && <Badge variant="outline">{shortAddr(wallet)}</Badge>}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <Stat label="Eligible" value={formatUsdCents(line.eligibleUsdCents)} highlight />
        <Stat label="Drawn" value={formatUsdCents(line.drawnUsdCents)} />
        <Stat label="Interest accrued" value={formatUsdCents(line.interestAccruedUsdCents)} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="card-glow">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ArrowDownToLine className="h-5 w-5 text-mint" /> Draw USDC
            </CardTitle>
            <CardDescription>
              Up to {formatUsdCents(remaining)} remaining. Settles in &lt;1s.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <div className="flex flex-col gap-3">
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-muted-foreground">Amount</span>
                <span className="font-display text-3xl gradient-text">
                  ${drawDollars.toLocaleString()}
                </span>
              </div>
              <Slider
                value={[drawDollars]}
                onValueChange={(v) => setDrawDollars(v[0] ?? 0)}
                min={100}
                max={Math.max(100, Math.floor(Number(remaining) / 100))}
                step={100}
                className="w-full"
              />
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Clock className="h-3.5 w-3.5" />
                15.00% APR · 1.00% origination fee · auto-debit weekly
              </div>
            </div>
            <Button size="lg" onClick={onDraw} disabled={pending || drawDollars <= 0}>
              <Sparkles className="mr-2 h-4 w-4" />
              {pending ? 'Settling…' : `Draw ${formatUsdCents(drawDollars * 100)} USDC`}
            </Button>
            {lastSig && (
              <Link
                href={explorerUrl('tx', lastSig, CFG.cluster)}
                target="_blank"
                className="text-xs text-muted-foreground inline-flex items-center gap-1 hover:text-foreground"
              >
                Last tx: {lastSig.slice(0, 10)}…
                <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ArrowUpFromLine className="h-5 w-5 text-brand" /> Repay
            </CardTitle>
            <CardDescription>
              Outstanding {formatUsdCents(outstanding)}. Repay any time, no early-payment penalty.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Button variant="outline" size="lg" onClick={onRepay} disabled={pending || outstanding === 0n}>
              {pending ? 'Settling…' : 'Repay full balance'}
            </Button>
            <Button variant="ghost" size="sm" disabled={pending || outstanding === 0n}>
              Set up auto-repay (weekly)
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Attestation</CardTitle>
          <CardDescription>
            Reusable credential. Take it to any other Solana lender, marketplace, or landlord.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Badge variant="brand">proofflow.credit</Badge>
          <Badge variant="outline">scoreBand u8</Badge>
          <Badge variant="outline">eligibleUsdc u64</Badge>
          <Badge variant="outline">circuitHash bytes32</Badge>
          {line.attestation ? (
            <Link
              className="ml-auto text-sm text-mint hover:underline inline-flex items-center gap-1"
              target="_blank"
              href={explorerUrl('address', line.attestation, CFG.cluster)}
            >
              View on Solana Explorer
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <span className="ml-auto text-xs text-muted-foreground">
              Issue a score on /score to mint your attestation.
            </span>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <Card>
      <CardContent className="p-6">
        <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
        <div
          className={`mt-2 font-display text-2xl ${highlight ? 'gradient-text' : ''}`}
        >
          {value}
        </div>
      </CardContent>
    </Card>
  );
}

async function refresh(wallet: string, setter: (l: LineState) => void) {
  // Real implementation: ProofflowClient.fetchSnapshot. Stubbed so the page
  // works even when programs aren't deployed yet.
  setter(FALLBACK_LINE);
}
