'use client';

import { PrivyProvider } from '@privy-io/react-auth';
import { toSolanaWalletConnectors } from '@privy-io/react-auth/solana';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Toaster } from 'sonner';
import { CFG } from '@/lib/config';

const PRIVY_APP_ID_RE = /^[a-z0-9]{20,}$/i;

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
        },
      }),
  );

  const privyId = CFG.privyAppId;
  const privyEnabled = PRIVY_APP_ID_RE.test(privyId);

  if (!privyEnabled) {
    return (
      <QueryClientProvider client={client}>
        {children}
        <Toaster richColors theme="dark" position="bottom-right" />
      </QueryClientProvider>
    );
  }

  return (
    <PrivyProvider
      appId={privyId}
      config={{
        loginMethods: ['email', 'sms', 'passkey', 'wallet'],
        appearance: {
          theme: 'dark',
          accentColor: '#9945FF',
          logo: '/logo-mark.svg',
          walletList: ['phantom', 'solflare'],
        },
        embeddedWallets: {
          createOnLogin: 'users-without-wallets',
          requireUserPasswordOnCreate: false,
        },
        externalWallets: {
          solana: { connectors: toSolanaWalletConnectors() },
        },
        solanaClusters: [
          { name: CFG.cluster === 'mainnet-beta' ? 'mainnet-beta' : 'devnet', rpcUrl: CFG.rpc },
        ],
      }}
    >
      <QueryClientProvider client={client}>
        {children}
        <Toaster richColors theme="dark" position="bottom-right" />
      </QueryClientProvider>
    </PrivyProvider>
  );
}
