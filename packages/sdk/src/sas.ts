/**
 * ProofFlow attestation verifier helper.
 *
 * Decodes a `ProofflowAttestation` PDA emitted by the credit-line program
 * and validates that it has not been revoked or expired.
 *
 * Anyone integrating with ProofFlow attestations (lenders, marketplaces,
 * landlords) only needs this file plus the credit-line program ID.
 *
 * Naming note: this file used to wrap the Solana Attestation Service
 * (`sas-lib`). v1 ships its own attestation PDA so the program is
 * self-contained — see `state.rs::ProofflowAttestation`. A future
 * `attestation_bridge` program can mirror these PDAs into SAS once that
 * program reaches a stable mainnet release.
 */
import { Connection, PublicKey } from '@solana/web3.js';
import { sha256 } from '@noble/hashes/sha256';
import type { AttestationRecord, ScoreBand } from '@proofflow/shared';
import { bandFromU8 } from '@proofflow/shared';

export interface DecodedAttestation extends AttestationRecord {
  creditLine: string;
  merchant: string;
  pool: string;
  expired: boolean;
  revoked: boolean;
}

function acctDiscriminator(name: string): Buffer {
  return Buffer.from(sha256(new TextEncoder().encode(`account:${name}`)).slice(0, 8));
}

export async function verifyAttestation(
  connection: Connection,
  attestationPda: PublicKey,
): Promise<DecodedAttestation> {
  const acct = await connection.getAccountInfo(attestationPda, 'confirmed');
  if (!acct) throw new Error(`attestation ${attestationPda.toBase58()} not found`);

  const data = acct.data;
  const expected = acctDiscriminator('ProofflowAttestation');
  if (!data.subarray(0, 8).equals(expected)) {
    throw new Error('account discriminator mismatch (ProofflowAttestation)');
  }

  const creditLine = new PublicKey(data.subarray(8, 40));
  const merchant = new PublicKey(data.subarray(40, 72));
  const pool = new PublicKey(data.subarray(72, 104));
  const scoreBandU8 = data.readUInt8(104);
  const eligibleUsdc = readU64LE(data, 105);
  const issuedAt = Number(readI64LE(data, 113));
  const expiresAt = Number(readI64LE(data, 121));
  const circuitHash = Buffer.from(data.subarray(129, 161)).toString('hex');
  const revoked = data.readUInt8(161) !== 0;

  const band: ScoreBand = bandFromU8(scoreBandU8) ?? 'INELIGIBLE';
  const expired = expiresAt > 0 && expiresAt < Math.floor(Date.now() / 1000);

  return {
    attestationPda: attestationPda.toBase58(),
    schemaPda: '',
    credentialPda: '',
    scoreBand: band,
    eligibleUsdCents: eligibleUsdc,
    issuedAt,
    expiresAt,
    circuitHash: '0x' + circuitHash,
    creditLine: creditLine.toBase58(),
    merchant: merchant.toBase58(),
    pool: pool.toBase58(),
    expired,
    revoked,
  };
}

function readU64LE(buf: Buffer, offset: number): bigint {
  return buf.readBigUInt64LE(offset);
}

function readI64LE(buf: Buffer, offset: number): bigint {
  return buf.readBigInt64LE(offset);
}
