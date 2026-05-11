/**
 * Anchor integration tests for the credit-line program.
 *
 * Run with: `anchor test --skip-local-validator` against a forked devnet, or
 * spin up a local validator that clones SAS via the entries in `Anchor.toml`.
 */
import * as anchor from '@coral-xyz/anchor';
import { Program } from '@coral-xyz/anchor';
import { PublicKey, SystemProgram, Keypair } from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from '@solana/spl-token';
import { assert } from 'chai';
import type { CreditLine } from '../../target/types/credit_line';

describe('credit-line', () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.CreditLine as Program<CreditLine>;
  const authority = provider.wallet.payer;
  const merchant = Keypair.generate();
  const lp = Keypair.generate();

  let usdc: PublicKey;
  let pool: PublicKey;
  let vault: PublicKey;
  let line: PublicKey;
  let lpUsdc: PublicKey;
  let merchantUsdc: PublicKey;

  before(async () => {
    // Airdrop and mint a test USDC
    await provider.connection.requestAirdrop(merchant.publicKey, 5_000_000_000);
    await provider.connection.requestAirdrop(lp.publicKey, 5_000_000_000);
    await new Promise((r) => setTimeout(r, 1000));

    usdc = await createMint(provider.connection, authority, authority.publicKey, null, 6);

    [pool] = PublicKey.findProgramAddressSync(
      [Buffer.from('pool'), authority.publicKey.toBuffer()],
      program.programId,
    );
    [vault] = PublicKey.findProgramAddressSync(
      [Buffer.from('vault'), pool.toBuffer()],
      program.programId,
    );
    [line] = PublicKey.findProgramAddressSync(
      [Buffer.from('line'), pool.toBuffer(), merchant.publicKey.toBuffer()],
      program.programId,
    );

    const lpAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      authority,
      usdc,
      lp.publicKey,
    );
    lpUsdc = lpAta.address;
    await mintTo(provider.connection, authority, usdc, lpUsdc, authority, 1_000_000_000_000);

    const merchantAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      authority,
      usdc,
      merchant.publicKey,
    );
    merchantUsdc = merchantAta.address;
  });

  it('initializes pool', async () => {
    await program.methods
      .initPool(1500, 100)
      .accounts({
        authority: authority.publicKey,
        usdcMint: usdc,
        pool,
        vault,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();

    const acct = await program.account.pool.fetch(pool);
    assert.equal(acct.aprBps, 1500);
    assert.equal(acct.originationBps, 100);
    assert.ok(acct.vault.equals(vault));
  });

  it('LP deposits', async () => {
    await program.methods
      .lpDeposit(new anchor.BN(500_000_000_000))
      .accounts({
        lp: lp.publicKey,
        lpTokenAccount: lpUsdc,
        pool,
        vault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([lp])
      .rpc();

    const acct = await program.account.pool.fetch(pool);
    assert.ok(acct.totalDeposits.eq(new anchor.BN(500_000_000_000)));
  });

  it('initializes credit line', async () => {
    await program.methods
      .initCreditLine()
      .accounts({
        merchant: merchant.publicKey,
        pool,
        line,
        systemProgram: SystemProgram.programId,
      })
      .signers([merchant])
      .rpc();

    const acct = await program.account.creditLine.fetch(line);
    assert.equal(acct.scoreBand, 0xff);
    assert.equal(acct.status, 0);
  });

  // The `requestScore` and `recordDecision` instructions are exercised in a
  // separate end-to-end suite that runs against an Arcium executor mock; they
  // require either a deployed MXE program or a local fixture. See
  // `apps/web/__tests__/e2e.spec.ts` for the full flow.
});
