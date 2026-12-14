import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-5xl font-bold text-accent">404</p>
      <h1 className="text-xl font-semibold">We could not find that page</h1>
      <p className="text-sm text-muted">The link may be old or mistyped.</p>
      <Link href="/dashboard" className="mt-2 inline-flex min-h-11 items-center rounded-xl bg-accent px-5 text-sm font-semibold text-white">
        Go to dashboard
      </Link>
    </div>
  );
}
