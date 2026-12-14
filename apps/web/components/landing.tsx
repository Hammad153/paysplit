import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * Landing page, Figma "Landing Page" 6239:53804 (1440 × 903). Auth modals (children) open over it,
 * matching frames 6239:53883 … 6239:54100. From 1024px up it is the board's absolute layout; below that the
 * same parts stack (heading, store badges, laptop art) so nothing is clipped on tablets and phones.
 * The board is scaled by --u = min(viewport width / 1440, viewport height / 903) so it fills any screen ratio.
 */
export function Landing({ children }: { children?: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-dvh flex-col bg-[#050b14] text-white">
      <div
        className="relative flex min-h-dvh flex-col overflow-hidden desk:h-dvh"
        style={{
          ['--u' as string]: 'min(calc(100vw / 1440), calc(100dvh / 903))',
          backgroundImage: [
            "url(\"data:image/svg+xml;utf8,<svg viewBox='0 0 1440 903' xmlns='http://www.w3.org/2000/svg' preserveAspectRatio='none'><rect x='0' y='0' height='100%' width='100%' fill='url(%23grad)' opacity='0.3100000023841858'/><defs><radialGradient id='grad' gradientUnits='userSpaceOnUse' cx='0' cy='0' r='10' gradientTransform='matrix(53.28 0 0 -99.33 187.2 1038.4)'><stop stop-color='rgba(51,167,245,1)' offset='0'/><stop stop-color='rgba(51,167,245,0)' offset='1'/></radialGradient></defs></svg>\")",
            "url(\"data:image/svg+xml;utf8,<svg viewBox='0 0 1440 903' xmlns='http://www.w3.org/2000/svg' preserveAspectRatio='none'><rect x='0' y='0' height='100%' width='100%' fill='url(%23grad)' opacity='0.23000000417232513'/><defs><radialGradient id='grad' gradientUnits='userSpaceOnUse' cx='0' cy='0' r='10' gradientTransform='matrix(44.64 0 0 -95.718 964.8 1011.4)'><stop stop-color='rgba(51,167,245,1)' offset='0'/><stop stop-color='rgba(51,167,245,0.74902)' offset='0.45'/><stop stop-color='rgba(51,167,245,0)' offset='1'/></radialGradient></defs></svg>\")",
            'linear-gradient(90deg, rgb(0, 0, 0) 0%, rgb(18, 18, 18) 100%)',
          ].join(', '),
        }}
      >
      <header className="sticky top-0 z-[2] flex w-full items-center justify-between gap-[12px] px-[16px] py-[12px] lg:px-[50px] lg:py-[21px]">
        <Link href="/" className="flex shrink-0 items-center gap-[9px] lg:w-[240px]">
          <Image src="/figma/logo-white.svg" alt="" width={30} height={30} />
          <span className="text-[16px] font-medium text-white">Paysplit</span>
        </Link>
        <nav className="hidden items-center gap-[32px] lg:flex text-[14px] font-medium leading-[24px] text-[#cbd5e1]">
          <a href="#how-it-works" className="transition-colors hover:text-white">How It Works</a>
          <a href="#security" className="transition-colors hover:text-white">Security</a>
          <a href="#support" className="transition-colors hover:text-white">Support</a>
        </nav>
        <div className="flex shrink-0 items-center gap-[8px] lg:w-[240px] lg:justify-end">
          <Link href="/auth/sign-in" className="flex h-[40px] items-center gap-[6px] rounded-[10px] px-[12px] text-[14px] font-medium text-[#e2e8f0] transition-colors hover:bg-white/10 hover:text-white">
            Sign in
            <Image src="/figma/arrow-right-white.svg" alt="" width={15} height={15} />
          </Link>
          <Link href="/auth/sign-up" className="flex h-[40px] items-center gap-[6px] rounded-[10px] bg-[#33a7f5] px-[16px] text-[14px] font-semibold text-white shadow-sm transition-colors hover:bg-[#1e96e6]">
            Start Free
            <Image src="/figma/arrow-right-white-2.svg" alt="" width={15} height={15} />
          </Link>
        </div>
      </header>

      {/* Desktop (landscape, >=1024px): the Figma board, 1440 x 903 "board px", scaled by --u so it always fills the
          viewport edge to edge and sits on the bottom edge; nothing is left blank below the platform on tall screens. */}
      <section className="relative z-[1] flex w-full flex-1 flex-col overflow-clip pb-[24px] desk:absolute desk:inset-0 desk:pb-0">
        <div
          className="hidden desk:absolute desk:bottom-0 desk:left-1/2 desk:block desk:-translate-x-1/2"
          style={{ width: u(1440), height: u(903) }}
        >
          <div className="absolute overflow-clip" style={{ left: u(80), top: u(-53), width: u(1597), height: u(1197.75) }}>
            <div className="absolute" style={{ left: u(190.31), top: u(324.19), width: u(1009.304), height: u(612.982) }}>
              <Image src="/figma/macbook.png" alt="" fill priority sizes="70vw" className="pointer-events-none object-cover" />
            </div>
            <div className="absolute" style={{ left: u(534.19), top: u(335.9), width: u(651.044), height: u(560.281) }}>
              <Image src="/figma/macbook-screen.png" alt="The PaySplit dashboard" fill priority sizes="46vw" className="pointer-events-none object-cover" />
            </div>
            <div className="absolute left-0" style={{ top: u(825.38), width: u(1597), height: u(372.367) }}>
              <Image src="/figma/platform.png" alt="" fill sizes="111vw" className="pointer-events-none object-cover" />
            </div>
          </div>
          <div
            className="absolute rounded-full bg-[rgba(18,18,18,0.8)]"
            style={{ left: u(620), top: u(599), width: u(720), height: u(720), filter: `blur(${u(97.05)})` }}
          />
          <div className="absolute flex flex-col items-start" style={{ left: u(56), top: u(236), gap: u(22) }}>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#33a7f5]/30 bg-[#33a7f5]/10 px-3.5 py-1 text-[12px] font-medium tracking-wide text-[#7cc8fb]">
              <span className="size-1.5 rounded-full bg-[#33a7f5]" />
              Automated Salary Splitting · Nigeria
            </span>
            <h1
              className="font-[family-name:var(--font-arimo)] font-normal text-white"
              style={{ maxWidth: u(510), fontSize: u(66), lineHeight: u(60) }}
            >
              Route every paycheck automatically with total clarity.
            </h1>
            <p className="max-w-[440px] text-[15px] leading-[1.55] text-[#94a3b8]">
              Dedicated salary account, priority split rules, and instant wallet &amp; bank payouts—all tracked in one ledger.
            </p>
            <Badges />
          </div>
        </div>

        {/* Phones, tablets and portrait screens: the same parts stacked; the laptop sits on the bottom edge. */}
        <div className="relative flex flex-col items-start gap-[24px] px-[16px] pt-[40px] sm:px-[32px] desk:hidden">
          <h1 className="w-full max-w-[493px] font-[family-name:var(--font-arimo)] text-[40px] font-normal leading-[1.05] text-white sm:text-[56px]">
            Route every paycheck automatically with total clarity.
          </h1>
          <Badges />
        </div>
        <div className="relative mx-auto mt-auto aspect-[1009/613] w-[calc(100%-32px)] max-w-[640px] pt-[40px] desk:hidden">
          <Image src="/figma/macbook.png" alt="" fill sizes="(max-width: 700px) 100vw, 640px" className="pointer-events-none object-cover" />
          <div className="absolute left-[34.07%] top-[1.91%] h-[91.4%] w-[64.5%]">
            <Image src="/figma/macbook-screen.png" alt="" fill sizes="(max-width: 700px) 65vw, 420px" className="pointer-events-none object-cover" />
          </div>
        </div>
      </section>
      </div>

      {/* One-page sections: How It Works, Security, Support */}
      <section id="how-it-works" className="border-t border-white/10 bg-[#080f1a] px-6 py-20 lg:px-[50px]">
        <div className="mx-auto max-w-6xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#33a7f5]">How It Works</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Three steps from payday to peace of mind.
          </h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              {
                step: '01',
                title: 'Get your salary account',
                body: 'Complete quick BVN/NIN + liveness verification to receive a dedicated virtual bank account for your payroll.',
              },
              {
                step: '02',
                title: 'Set priority split rules',
                body: 'Allocate fixed amounts or percentages to savings wallets and external bank beneficiaries in the exact order you choose.',
              },
              {
                step: '03',
                title: 'Automatic instant routing',
                body: 'The moment salary lands, PaySplit executes your rules, posts double-entry ledger records, and leaves the rest in your account.',
              },
            ].map((item) => (
              <div key={item.step} className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
                <span className="inline-flex rounded-full bg-[#33a7f5]/15 px-3 py-1 text-xs font-semibold text-[#7cc8fb]">
                  Step {item.step}
                </span>
                <h3 className="mt-4 text-lg font-semibold text-white">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#94a3b8]">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="security" className="border-t border-white/10 bg-[#050b14] px-6 py-20 lg:px-[50px]">
        <div className="mx-auto max-w-6xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#33a7f5]">Security</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Built for financial accuracy and zero duplicate payouts.
          </h2>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {[
              {
                title: 'Double-entry integer-kobo ledger',
                body: 'Every movement posts balanced debits and credits in integer kobo. Balances are derived from ledger entries and locked during updates.',
              },
              {
                title: 'Idempotent transfers & webhook verification',
                body: 'HMAC-SHA512 webhook signatures, unique transfer references, and Idempotency-Key claiming ensure retries never double-pay.',
              },
              {
                title: 'KYC-gated disbursements',
                body: 'Identity verification (BVN/NIN + selfie liveness) is enforced before any automated split or external transfer can run.',
              },
              {
                title: 'Encrypted PII & session isolation',
                body: 'Sensitive IDs are encrypted with AES-256-GCM at rest, and browser sessions stay in httpOnly cookies with CSRF protection.',
              },
            ].map((card) => (
              <div key={card.title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
                <h3 className="text-base font-semibold text-white">{card.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#94a3b8]">{card.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="support" className="border-t border-white/10 bg-[#080f1a] px-6 py-20 lg:px-[50px]">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 rounded-3xl border border-white/10 bg-gradient-to-br from-[#0f2a44]/60 to-[#050b14] p-8 md:flex-row md:items-center md:p-12">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#33a7f5]">Support</p>
            <h2 className="mt-2 text-2xl font-semibold text-white sm:text-3xl">Need help or ready to start?</h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#94a3b8]">
              Create your PaySplit account in under 3 minutes, or sign in to contact support directly from your Settings page.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/auth/sign-in"
              className="flex h-[42px] items-center rounded-[10px] border border-white/20 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10"
            >
              Sign in
            </Link>
            <Link
              href="/auth/sign-up"
              className="flex h-[42px] items-center rounded-[10px] bg-[#33a7f5] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1e96e6]"
            >
              Create free account
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/10 bg-[#050b14] px-6 py-8 text-xs text-[#64748b] lg:px-[50px]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <span>© {new Date().getFullYear()} PaySplit. Automated salary splitting.</span>
          <div className="flex gap-6">
            <a href="#how-it-works" className="hover:text-white">How It Works</a>
            <a href="#security" className="hover:text-white">Security</a>
            <a href="#support" className="hover:text-white">Support</a>
          </div>
        </div>
      </footer>

      {children}
    </div>
  );
}

/** A length in Figma board pixels, scaled to the viewport (see --u on the page wrapper). */
function u(px: number) {
  return `calc(var(--u) * ${px})`;
}

function Badges() {
  return (
    <div className="grid w-full max-w-[360px] grid-cols-2 gap-[8px] desk:flex desk:w-auto desk:max-w-none desk:items-start">
      <StoreBadge icon="/figma/apple.svg" iconSize={28} store="App Store" className="px-[12px] py-[10px] desk:w-[178px] desk:px-[20px]" />
      <StoreBadge icon="/figma/google-play.svg" iconSize={24} store="Google play" className="p-[10px] desk:w-[173px]" />
    </div>
  );
}

function StoreBadge({ icon, iconSize, store, className }: { icon: string; iconSize: number; store: string; className: string }) {
  return (
    <div className={`flex items-center justify-center gap-[6px] rounded-[16px] border border-white/10 bg-[#121212] transition-colors hover:border-white/25 ${className}`}>
      <Image src={icon} alt="" width={iconSize} height={iconSize} />
      <div className="flex flex-col items-start font-[family-name:var(--font-poppins)]">
        <span className="w-full text-[11px] desk:w-[100px] leading-[1.3] text-[#b3b3b3]">Download on the</span>
        <span className="h-[24.49px] w-full whitespace-nowrap text-[15px] desk:w-[100px] desk:text-[16px] font-medium leading-[1.5] text-white">{store}</span>
      </div>
    </div>
  );
}
