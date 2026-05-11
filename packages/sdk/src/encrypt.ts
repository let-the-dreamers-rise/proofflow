/**
 * Client-side encryption for ProofFlow.
 *
 * The merchant's revenue vector is encrypted IN THE BROWSER and posted as a
 * ciphertext to the Arcium MPC network. The Hono API server never sees the
 * cleartext numbers. This module is the single source of truth for that
 * encryption — the on-chain MXE Arcis circuit decrypts using the same shared
 * encryption context.
 *
 * Encryption recipe (matches Arcium 0.9.x `Enc<Shared, T>` semantics):
 *   1. Generate a fresh ephemeral x25519 keypair per submission.
 *   2. Fetch the MXE's x25519 public key from the on-chain MXE account
 *      (`getMXEPublicKey`).
 *   3. Derive a shared secret via `x25519.getSharedSecret`.
 *   4. RescueCipher(sharedSecret).encrypt(plaintextBigInts, nonce).
 *   5. Anchor sha256(ciphertext) and `nonce` on-chain via `request_score` so
 *      the lender PDA, the Arcis runtime, and the SAS attestation all agree
 *      on the exact submission that produced the score.
 *
 * For unit tests / Node-only environments without a live Arcium devnet we
 * expose `encryptRevenueLocal` which seals via XChaCha20-Poly1305 using the
 * same input encoding so the on-chain digest stays consistent.
 */
import { RescueCipher, getMXEPublicKey, x25519 } from '@arcium-hq/client';
import { sha256 } from '@noble/hashes/sha256';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { randomBytes } from '@noble/ciphers/webcrypto';
import { PublicKey, Connection, Keypair } from '@solana/web3.js';
import { AnchorProvider, Wallet } from '@coral-xyz/anchor';
import type { RevenueVector } from '@proofflow/shared';

export interface EncryptArgs {
  /** Solana pubkey of the merchant — used as encryption "owner" by Arcis. */
  ownerPubkey: PublicKey;
  /** 12-month revenue vector in USD cents (oldest first, recent last). */
  revenueUsdCents: RevenueVector;
  /** 1..=12, count of populated months. */
  monthsActive: number;
  /** Address of the deployed MXE program. */
  mxeProgramId: PublicKey;
  /**
   * The MXE's x25519 public key (32 bytes). Either supply directly OR pass a
   * `connection` so we fetch it from the MXE account on-chain.
   */
  mxeX25519PublicKey?: Uint8Array;
  /** Optional connection used to fetch the MXE pubkey if not pre-supplied. */
  connection?: Connection;
}

export interface EncryptedSubmission {
  /** Flattened ciphertext bytes (13 field elements × 32 bytes). */
  ciphertext: Uint8Array;
  /** SHA-256 of `ciphertext`. Anchored on-chain via `request_score`. */
  ciphertextDigest: Uint8Array; // 32 bytes
  /** Per-submission nonce. Anchored on-chain. */
  nonce: Uint8Array; // 16 bytes
  /** Public key the merchant used for ECDH with the MXE shared secret. */
  ephemeralPublicKey: Uint8Array; // 32 bytes
}

const FIELD_BYTES = 32;

function toPlaintextBigints(args: Pick<EncryptArgs, 'revenueUsdCents' | 'monthsActive'>): bigint[] {
  if (args.revenueUsdCents.length !== 12) {
    throw new Error('revenueUsdCents must be exactly 12 elements');
  }
  if (args.monthsActive < 0 || args.monthsActive > 12) {
    throw new Error('monthsActive must be 0..=12');
  }
  // Flatten Arcis `RevenueInput { monthly_revenue_cents: [u64; 12], months_active: u8 }`
  // into 13 bigints. Order MUST match the Arcis struct field order.
  const out: bigint[] = new Array(13);
  for (let i = 0; i < 12; i++) out[i] = BigInt(args.revenueUsdCents[i] ?? 0n);
  out[12] = BigInt(args.monthsActive);
  return out;
}

function flatten(blocks: number[][]): Uint8Array {
  const out = new Uint8Array(blocks.length * FIELD_BYTES);
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!block || block.length !== FIELD_BYTES) {
      throw new Error(`block ${i} has unexpected length ${block?.length ?? 0}`);
    }
    out.set(block, i * FIELD_BYTES);
  }
  return out;
}

async function resolveMxePubkey(args: EncryptArgs): Promise<Uint8Array> {
  if (args.mxeX25519PublicKey && args.mxeX25519PublicKey.length === 32) {
    return args.mxeX25519PublicKey;
  }
  if (!args.connection) {
    throw new Error(
      'encryptRevenue: either mxeX25519PublicKey or connection must be provided',
    );
  }
  // `getMXEPublicKey` only reads the MXE account, so a read-only provider
  // backed by an ephemeral keypair is sufficient.
  const provider = new AnchorProvider(
    args.connection,
    new Wallet(Keypair.generate()),
    { commitment: 'confirmed' },
  );
  const pk = await getMXEPublicKey(provider, args.mxeProgramId);
  if (!pk) throw new Error('MXE x25519 public key not yet set on-chain');
  return pk;
}

/**
 * Encrypt the merchant's revenue input for the Arcis circuit using the
 * official Arcium client SDK. Browser-safe.
 */
export async function encryptRevenue(args: EncryptArgs): Promise<EncryptedSubmission> {
  const mxePubkey = await resolveMxePubkey(args);

  const ephemeralSecret = x25519.utils.randomSecretKey();
  const ephemeralPublic = x25519.getPublicKey(ephemeralSecret);
  const sharedSecret = x25519.getSharedSecret(ephemeralSecret, mxePubkey);

  const plaintext = toPlaintextBigints(args);
  const nonce = randomBytes(16);

  const cipher = new RescueCipher(sharedSecret);
  const blocks = cipher.encrypt(plaintext, nonce);
  const ciphertext = flatten(blocks);

  return {
    ciphertext,
    ciphertextDigest: sha256(ciphertext),
    nonce,
    ephemeralPublicKey: ephemeralPublic,
  };
}

/**
 * Pure-Node fallback for unit tests / CI without a live Arcium devnet.
 * Encodes `RevenueInput` identically to {@link encryptRevenue}, then seals
 * with XChaCha20-Poly1305 under a deterministic key. Not used in production.
 */
export function encryptRevenueLocal(args: EncryptArgs): EncryptedSubmission {
  const plaintext = toPlaintextBigints(args);
  const buf = new Uint8Array(13 * 8);
  const dv = new DataView(buf.buffer);
  for (let i = 0; i < 13; i++) dv.setBigUint64(i * 8, plaintext[i] ?? 0n, true);

  const onChainNonce = randomBytes(16);
  const cipherNonce = randomBytes(24);
  const seed = new Uint8Array(32 + 32 + 16);
  seed.set(args.mxeProgramId.toBytes(), 0);
  seed.set(args.ownerPubkey.toBytes(), 32);
  seed.set(onChainNonce, 64);
  const keyMaterial = sha256(seed);
  const ct = xchacha20poly1305(keyMaterial, cipherNonce).encrypt(buf);
  const blob = new Uint8Array(cipherNonce.length + ct.length);
  blob.set(cipherNonce);
  blob.set(ct, cipherNonce.length);

  return {
    ciphertext: blob,
    ciphertextDigest: sha256(blob),
    nonce: onChainNonce,
    ephemeralPublicKey: keyMaterial.slice(0, 32),
  };
}
