/**
 * Initializes the ProofFlow USDC credit pool on devnet.
 *
 *   $ pnpm exec tsx scripts/init-pool.ts
 *
 * Required env:
 *   PROOFFLOW_AUTHORITY_KEYPAIR_PATH  — pool admin (governance) keypair
 *   PROOFFLOW_DECISION_AUTHORITY      — pubkey of Arcium executor / dev operator
 *   NEXT_PUBLIC_USDC_MINT             — mint to underwrite (devnet uses 4zMM…)
 *   NEXT_PUBLIC_SOLANA_RPC            — RPC endpoint (default devnet)
 *
 * After deploying the program with `anchor deploy`, the IDL lands in
 * target/idl/credit_line.json. We import it dynamically so this script
 * works pre- and post-deploy (with a clear error message before deploy).
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { AnchorProvider, Program, Wallet, type Idl } from '@coral-xyz/anchor';
import { Connection, Keypair, PublicKey, SystemProgram, clusterApiUrl } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';

const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC ?? clusterApiUrl('devnet');
const PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PROGRAM_ID ?? 'ProofF11owCreditLine111111111111111111111111',
);
const USDC_MINT = new PublicKey(
  process.env.NEXT_PUBLIC_USDC_MINT ?? '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
);
const KEYPAIR_PATH =
  process.env.PROOFFLOW_AUTHORITY_KEYPAIR_PATH ?? './deploy-keypair.json';
const DECISION_AUTHORITY = process.env.PROOFFLOW_DECISION_AUTHORITY;
const APR_BPS = Number(process.env.PROOFFLOW_APR_BPS ?? 1500);
const ORIGINATION_BPS = Number(process.env.PROOFFLOW_ORIGINATION_BPS ?? 100);
const CIRCUIT_PATH =
  process.env.PROOFFLOW_CIRCUIT_PATH ??
  './programs/arcium-mxe/encrypted-ixs/src/score.rs';

async function loadIdl(): Promise<Idl> {
  const idlPath = path.resolve('target/idl/credit_line.json');
  if (!fs.existsSync(idlPath)) {
    throw new Error(
      `IDL not found at ${idlPath}. Run \`anchor build\` first so the IDL is generated.`,
    );
  }
  return JSON.parse(fs.readFileSync(idlPath, 'utf8')) as Idl;
}

function deriveCircuitHash(): Buffer {
  if (!fs.existsSync(CIRCUIT_PATH)) {
    console.warn(`circuit source not found at ${CIRCUIT_PATH} — using zero hash`);
    return Buffer.alloc(32);
  }
  const src = fs.readFileSync(CIRCUIT_PATH);
  return createHash('sha256').update(src).digest();
}

async function main() {
  if (!DECISION_AUTHORITY) {
    throw new Error('PROOFFLOW_DECISION_AUTHORITY must be set (Arcium executor pubkey).');
  }

  const conn = new Connection(RPC_URL, 'confirmed');
  const authority = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR_PATH, 'utf8'))),
  );
  const provider = new AnchorProvider(conn, new Wallet(authority), { commitment: 'confirmed' });
  const idl = await loadIdl();
  const program = new Program(idl, provider);

  const [pool] = PublicKey.findProgramAddressSync(
    [Buffer.from('pool'), authority.publicKey.toBuffer()],
    PROGRAM_ID,
  );
  const [vault] = PublicKey.findProgramAddressSync(
    [Buffer.from('vault'), pool.toBuffer()],
    PROGRAM_ID,
  );

  console.log(`Pool          ${pool.toBase58()}`);
  console.log(`Vault         ${vault.toBase58()}`);
  console.log(`Authority     ${authority.publicKey.toBase58()}`);
  console.log(`Decision auth ${DECISION_AUTHORITY}`);
  console.log(`APR/Origination ${APR_BPS}/${ORIGINATION_BPS} bps`);

  const existing = await conn.getAccountInfo(pool);
  if (existing) {
    console.log('Pool already exists.');
  } else {
    const circuitHash = deriveCircuitHash();
    console.log(`Circuit hash  0x${circuitHash.toString('hex')}`);
    const sig = await program.methods
      .initPool(APR_BPS, ORIGINATION_BPS, Array.from(circuitHash), new PublicKey(DECISION_AUTHORITY))
      .accounts({
        authority: authority.publicKey,
        usdcMint: USDC_MINT,
        pool,
        vault,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        rent: new PublicKey('SysvarRent111111111111111111111111111111111'),
      })
      .rpc();
    console.log(`init_pool ✔ ${sig}`);
  }

  const outPath = path.resolve('proofflow.devnet.json');
  const cur = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')) : {};
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        ...cur,
        programId: PROGRAM_ID.toBase58(),
        usdcMint: USDC_MINT.toBase58(),
        pool: pool.toBase58(),
        vault: vault.toBase58(),
        poolAuthority: authority.publicKey.toBase58(),
        decisionAuthority: DECISION_AUTHORITY,
      },
      null,
      2,
    ),
  );
  console.log(`Wrote ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
