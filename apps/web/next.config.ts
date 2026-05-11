import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  experimental: {
    typedRoutes: true,
  },
  transpilePackages: ['@proofflow/sdk', '@proofflow/shared', '@proofflow/ingestion'],
  webpack: (cfg) => {
    // Some Solana deps still ship CJS that touches `fs`/`crypto` shims.
    cfg.resolve.fallback = {
      ...cfg.resolve.fallback,
      fs: false,
      net: false,
      tls: false,
    };
    return cfg;
  },
};

export default config;
