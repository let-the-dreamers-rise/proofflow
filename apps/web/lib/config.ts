import { PublicKey } from '@solana/web3.js';

function pk(name: string, fallback?: string): PublicKey {
  const v = process.env[name] ?? fallback;
  if (!v) {
    if (typeof window !== 'undefined') {
      console.warn(`Missing ${name} – using zero pubkey`);
      return PublicKey.default;
    }
    throw new Error(`Missing required env: ${name}`);
  }
  return new PublicKey(v);
}

export const CFG = {
  cluster: (process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? 'devnet') as 'devnet' | 'mainnet-beta',
  rpc: process.env.NEXT_PUBLIC_SOLANA_RPC ?? 'https://api.devnet.solana.com',
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787',
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
  programId: pk('NEXT_PUBLIC_PROGRAM_ID', 'ProofF11owCreditLine111111111111111111111111'),
  mxeProgramId: pk('NEXT_PUBLIC_ARCIUM_MXE_PROGRAM', 'ProofFA1cMxeProgram1111111111111111111111111'),
  usdcMint: pk('NEXT_PUBLIC_USDC_MINT', '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'),
  poolAuthority: process.env.NEXT_PUBLIC_POOL_AUTHORITY,
  /** Pubkey of the Arcium executor (or v1 dev operator) that signs `record_decision`. */
  decisionAuthority: process.env.NEXT_PUBLIC_DECISION_AUTHORITY,
  privyAppId: process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? '',
};
