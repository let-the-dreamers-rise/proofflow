import type { Metadata } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import './globals.css';
import { Providers } from './providers';
import { TopNav } from '@/components/top-nav';

export const metadata: Metadata = {
  title: 'ProofFlow — Stripe Capital for the rest of the world',
  description:
    'Privacy-preserving on-chain credit for emerging-market SMBs. Built on Arcium, SAS, and USDC on Solana.',
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'),
  openGraph: {
    title: 'ProofFlow',
    description: 'Private revenue-based credit for emerging-market SMBs on Solana.',
    images: ['/og.png'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} dark`}>
      <body className="min-h-screen antialiased">
        <Providers>
          <TopNav />
          <main className="pt-20">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
