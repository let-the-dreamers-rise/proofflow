'use client';

import Link from 'next/link';
import { usePrivy } from '@privy-io/react-auth';
import { Button } from './ui/button';
import { shortAddr } from '@/lib/utils';

export function TopNav() {
  const { ready, authenticated, login, logout, user } = usePrivy();
  const wallet = user?.wallet?.address;

  return (
    <header className="fixed top-0 left-0 right-0 z-40 backdrop-blur-md bg-background/60 border-b border-border/50">
      <div className="container flex h-16 items-center justify-between">
        <Link href="/" className="flex items-center gap-2">
          <span className="inline-block h-8 w-8 rounded-md bg-gradient-to-br from-brand to-mint shadow-lg shadow-brand/40" />
          <span className="font-display text-lg tracking-tight">ProofFlow</span>
        </Link>

        <nav className="hidden md:flex items-center gap-8 text-sm text-muted-foreground">
          <Link href="/onboard" className="hover:text-foreground transition">
            Get credit
          </Link>
          <Link href="/lender" className="hover:text-foreground transition">
            For lenders
          </Link>
          <Link
            href="https://github.com/proofflow/proofflow"
            className="hover:text-foreground transition"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </Link>
        </nav>

        <div className="flex items-center gap-3">
          {ready && authenticated && wallet ? (
            <>
              <code className="hidden sm:inline text-xs text-muted-foreground">
                {shortAddr(wallet, 4)}
              </code>
              <Button variant="ghost" size="sm" onClick={() => logout()}>
                Sign out
              </Button>
            </>
          ) : (
            <Button onClick={() => login()} size="sm">
              Sign in
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
