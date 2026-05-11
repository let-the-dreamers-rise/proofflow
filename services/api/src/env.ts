import { z } from 'zod';

const schema = z.object({
  API_PORT: z.coerce.number().default(8787),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  ARCIUM_CALLBACK_SECRET: z.string().min(16),
  ADMIN_TOKEN: z.string().min(16).default('change-me-change-me-change-me'),

  RAZORPAY_OAUTH_CLIENT_ID: z.string().optional(),
  RAZORPAY_OAUTH_CLIENT_SECRET: z.string().optional(),
  RAZORPAY_OAUTH_REDIRECT_URI: z.string().url().optional(),

  PAYSTACK_SECRET_KEY: z.string().optional(),

  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  NEXT_PUBLIC_SOLANA_CLUSTER: z.enum(['devnet', 'mainnet-beta']).default('devnet'),
  NEXT_PUBLIC_SOLANA_RPC: z.string().url(),
  NEXT_PUBLIC_PROGRAM_ID: z.string(),
  NEXT_PUBLIC_ARCIUM_MXE_PROGRAM: z
    .string()
    .default('ProofFA1cMxeProgram1111111111111111111111111'),
  NEXT_PUBLIC_USDC_MINT: z.string(),
  NEXT_PUBLIC_POOL_AUTHORITY: z.string().optional(),
  NEXT_PUBLIC_DECISION_AUTHORITY: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Invalid environment:', parsed.error.flatten().fieldErrors);
    process.exit(1);
  }
  return parsed.data;
}

export const env = loadEnv();
