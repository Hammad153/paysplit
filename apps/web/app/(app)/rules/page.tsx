'use client';
import { Suspense } from 'react';
import { RulesScreen } from '@/components/rules-screen';

export default function RulesPage() {
  return (
    <Suspense>
      <RulesScreen />
    </Suspense>
  );
}
