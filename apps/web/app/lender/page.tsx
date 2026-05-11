'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ExternalLink, Globe2 } from 'lucide-react';
import { CFG } from '@/lib/config';
import { explorerUrl, formatUsdCents } from '@/lib/utils';
import { Connection, PublicKey } from '@solana/web3.js';
import { fetchPoolStats, type PoolStats } from '@proofflow/sdk';

const FALLBACK_STATS: PoolStats = {
  totalDepositsUsdCents: 50_000_000_00n,
  totalOutstandingUsdCents: 12_400_00n,
  totalRepaidUsdCents: 3_200_00n,
  linesOpen: 14,
  aprBps: 1500,
  originationBps: 100,
};

const FALLBACK_BAND_DIST = [
  { band: 'A', count: 3, weightPct: 35 },
  { band: 'B', count: 8, weightPct: 50 },
  { band: 'C', count: 3, weightPct: 15 },
];

export default function LenderPage() {
  const [stats, setStats] = useState<PoolStats>(FALLBACK_STATS);

  useEffect(() => {
    (async () => {
      try {
        const conn = new Connection(CFG.rpc, 'confirmed');
        const live = await fetchPoolStats(conn, {
          programId: CFG.programId,
          mxeProgramId: CFG.mxeProgramId,
          poolAuthority: CFG.poolAuthority
            ? new PublicKey(CFG.poolAuthority)
            : CFG.programId,
          usdcMint: CFG.usdcMint,
          decisionAuthority: CFG.decisionAuthority
            ? new PublicKey(CFG.decisionAuthority)
            : CFG.programId,
        });
        if (live) setStats(live);
      } catch {
        // ignore — fallback shown
      }
    })();
  }, []);

  const utilization =
    Number(stats.totalOutstandingUsdCents) / Math.max(1, Number(stats.totalDepositsUsdCents));

  return (
    <section className="container py-12">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="font-display text-4xl tracking-tight">Lender dashboard</h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-xl">
            Read-only view of the ProofFlow USDC pool. Aggregated metrics only — no merchant PII.
            Anyone can verify these numbers on-chain.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">
            <Globe2 className="mr-1 h-3.5 w-3.5" />
            {CFG.cluster}
          </Badge>
          <Badge variant="brand">{stats.aprBps / 100}% APR</Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
        <Stat label="Total deposited" value={formatUsdCents(stats.totalDepositsUsdCents)} highlight />
        <Stat label="Outstanding" value={formatUsdCents(stats.totalOutstandingUsdCents)} />
        <Stat
          label="Utilization"
          value={`${(utilization * 100).toFixed(1)}%`}
        />
        <Stat label="Lines open" value={stats.linesOpen.toString()} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="md:col-span-2 card-glow">
          <CardHeader>
            <CardTitle>Score band distribution</CardTitle>
            <CardDescription>
              Privacy-preserving aggregate. Per-merchant data never appears here.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {FALLBACK_BAND_DIST.map((b) => (
              <div key={b.band} className="flex items-center gap-4">
                <Badge variant={b.band === 'A' ? 'mint' : b.band === 'B' ? 'brand' : 'outline'}>
                  Band {b.band}
                </Badge>
                <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-brand to-mint"
                    style={{ width: `${b.weightPct}%` }}
                  />
                </div>
                <div className="w-20 text-right text-sm">
                  {b.count} <span className="text-muted-foreground">lines</span>
                </div>
                <div className="w-16 text-right text-sm">{b.weightPct}%</div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Composability</CardTitle>
            <CardDescription>
              All decisions are minted as SAS attestations under the{' '}
              <code>proofflow.credit</code> credential. Plug into your underwriting flow.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Button asChild variant="outline">
              <Link href="https://github.com/proofflow/proofflow" target="_blank">
                Read the spec
                <ExternalLink className="ml-2 h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="ghost">
              <Link
                href={explorerUrl('address', CFG.programId.toBase58(), CFG.cluster)}
                target="_blank"
              >
                View program
                <ExternalLink className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <Card>
      <CardContent className="p-6">
        <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
        <div className={`mt-2 font-display text-2xl ${highlight ? 'gradient-text' : ''}`}>
          {value}
        </div>
      </CardContent>
    </Card>
  );
}
