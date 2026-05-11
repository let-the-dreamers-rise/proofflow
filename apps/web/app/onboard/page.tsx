'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { usePrivy } from '@privy-io/react-auth';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowRight, CheckCircle2, Lock, Loader2 } from 'lucide-react';
import { CFG } from '@/lib/config';

type Stage = 'auth' | 'pick' | 'connecting' | 'paystack-key' | 'csv';

export default function OnboardPage() {
  const { ready, authenticated, login, user } = usePrivy();
  const router = useRouter();
  const [stage, setStage] = useState<Stage>('auth');
  const [paystackKey, setPaystackKey] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    setStage(authenticated ? 'pick' : 'auth');
  }, [ready, authenticated]);

  const wallet = user?.wallet?.address;

  return (
    <section className="container max-w-2xl py-12">
      <Stepper stage={stage} />

      {stage === 'auth' && (
        <Card className="card-glow">
          <CardHeader>
            <CardTitle>Sign in</CardTitle>
            <CardDescription>
              Use a passkey, email, or your existing Solana wallet. Privy creates an embedded
              wallet on-the-fly so you don&apos;t need a seed phrase.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Button onClick={() => login()} size="lg">
              Continue with Privy
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <p className="text-xs text-muted-foreground">
              By continuing you agree to our open-source terms. We never collect your processor
              passwords; OAuth happens directly with the provider.
            </p>
          </CardContent>
        </Card>
      )}

      {stage === 'pick' && (
        <div className="grid grid-cols-1 gap-4">
          <Card className="cursor-pointer hover:border-brand transition" onClick={() => connectRazorpay(wallet, setStage, setError)}>
            <CardContent className="p-6 flex items-center gap-4">
              <div className="h-12 w-12 rounded-md bg-[#3395FF]/15 flex items-center justify-center text-[#3395FF] font-display text-2xl">R</div>
              <div className="flex-1">
                <div className="font-medium">I sell on Razorpay</div>
                <div className="text-sm text-muted-foreground">India · OAuth · read-only</div>
              </div>
              <Badge variant="brand">Recommended</Badge>
            </CardContent>
          </Card>

          <Card className="cursor-pointer hover:border-mint transition" onClick={() => setStage('paystack-key')}>
            <CardContent className="p-6 flex items-center gap-4">
              <div className="h-12 w-12 rounded-md bg-[#0BA4DB]/15 flex items-center justify-center text-[#0BA4DB] font-display text-2xl">P</div>
              <div className="flex-1">
                <div className="font-medium">I sell on Paystack</div>
                <div className="text-sm text-muted-foreground">
                  Africa · paste your secret key
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="cursor-pointer hover:border-foreground/40 transition" onClick={() => setStage('csv')}>
            <CardContent className="p-6 flex items-center gap-4">
              <div className="h-12 w-12 rounded-md bg-muted flex items-center justify-center font-display text-2xl">↑</div>
              <div className="flex-1">
                <div className="font-medium">Upload a CSV</div>
                <div className="text-sm text-muted-foreground">
                  Use any processor or accounting export
                </div>
              </div>
            </CardContent>
          </Card>

          <p className="mt-2 text-xs text-muted-foreground flex items-center gap-2">
            <Lock className="h-3.5 w-3.5" />
            Your numbers are encrypted in your browser before anything leaves your device.
          </p>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      )}

      {stage === 'paystack-key' && (
        <Card className="card-glow">
          <CardHeader>
            <CardTitle>Connect Paystack</CardTitle>
            <CardDescription>
              Paste your <code>sk_test_*</code> or <code>sk_live_*</code> secret key. We use it
              once to fetch your transaction list, then discard it.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <input
              className="h-12 rounded-md border border-input bg-background px-4 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              placeholder="sk_test_..."
              value={paystackKey}
              onChange={(e) => setPaystackKey(e.target.value)}
            />
            <Button
              disabled={!paystackKey || !wallet}
              onClick={() => connectPaystack(wallet!, paystackKey, router, setError)}
              size="lg"
            >
              Connect
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </CardContent>
        </Card>
      )}

      {stage === 'csv' && (
        <Card className="card-glow">
          <CardHeader>
            <CardTitle>Upload revenue CSV</CardTitle>
            <CardDescription>
              Columns: <code>amount, currency, captured_at</code>. We bucket by month, normalize
              to USD, and encrypt locally.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <input
              type="file"
              accept=".csv"
              className="text-sm"
              onChange={(e) => csvUpload(e, wallet, router)}
            />
            <p className="text-xs text-muted-foreground">
              CSV is parsed in your browser. We never upload it to any server.
            </p>
          </CardContent>
        </Card>
      )}

      {stage === 'connecting' && (
        <Card className="card-glow">
          <CardContent className="p-10 flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-brand" />
            <div className="font-medium">Redirecting to processor…</div>
            <p className="text-sm text-muted-foreground">Sign in with your processor account.</p>
          </CardContent>
        </Card>
      )}
    </section>
  );
}

function Stepper({ stage }: { stage: Stage }) {
  const steps = ['Sign in', 'Connect processor', 'Compute private score'];
  const idx = stage === 'auth' ? 0 : stage === 'pick' || stage === 'paystack-key' || stage === 'csv' ? 1 : 1;
  return (
    <div className="mb-8 flex items-center gap-3 text-sm">
      {steps.map((s, i) => (
        <div key={s} className="flex items-center gap-2">
          <div
            className={`h-6 w-6 rounded-full flex items-center justify-center text-xs ${
              i <= idx ? 'bg-brand text-primary-foreground' : 'bg-muted text-muted-foreground'
            }`}
          >
            {i < idx ? <CheckCircle2 className="h-4 w-4" /> : i + 1}
          </div>
          <span className={i <= idx ? 'text-foreground' : 'text-muted-foreground'}>{s}</span>
          {i < steps.length - 1 && <div className="w-10 h-px bg-border mx-2" />}
        </div>
      ))}
    </div>
  );
}

async function connectRazorpay(
  wallet: string | undefined,
  setStage: (s: Stage) => void,
  setError: (e: string | null) => void,
) {
  if (!wallet) return setError('Sign in first');
  setStage('connecting');
  const url = `${CFG.apiUrl}/oauth/razorpay/start?wallet=${wallet}`;
  window.location.href = url;
}

async function connectPaystack(
  wallet: string,
  secretKey: string,
  router: ReturnType<typeof useRouter>,
  setError: (e: string | null) => void,
) {
  setError(null);
  const merchantId = `m_${wallet.slice(0, 6)}`;
  const res = await fetch(`${CFG.apiUrl}/oauth/paystack/connect`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ walletAddress: wallet, merchantId, secretKey }),
  });
  if (!res.ok) {
    setError((await res.text()) || 'Connection failed');
    return;
  }
  router.push(`/score?processor=paystack&merchantId=${merchantId}`);
}

async function csvUpload(
  e: React.ChangeEvent<HTMLInputElement>,
  wallet: string | undefined,
  router: ReturnType<typeof useRouter>,
) {
  const file = e.target.files?.[0];
  if (!file || !wallet) return;
  const text = await file.text();
  sessionStorage.setItem('proofflow:csv', text);
  router.push(`/score?processor=csv`);
}
