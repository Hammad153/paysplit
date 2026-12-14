import Link from 'next/link';

export function Logo({ href = '/', light }: { href?: string; light?: boolean }) {
  return (
    <Link
      href={href}
      className={`inline-flex items-center gap-2.5 text-lg font-bold tracking-tight transition-opacity hover:opacity-90 ${light ? 'text-white' : 'text-ink'}`}
    >
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="9" fill="var(--accent)" />
        <path
          d="M9 22V10h7a4 4 0 0 1 0 8h-7"
          stroke="#fff"
          strokeWidth="2.6"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M18 22h5" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
      <span>PaySplit</span>
    </Link>
  );
}
