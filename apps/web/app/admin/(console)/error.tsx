'use client';
import Link from 'next/link';
import { Button } from '@/components/ui';

export default function AdminError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-xl font-semibold">This page could not load</h1>
      <p className="mt-2 text-sm text-muted">Something went wrong on our side. No records were changed.</p>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Button onClick={reset}>Try again</Button>
        <Link href="/admin" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line text-sm font-semibold">
          Go to overview
        </Link>
      </div>
    </div>
  );
}
