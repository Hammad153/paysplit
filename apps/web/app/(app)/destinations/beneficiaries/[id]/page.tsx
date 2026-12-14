'use client';
import { Suspense, use } from 'react';
import { BeneficiaryDetailScreen } from '@/components/wallet-screens';

export default function BeneficiaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense>
      <BeneficiaryDetailScreen id={id} />
    </Suspense>
  );
}
