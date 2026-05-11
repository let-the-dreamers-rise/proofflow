import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { ArchitectureDiagram } from '@/components/architecture-diagram';
import { ArrowRight, Lock, Globe2, Zap, ShieldCheck } from 'lucide-react';

export default function LandingPage() {
  return (
    <>
      <section className="container py-20 md:py-32">
        <div className="max-w-3xl">
          <Badge variant="brand" className="mb-6">
            Live on Solana devnet
          </Badge>
          <h1 className="font-display text-5xl md:text-7xl font-medium tracking-tight leading-[1.05]">
            Stripe Capital
            <br />
            for the rest of the world.
          </h1>
          <p className="mt-8 text-lg md:text-xl text-muted-foreground max-w-2xl">
            Privacy-preserving on-chain credit for emerging-market merchants. Connect Razorpay or
            Paystack, get a USDC line of credit in 30 seconds. Your revenue numbers never touch a
            public ledger.
          </p>
          <div className="mt-10 flex flex-col sm:flex-row gap-4">
            <Button asChild size="lg" className="text-base">
              <Link href="/onboard">
                Get my credit line
                <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/lender">View lender dashboard</Link>
            </Button>
          </div>

          <div className="mt-12 flex flex-wrap gap-3 text-sm text-muted-foreground">
            <Badge variant="outline">Arcium MPC</Badge>
            <Badge variant="outline">Solana Attestation Service</Badge>
            <Badge variant="outline">USDC + CCTP</Badge>
            <Badge variant="outline">Privy passkeys</Badge>
            <Badge variant="outline">Apache 2.0</Badge>
          </div>
        </div>
      </section>

      <section className="container pb-24">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Stat label="Underwriting gap globally" value="$200B+" />
          <Stat label="Stripe-supported countries" value="8" />
          <Stat
            label="Avg. tx settlement on Solana"
            value="<400ms"
            footnote="vs. days for SWIFT"
          />
        </div>
      </section>

      <section className="container pb-24">
        <h2 className="font-display text-3xl md:text-5xl font-medium tracking-tight">
          The first stack on which this is possible.
        </h2>
        <p className="mt-4 text-muted-foreground max-w-2xl">
          Three primitives shipped on Solana in the last twelve months. Together they unlock a
          financial product that has never existed before: revenue-based credit that is private,
          portable, and globally settled.
        </p>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
          <FeatureCard
            icon={<Lock className="h-6 w-6 text-brand" />}
            title="Arcium MPC"
            body="Your revenue is encrypted in your browser. The MPC nodes compute your score on the ciphertext. Nobody — not us, not any node — sees the cleartext."
          />
          <FeatureCard
            icon={<ShieldCheck className="h-6 w-6 text-mint" />}
            title="SAS attestation"
            body="The result is issued as a Solana Attestation Service credential. Take it to any other lender, marketplace, or landlord. We don't lock you in."
          />
          <FeatureCard
            icon={<Globe2 className="h-6 w-6 text-brand" />}
            title="USDC, anywhere"
            body="Drawdown lands in your wallet in under a second for sub-cent fees. Off-ramp to local currency via MoonPay or our partner network."
          />
        </div>
      </section>

      <section className="container pb-24">
        <h2 className="font-display text-3xl md:text-5xl font-medium tracking-tight">
          How it works.
        </h2>
        <Card className="mt-8 card-glow">
          <CardContent className="p-2 md:p-6">
            <ArchitectureDiagram />
          </CardContent>
        </Card>

        <ol className="mt-8 grid grid-cols-1 md:grid-cols-4 gap-4 text-sm">
          {STEPS.map((s, i) => (
            <li key={i} className="rounded-xl border border-border/60 bg-card/40 p-4">
              <div className="text-xs text-muted-foreground">Step {i + 1}</div>
              <div className="font-medium mt-1">{s.title}</div>
              <p className="mt-2 text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="container pb-32">
        <Card className="card-glow">
          <CardContent className="p-10 md:p-16 flex flex-col md:flex-row gap-8 items-start md:items-center">
            <div className="flex-1">
              <h3 className="font-display text-2xl md:text-4xl tracking-tight">
                Working capital in <span className="gradient-text">30 seconds</span>.
              </h3>
              <p className="mt-3 text-muted-foreground max-w-2xl">
                No paperwork. No bank visits. No public ledgers. Connect your Razorpay or Paystack
                account and watch the numbers move.
              </p>
            </div>
            <Button asChild size="lg" className="text-base">
              <Link href="/onboard">
                Start now <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </section>

      <footer className="border-t border-border/50 py-10">
        <div className="container flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-sm text-muted-foreground">
          <div>© {new Date().getFullYear()} ProofFlow Contributors · Apache 2.0</div>
          <div className="flex gap-6">
            <Link href="https://github.com/proofflow/proofflow">GitHub</Link>
            <Link href="/lender">Lenders</Link>
          </div>
        </div>
      </footer>
    </>
  );
}

const STEPS = [
  {
    title: 'Sign in with passkey',
    body: 'Privy creates an embedded Solana wallet. No seed phrase, no email confirmation.',
  },
  {
    title: 'Connect Razorpay or Paystack',
    body: 'OAuth round-trip pulls 12 months of revenue. The data stays in your browser.',
  },
  {
    title: 'Encrypt + score privately',
    body: 'Arcium MPC computes your score on the encrypted vector. Result returns to Solana.',
  },
  {
    title: 'Mint attestation, draw USDC',
    body: 'SAS attestation lands in your wallet. Slide and draw — funds settle in <1s.',
  },
];

function Stat({ label, value, footnote }: { label: string; value: string; footnote?: string }) {
  return (
    <Card className="card-glow">
      <CardContent className="p-8">
        <div className="text-3xl md:text-5xl font-display tracking-tight gradient-text">
          {value}
        </div>
        <div className="mt-2 text-sm text-muted-foreground">{label}</div>
        {footnote && <div className="mt-1 text-xs text-muted-foreground/70">{footnote}</div>}
      </CardContent>
    </Card>
  );
}

function FeatureCard({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <Card>
      <CardContent className="p-6">
        <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center">
          {icon}
        </div>
        <h3 className="mt-4 font-medium text-lg">{title}</h3>
        <p className="mt-2 text-sm text-muted-foreground">{body}</p>
      </CardContent>
    </Card>
  );
}
