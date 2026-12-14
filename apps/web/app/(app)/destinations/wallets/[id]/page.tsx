'use client';
import { Suspense, use } from 'react';
import { WalletDetailScreen } from '@/components/wallet-screens';

export default function WalletPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense>
      <WalletDetailScreen id={id} />
    </Suspense>
  );
}
