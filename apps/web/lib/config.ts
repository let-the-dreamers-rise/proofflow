import { PublicKey } from '@solana/web3.js';

/** Valid 32-byte pubkey placeholder for local/demo when env is missing or wrong. */
const PLACEHOLDER_PK = '11111111111111111111111111111111';

function pk(name: string, fallback: string = PLACEHOLDER_PK): PublicKey {
  const raw = process.env[name];
  const v = raw != null && raw.trim() !== '' ? raw.trim() : fallback;
  try {
    return new PublicKey(v);
  } catch {
    console.warn(`[CFG] Invalid ${name}="${v}" — using placeholder pubkey`);
    return new PublicKey(PLACEHOLDER_PK);
  }
}

export const CFG = {
  cluster: (process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? 'devnet') as 'devnet' | 'mainnet-beta',
  rpc: process.env.NEXT_PUBLIC_SOLANA_RPC ?? 'https://api.devnet.solana.com',
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787',
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
  programId: pk('NEXT_PUBLIC_PROGRAM_ID'),
  mxeProgramId: pk('NEXT_PUBLIC_ARCIUM_MXE_PROGRAM'),
  usdcMint: pk('NEXT_PUBLIC_USDC_MINT', '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'),
  poolAuthority: process.env.NEXT_PUBLIC_POOL_AUTHORITY,
  /** Pubkey of the Arcium executor (or v1 dev operator) that signs `record_decision`. */
  decisionAuthority: process.env.NEXT_PUBLIC_DECISION_AUTHORITY,
  privyAppId: process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? '',
};
