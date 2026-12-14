'use client';
import { Suspense } from 'react';
import { DestinationsHome } from '@/components/wallet-screens';

export default function DestinationsPage() {
  return (
    <Suspense>
      <DestinationsHome />
    </Suspense>
  );
}
