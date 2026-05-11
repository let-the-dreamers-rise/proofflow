/**
 * Deposits USDC into the pool from the LP wallet.
 *
 *   $ pnpm exec tsx scripts/lp-deposit.ts --amount 100000
 */
import 'dotenv/config';
import fs from 'node:fs';
import { AnchorProvider, Program, Wallet, BN } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey, clusterApiUrl } from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  getOrCreateAssociatedTokenAccount,
} from '@solana/spl-token';
import idl from '../target/idl/credit_line.json' assert { type: 'json' };

const args = Object.fromEntries(
  process.argv.slice(2).reduce<[string, string][]>((acc, cur, i, a) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), a[i + 1] ?? '']);
    return acc;
  }, []),
);

const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC ?? clusterApiUrl('devnet');
const PROGRAM_ID = new PublicKey(process.env.NEXT_PUBLIC_PROGRAM_ID!);
const USDC_MINT = new PublicKey(process.env.NEXT_PUBLIC_USDC_MINT!);
const KEYPAIR_PATH = process.env.LP_KEYPAIR_PATH ?? './deploy-keypair.json';

async function main() {
  const amountUsd = Number(args.amount ?? '10000');
  const amount = new BN(Math.floor(amountUsd * 1_000_000)); // 6 decimals
  const conn = new Connection(RPC_URL, 'confirmed');
  const lp = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR_PATH, 'utf8'))),
  );
  const provider = new AnchorProvider(conn, new Wallet(lp), { commitment: 'confirmed' });
  const program = new Program(idl as any, PROGRAM_ID, provider);

  const [pool] = PublicKey.findProgramAddressSync(
    [Buffer.from('pool'), lp.publicKey.toBuffer()],
    PROGRAM_ID,
  );
  const [vault] = PublicKey.findProgramAddressSync(
    [Buffer.from('vault'), pool.toBuffer()],
    PROGRAM_ID,
  );

  const lpAta = await getOrCreateAssociatedTokenAccount(conn, lp, USDC_MINT, lp.publicKey);

  const sig = await program.methods
    .lpDeposit(amount)
    .accounts({
      lp: lp.publicKey,
      lpTokenAccount: lpAta.address,
      pool,
      vault,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .rpc();

  console.log(`Deposited ${amountUsd} USDC -> ${sig}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
