import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function shortAddr(addr: string, n = 4): string {
  if (!addr) return '';
  return `${addr.slice(0, n)}…${addr.slice(-n)}`;
}

export function formatUsdCents(cents: bigint | number | string): string {
  const n =
    typeof cents === 'bigint'
      ? Number(cents)
      : typeof cents === 'string'
        ? Number(cents)
        : cents;
  return (n / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export function explorerUrl(
  what: 'tx' | 'address',
  v: string,
  cluster: 'devnet' | 'mainnet-beta' = 'devnet',
): string {
  return `https://explorer.solana.com/${what}/${v}?cluster=${cluster}`;
}
