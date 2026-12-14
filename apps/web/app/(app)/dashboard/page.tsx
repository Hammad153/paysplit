'use client';
import { formatNaira, type WalletColor } from '@paysplit/contracts';
import clsx from 'clsx';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { AccountModal } from '@/components/account-modal';
import { OnboardingPanel, onboardingSteps } from '@/components/onboarding-panel';
import { useToast } from '@/components/feedback';
import { LedgerPanel } from '@/components/ledger';
import { SetupChecklist } from '@/components/setup-checklist';
import { LoadError, PageSkeleton } from '@/components/ui';
import { WALLET_TONE, walletIcon } from '@/lib/wallet-tone';
import { errorMessage, fetcher } from '@/lib/api';
import { catLabel } from '@/lib/categories';
import { useMe } from '@/lib/session';
import type { NotificationItem, Page } from '@/lib/types';

/** Figma dashboard 6003:23263 (filled) and 6510:11399 (empty, before onboarding). */
interface Dashboard {
  salaryBalanceKobo: number;
  collectionAccount: { accountNumber: string | null; bankName: string | null; accountName: string | null; status: string } | null;
  totalInWalletsKobo: number;
  totalSalaryReceivedKobo: number;
  totalAllocatedKobo: number;
  walletCount: number;
  walletsWithTarget: number;
  activeRuleCount: number;
  lastSalaryKobo: number;
  plannedAllocationKobo: number;
  partition: { baselineKobo: number; walletsKobo: number; beneficiariesKobo: number; remainingKobo: number };
  nextSalaryDate: string | null;
  salaryCycle: { status: 'NOT_SET' | 'UPCOMING' | 'AWAITED' | 'RECEIVED'; expectedDate: string; nextExpectedDate: string };
  wallets: { id: string; name: string; category: string; color: WalletColor | null; balanceKobo: number; targetKobo: number | null }[];
  cashFlow: { month: string; walletsKobo: number; beneficiariesKobo: number; salaryKobo: number }[];
}

const naira = (k: number) => formatNaira(k).replace(/\.00$/, '');
const TZ = 'Africa/Lagos';

const fmtDay = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));

/** The expected date is an estimate. This chip never says a split happened; only a confirmed payment does. */
function CycleChip({ status, ready }: { status: Dashboard['salaryCycle']['status']; ready: boolean }) {
  const [label, bg, fg] =
    status === 'NOT_SET'
      ? ['Set your salary day', '#fff6e5', '#b7791f']
      : status === 'AWAITED'
        ? ['Salary still awaited', '#fff6e5', '#b7791f']
        : status === 'RECEIVED'
          ? ['Salary received this month', '#eef5f0', '#589e67']
          : ready
            ? ['Ready for salary', '#eef5f0', '#589e67']
            : ['Setup needed', '#f7eded', '#af4b4b'];
  return (
    <span className="inline-flex h-[25px] items-center rounded-[20px] px-[6px] text-[12px] font-medium" style={{ background: bg, color: fg }}>
      {label}
    </span>
  );
}

function greeting(now: Date) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(now));
  return h < 12 ? 'Good Morning' : h < 17 ? 'Good Afternoon' : 'Good Evening';
}
function longDate(now: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).formatToParts(now).map((x) => [x.type, x.value]));
  const d = Number(p.day);
  const sfx = d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th';
  return { weekday: p.weekday, rest: `${p.month} ${d}${sfx}, ${p.year}` };
}

export default function DashboardPage() {
  const { me } = useMe();
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const setup = params.get('setup') === '1';
  const closeSetup = () => router.replace(path, { scroll: false });
  const [hide, setHide] = useState(false);
  const [account, setAccount] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const { data: d, error, mutate } = useSWR<Dashboard>('/dashboard', fetcher, { refreshInterval: 30_000 });
  if (error) return <LoadError message={errorMessage(error)} retry={() => mutate()} />;
  if (!d) return <PageSkeleton />;

  const now = new Date();
  const date = longDate(now);
  const acct = d.collectionAccount;
  const verified = me.kycStatus === 'APPROVED';
  // The banner stays until every onboarding step is done, not just identity.
  const setupDone = onboardingSteps(me).complete;
  const pctOfSalary = d.lastSalaryKobo ? Math.round((d.plannedAllocationKobo / d.lastSalaryKobo) * 100) : null;

  return (
    <div className="pb-[20px]">
      {setup && (
        <SetupChecklist
          onClose={closeSetup}
          onDone={(active) => {
            closeSetup();
            void mutate();
            toast('ok', active ? 'Setup complete. Your split rule is active and runs when your next salary arrives.' : 'Setup saved. Your split rule is a draft: activate it from Split Rules once your identity is verified.');
          }}
        />
      )}
      {account && <AccountModal onClose={() => setAccount(false)} />}
      {onboarding && <OnboardingPanel me={me} onClose={() => setOnboarding(false)} />}


      <div>
      {/* Hero 6003:23278 */}
      <section
        className="relative overflow-hidden px-[12px] pb-[20px] pt-[270px] md:h-[300px] md:px-[36px] md:pt-0 xl:h-[341px]"
        style={{
          background:
            'radial-gradient(60% 110% at 67% 100%, rgba(51,167,245,.23) 0%, rgba(51,167,245,.17) 45%, rgba(51,167,245,0) 100%), radial-gradient(37% 110% at 13% 105%, rgba(51,167,245,.31) 0%, rgba(51,167,245,0) 100%), linear-gradient(90deg,#000 0%,#121212 100%)',
        }}
      >
        <NotificationStack welcome={!verified} />
        <div className="relative flex flex-col gap-[16px] md:absolute md:inset-x-[36px] md:bottom-[20px] md:flex-row md:items-end md:justify-between">
          <div className="flex flex-col gap-[12px] md:max-w-[calc(50%-120px)] xl:max-w-none">
            <h1 className="font-[Arimo,sans-serif] text-[28px] leading-[34px] text-white md:text-[24px] md:leading-[30px] lg:text-[30px] lg:leading-[36px] xl:text-[38px] xl:leading-[44px]">
              {greeting(now)}, {me.firstName}!
            </h1>
            <p className="text-[16px] text-[#c1c1c1] md:text-[14px] xl:text-[16px]">
              <span className="font-semibold text-white">{date.weekday},</span> {date.rest}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-[12px] md:flex">
            <a href="/api/statements?format=csv" download className="flex h-[60px] items-center justify-center gap-[8px] rounded-[12px] border border-white/40 bg-black/20 px-[20px] text-[14px] text-white md:h-[48px] md:px-[14px] xl:h-[60px] xl:px-[20px]">
              Export <Image src="/figma/export-16.svg" alt="" width={16} height={16} />
            </a>
            <Link href="/destinations?new=wallet" className="flex h-[60px] items-center justify-center gap-[8px] rounded-[12px] bg-[#33a7f5] px-[20px] text-[14px] text-white md:h-[48px] md:px-[14px] xl:h-[60px] xl:px-[20px]">
              <Image src="/figma/plus-16.svg" alt="" width={16} height={16} /> Create Wallet
            </Link>
          </div>
        </div>
      </section>

      <div className="px-[12px] md:px-[36px]">
        {/* Complete onboarding banner, empty-state frame 6510:11399 */}
        {!setupDone && (
          <div className="mt-[20px] border-b border-[#e4e4e4] pb-[16px]">
            <div className="flex flex-col gap-[16px] rounded-[12px] border border-[#a9dcff] bg-[#f6fbff] p-[16px] md:mx-[28px] md:flex-row md:items-center md:px-[20px] md:py-[19px]">
              <Image src="/figma/kyc-doc.png" alt="" width={40} height={44} className="shrink-0" />
              <div className="flex-1">
                <p className="text-[16px] font-semibold text-[#1f7fbf]">Complete Onboarding</p>
                <p className="text-[14px] text-[#171918]">Verify your account to unlock splitting and get a dedicated account number</p>
              </div>
              <button type="button" onClick={() => setOnboarding(true)} className="flex h-[60px] items-center justify-center gap-[8px] rounded-[12px] bg-[#33a7f5] px-[20px] text-[14px] text-white">
                Complete Onboarding <Image src="/figma/arrow-right-white.svg" alt="" width={16} height={16} />
              </button>
            </div>
          </div>
        )}

        {/* Financial metrics */}
        <div className="grid gap-[20px] py-[20px] md:grid-cols-2 xl:grid-cols-[428px_1fr_1fr_1fr]">
          <div className="flex flex-col gap-[13px] xl:pt-[50px]">
            <p className="text-[16px] text-[#171918]">Salary Account Balance</p>
            <div className="flex items-center gap-[12px]">
              <p className="font-[Arimo,sans-serif] text-[40px] font-bold leading-[46px] text-[#171918] tabular-nums md:text-[50px] md:leading-[57px]">{hide ? '₦••••••' : naira(d.salaryBalanceKobo)}</p>
              <button onClick={() => setHide((h) => !h)} aria-label={hide ? 'Show balance' : 'Hide balance'} className="flex size-[44px] items-center justify-center">
                <Image src="/figma/eye-34.svg" alt="" width={34} height={34} className={clsx(hide && 'opacity-40')} />
              </button>
            </div>
            <p className="flex flex-wrap gap-[12px] text-[14px]">
              <span className="text-[#555653]">{acct?.accountNumber ? `*****${acct.accountNumber.slice(-4)} ${acct.accountName ?? `${me.firstName} ${me.lastName}`}` : 'No account number yet'}</span>
              <button onClick={() => setAccount(true)} className="font-medium text-[#33a7f5] underline underline-offset-2">
                View Account Details
              </button>
            </p>
          </div>
          <Metric title="Split Allocation" href="/rules" value={naira(d.plannedAllocationKobo)}>
            <span className="text-[#555653]">{d.activeRuleCount ? `${d.activeRuleCount} Split running` : 'No set rule'}</span>
            <span className="flex items-center gap-[4px] text-[#11b01e]">
              <Image src="/figma/arrow-up-green.svg" alt="" width={15} height={15} /> {pctOfSalary === null ? '-' : `${pctOfSalary}% of Salary`}
            </span>
          </Metric>
          <Metric title="Total in Wallets" href="/destinations" value={naira(d.totalInWalletsKobo)}>
            <span className="text-[#555653]">Active wallets</span>
            <span className="text-black">{d.walletCount ? `${d.walletsWithTarget} Target wallet${d.walletsWithTarget === 1 ? '' : 's'}` : 'No wallet created'}</span>
          </Metric>
          <Metric
            title="Expected Next Split Run"
            href="/settings"
            value={d.salaryCycle.status === 'NOT_SET' ? '-' : fmtDay(d.salaryCycle.status === 'AWAITED' || d.salaryCycle.status === 'UPCOMING' ? d.salaryCycle.expectedDate : d.salaryCycle.nextExpectedDate)}
          >
            <span className="text-[#555653]">Expected, not confirmed:</span>
            <CycleChip status={d.salaryCycle.status} ready={d.activeRuleCount > 0 && verified} />
          </Metric>
        </div>
        <dl aria-label="All-time totals" className="mt-[12px] grid grid-cols-1 gap-[8px] text-[14px] sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-[12px] bg-white/70 px-[16px] py-[10px]">
            <dt className="text-[#555653]">Total salary received</dt>
            <dd className="font-semibold tabular-nums text-[#171918]">{naira(d.totalSalaryReceivedKobo)}</dd>
          </div>
          <div className="flex items-center justify-between rounded-[12px] bg-white/70 px-[16px] py-[10px]">
            <dt className="text-[#555653]">Total successfully allocated</dt>
            <dd className="font-semibold tabular-nums text-[#171918]">{naira(d.totalAllocatedKobo)}</dd>
          </div>
        </dl>
      </div>

      {/* Dashboard panels */}
      <div className="mx-[12px] flex flex-col gap-[16px] rounded-[32px] border border-[#e4e4e4] bg-white p-[8px] md:mx-[20px] md:p-[16px] md:pb-[20px]">
        <div className="grid gap-[16px] xl:grid-cols-[minmax(0,1fr)_420px]">
          <CashFlow rows={d.cashFlow} />
          <Partition p={d.partition} />
        </div>
        <div className="grid gap-[16px] xl:grid-cols-[minmax(0,1fr)_420px]">
          <LedgerPanel title="Recent Activity & Splits" pageSize={5} tabs={['All Transactions', 'Wallets', 'Beneficiaries']} footer="link" />
          <WalletsPanel wallets={d.wallets} />
        </div>
      </div>
      </div>
    </div>
  );
}


function Metric({ title, href, value, children }: { title: string; href: string; value: string; children: ReactNode }) {
  return (
    <Link href={href} className="flex flex-col gap-[4px] rounded-[20px] p-[20px]" style={{ background: 'linear-gradient(180deg,#eaf6ff 0%,rgba(234,246,255,0) 100%)' }}>
      <span className="flex items-center justify-between text-[16px] text-[#171918]">
        {title} <Image src="/figma/chev-right-18.svg" alt="" width={18} height={18} />
      </span>
      <span className="pt-[36px] text-[28px] font-semibold leading-[40px] text-[#171918] tabular-nums md:text-[32px]">{value}</span>
      <span className="mt-[4px] flex items-center justify-between text-[14px]">{children}</span>
    </Link>
  );
}

/** Board's stacked notification cards with dots; newest in front, rotates every 6 seconds. */
function NotificationStack({ welcome }: { welcome: boolean }) {
  const { data } = useSWR<Page<NotificationItem>>('/notifications?pageSize=3', fetcher);
  const items = data?.items.length
    ? data.items.map((n) => ({ id: n.id, body: n.body || n.title, link: n.link ?? '/notifications' }))
    : [{ id: 'w', body: welcome ? 'Welcome to Paysplit. Your next step is to complete onboarding and verify your identity.' : 'You are all set. Notifications about your salary and splits will show here.', link: welcome ? '/onboarding' : '/notifications' }];
  const [i, setI] = useState(0);
  useEffect(() => {
    if (items.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % items.length), 6000);
    return () => clearInterval(t);
  }, [items.length]);
  const cur = items[i % items.length] ?? items[0]!;
  const fill = 'radial-gradient(120% 90% at 24% 81%, rgba(51,167,245,.23) 0%, rgba(51,167,245,.17) 45%, rgba(51,167,245,0) 100%), #000';
  return (
    <div className="absolute left-[12px] right-[12px] top-[20px] h-[220px] md:left-1/2 md:right-auto md:top-[64px] md:h-[200px] md:w-[184px] md:-translate-x-1/2 lg:w-[260px] xl:left-[558px] xl:top-[98px] xl:h-[243px] xl:w-[329px] xl:translate-x-0">
      <div className="absolute left-[72px] top-[128px] hidden h-[340px] w-[352px] rounded-[20px] opacity-15 lg:block" style={{ background: fill }} aria-hidden />
      <div className="absolute left-[34px] top-[47px] hidden h-[340px] w-[346px] rounded-[20px] opacity-35 lg:block" style={{ background: fill }} aria-hidden />
      <div className="absolute inset-0 flex flex-col gap-[20px] rounded-[20px] p-[20px] md:h-[270px] md:gap-[14px] md:p-[16px] xl:h-[323px] xl:gap-[20px] xl:p-[20px]" style={{ background: fill }}>
        <div className="flex items-center justify-between text-[14px]">
          <span className="flex items-center gap-[7px] text-white">
            <Image src="/figma/bell-15.svg" alt="" width={14} height={14} /> Notification
          </span>
          <Link href={cur.link} className="flex min-h-[44px] items-center gap-[4px] text-[#33a7f5] md:min-h-0">
            View <Image src="/figma/chev-right-blue.svg" alt="" width={15} height={15} />
          </Link>
        </div>
        <p className="line-clamp-4 text-[16px] leading-[24px] text-white md:text-[15px] md:leading-[22px] xl:text-[18px] xl:leading-[27px]" aria-live="polite">
          {cur.body}
        </p>
      </div>
      {items.length > 1 && (
        <div className="absolute bottom-[12px] left-1/2 flex -translate-x-1/2 gap-[2px] md:bottom-[-17px] xl:left-[137px] xl:translate-x-0">
          {items.map((n, k) => (
            <button key={n.id} onClick={() => setI(k)} aria-label={`Show notification ${k + 1}`} className={clsx('h-[4px] rounded-[40px]', k === i ? 'w-[30px] bg-[#33a7f5]' : 'w-[8px] bg-[#17415d]')} />
          ))}
        </div>
      )}
    </div>
  );
}

const H = 298; // plot height from the board
const ZERO = Math.round(H * 0.49); // the dashed ₦0 line

/** Diverging monthly bars: wallets above the line (blue), beneficiaries below (dark). The selected month is solid. */
function CashFlow({ rows, initialRange = 9 }: { rows: Dashboard['cashFlow']; initialRange?: number }) {
  const [range, setRange] = useState(initialRange);
  const [sel, setSel] = useState<number | null>(null);
  const months = useMemo(() => {
    const out: { key: string; label: string; w: number; b: number }[] = [];
    const base = new Date();
    for (let k = range - 1; k >= 0; k--) {
      const d = new Date(base.getFullYear(), base.getMonth() - k, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const r = rows.find((x) => x.month === key);
      out.push({ key, label: `${d.toLocaleString('en-US', { month: 'short' })} ${String(d.getFullYear()).slice(2)}`, w: r?.walletsKobo ?? 0, b: r?.beneficiariesKobo ?? 0 });
    }
    return out;
  }, [rows, range]);
  const active = sel ?? months.length - 1;
  const step = niceStep(Math.max(1, ...months.map((m) => Math.max(m.w, m.b))) / 3);
  const scale = (ZERO - 20) / (step * 3);
  const cur = months[months.length - 1]!;
  const prev = months[months.length - 2];
  const total = cur.w + cur.b;
  const prevTotal = prev ? prev.w + prev.b : 0;
  const growth = prevTotal ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
  const a = months[active] ?? cur;
  const tipRight = active >= months.length - 3;

  return (
    <section className="flex min-w-0 flex-col gap-[20px] px-[8px] pb-[16px] pt-[14px] md:px-[20px]">
      <div className="flex flex-col gap-[16px] md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-[17px]">
          <h2 className="text-[16px] text-[#171918]">Salary Allocation &amp; Split Cash Flow</h2>
          <p className="flex items-end gap-[10px]">
            <span className="text-[32px] font-medium leading-[39px] text-[#171918] tabular-nums">{naira(total)}</span>
            {growth !== null && (
              <span className={clsx('pb-[4px] text-[12px]', growth >= 0 ? 'text-[#11b01e]' : 'text-[#e65d48]')}>
                {growth >= 0 ? '+' : ''}
                {growth}%
              </span>
            )}
            <span className="pb-[4px] text-[12px] text-[#555653]">{growth === null ? 'this month' : 'from last month'}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-[24px]">
          <span className="flex gap-[18px] text-[14px] text-[#171918]">
            <span className="flex items-center gap-[8px]">
              <span className="size-[6px] rounded-full bg-[#33a7f5]" />
              Wallets
            </span>
            <span className="flex items-center gap-[8px]">
              <span className="size-[6px] rounded-full bg-[#171918]" />
              Beneficiaries
            </span>
          </span>
          <label className="relative flex h-[44px] items-center rounded-[12px] border border-[#e4e4e4] bg-[#faf9f6] md:h-[40px]">
            <span className="sr-only">Period</span>
            <select value={range} onChange={(e) => (setRange(Number(e.target.value)), setSel(null))} className="h-full appearance-none bg-transparent pl-[16px] pr-[40px] text-[16px] text-[#171918] outline-none md:text-[14px]">
              <option value={9}>Last 9 months</option>
              <option value={6}>Last 6 months</option>
              <option value={3}>Last 3 months</option>
            </select>
            <Image src="/figma/chev-down-16.svg" alt="" width={16} height={16} className="pointer-events-none absolute right-[16px]" />
          </label>
        </div>
      </div>

      <div className="flex gap-[16px] overflow-x-auto">
        <div className="relative w-[34px] shrink-0" style={{ height: H }} aria-hidden>
          {[3, 2, 1, 0, -1, -2, -3].map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2 text-[11px] text-[#555653]" style={{ top: ZERO - t * step * scale }}>
              {t < 0 ? '-' : ''}
              {short(Math.abs(t) * step)}
            </span>
          ))}
        </div>
        <div className={clsx("flex-1", range > 6 && "min-w-[520px]")}>
          <div className="relative border-b border-[#e4e4e4]" style={{ height: H }}>
            {[3, 2, 1, -1, -2, -3].map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-[#f1f1f1]" style={{ top: ZERO - t * step * scale }} />
            ))}
            <div className="absolute inset-x-0 border-t-[1.5px] border-dashed border-[#5a5b59]" style={{ top: ZERO }} />
            <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${months.length},1fr)` }}>
              {months.map((m, k) => {
                const on = k === active;
                return (
                  <button key={m.key} onClick={() => setSel(k)} aria-label={`${m.label}: ${naira(m.w)} to wallets, ${naira(m.b)} to beneficiaries`} aria-pressed={on} className="relative border-l border-[#e4e4e4]">
                    {m.w > 0 && (
                      <span
                        className={clsx('absolute inset-x-[10px] rounded-t-[20px] border-t-2 border-[#33a7f5]')}
                        style={{ top: ZERO - m.w * scale, height: m.w * scale, background: on ? '#33a7f5' : 'linear-gradient(180deg,#eaf6ff 0%,rgba(255,255,255,0) 100%)' }}
                      />
                    )}
                    {m.b > 0 && (
                      <span
                        className={clsx('absolute inset-x-[10px] rounded-b-[18px] border-b-2 border-[#171918]')}
                        style={{ top: ZERO, height: m.b * scale, background: on ? '#191a19' : 'linear-gradient(180deg,rgba(255,255,255,0) 0%,#f4f4f3 100%)' }}
                      />
                    )}
                    {on && (
                      <span className="absolute right-[-1px] top-0 h-full border-r-[1.5px] border-dashed border-[#555653]">
                        <span className="absolute -right-[7px] size-[12px] rounded-full border-[1.5px] border-[#33a7f5] bg-[#d6efff]" style={{ top: ZERO - 6 }} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div
              className="pointer-events-none absolute top-[40px] w-[166px] rounded-[12px] border border-[#e4e4e4] bg-white p-[12px]"
              style={tipRight ? { right: `calc(${((months.length - active) / months.length) * 100}% + 12px)` } : { left: `calc(${((active + 1) / months.length) * 100}% + 12px)` }}
            >
              <p className="text-[12px] text-[#555653]">{new Date(`${a.key}-01T12:00:00`).toLocaleString('en-US', { month: 'long', year: 'numeric' })}</p>
              <p className="mt-[12px] flex items-center gap-[8px] text-[14px] font-medium text-black">
                <span className="size-[6px] rounded-full bg-[#33a7f5]" />+{naira(a.w)}
              </p>
              <p className="mt-[8px] flex items-center gap-[8px] text-[14px] font-medium text-black">
                <span className="size-[6px] rounded-full bg-[#171918]" />-{naira(a.b)}
              </p>
            </div>
          </div>
          <div className="mt-[16px] grid text-center text-[14px] text-[#555653]" style={{ gridTemplateColumns: `repeat(${months.length},1fr)` }}>
            {months.map((m) => (
              <span key={m.key}>{m.label}</span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function niceStep(v: number) {
  const raw = Math.max(v, 100_000); // at least ₦1,000 per step so empty charts still read sensibly
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
const short = (k: number) => (k >= 100_000_000 ? `₦${+(k / 100_000_000).toFixed(1)}m` : k >= 100_000 ? `₦${Math.round(k / 100_000)}k` : naira(k));

function Partition({ p }: { p: Dashboard['partition'] }) {
  const base = p.baselineKobo || 1;
  const w = (p.walletsKobo / base) * 100;
  const b = (p.beneficiariesKobo / base) * 100;
  const left = p.baselineKobo ? Math.round((p.remainingKobo / p.baselineKobo) * 100) : null;
  return (
    <section className="flex flex-col gap-[16px] rounded-[24px] border border-[#e4e4e4] bg-[#f9f9f9] p-[8px]">
      <div className="flex items-center justify-between px-[20px] pt-[12px]">
        <h2 className="text-[18px] text-[#171918]">Salary Partition</h2>
        <Link href="/rules" className="flex min-h-[44px] items-center gap-[2px] text-[16px] text-[#33a7f5] md:min-h-0">
          See rules <Image src="/figma/chev-right-blue.svg" alt="" width={18} height={18} />
        </Link>
      </div>
      <div className="flex flex-1 flex-col justify-between gap-[49px] rounded-[20px] border border-[#e4e4e4] bg-white p-[20px]">
        <div className="flex justify-center pt-[44px]">
          <div
            className="relative size-[188px] rounded-full"
            style={{ background: `conic-gradient(#33a7f5 0 ${w}%, #171918 ${w}% ${w + b}%, #e4e4e4 ${w + b}% 100%)` }}
            role="img"
            aria-label={`Wallets ${Math.round(w)}%, beneficiaries ${Math.round(b)}%, ${left ?? 0}% stays in your salary account`}
          >
            <div className="absolute inset-[20px] flex flex-col items-center justify-center gap-[8px] rounded-full border border-dashed border-[#cacaca] bg-white shadow-[0_0_12px_rgba(0,0,0,0.08)]">
              <span className="text-[10px] font-medium text-black">Salary Remaining</span>
              <span className="text-[22px] font-semibold text-[#171918] tabular-nums">{naira(p.remainingKobo)}</span>
              <span className="text-[10px] text-[#11b01e]">{left === null ? '-' : left}% Left</span>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-[28px]">
          {[
            { k: p.walletsKobo, l: 'Wallets', c: '#33a7f5', href: '/destinations' },
            { k: p.beneficiariesKobo, l: 'Beneficiaries', c: '#171918', href: '/destinations?tab=beneficiaries' },
          ].map((x) => (
            <Link key={x.l} href={x.href} className="flex items-center gap-[10px]">
              <span className="h-[38px] w-[4px] rounded-[2px]" style={{ background: x.c }} />
              <span className="flex-1">
                <span className="block text-[18px] font-medium text-[#171918] tabular-nums">{naira(x.k)}</span>
                <span className="block text-[12px] text-[#555653]">{x.l}</span>
              </span>
              <Image src="/figma/chev-right-16.svg" alt="" width={16} height={16} />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function WalletsPanel({ wallets }: { wallets: Dashboard['wallets'] }) {
  return (
    <section className="flex flex-col gap-[16px] overflow-hidden rounded-[24px] border border-[#e4e4e4] bg-[#f9f9f9] p-[8px]">
      <Link href="/destinations" className="flex items-center justify-between px-[20px] pt-[12px]">
        <h2 className="text-[18px] text-[#171918]">Wallets</h2>
        <Image src="/figma/chev-right-18.svg" alt="" width={18} height={18} />
      </Link>
      {wallets.length ? (
        <div className="flex flex-col">
          {wallets.slice(0, 3).map((w, k) => {
            const tone = WALLET_TONE[w.color ?? 'BLUE'];
            return (
              <Link
                key={w.id}
                href={`/destinations/wallets/${w.id}`}
                className={clsx('relative flex h-[115px] items-start justify-between gap-[16px] rounded-[22px] p-[16px]', k > 0 && '-mt-[44px]')}
                style={{ background: `linear-gradient(180deg, ${tone.soft} 0%, #ffffff 100%)`, zIndex: k }}
              >
                <span className="flex items-center gap-[9px]">
                  <span className="flex size-[39px] items-center justify-center rounded-[5.85px]" style={{ background: tone.tile }}>
                    <Image src={walletIcon(w.category)} alt="" width={27} height={27} />
                  </span>
                  <span>
                    <span className="block text-[14px] font-medium text-black">{w.name}</span>
                    <span className="block text-[12px] text-[#555653]">{catLabel(w.category)}</span>
                  </span>
                </span>
                <span className="pt-[8px] text-[18px] text-[#171918] tabular-nums">{naira(w.balanceKobo)}</span>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-[6px] px-[16px] py-[40px] text-center">
          <p className="text-[20px] text-black">No wallet yet</p>
          <p className="text-[14px] text-black">You have no wallet to display yet. Create a wallet</p>
          <Link href="/destinations?new=wallet" className="mt-[8px] flex h-[44px] items-center rounded-[4px] bg-[#33a7f5] px-[10px] text-[14px] text-white md:h-[27px]">
            Create Wallet
          </Link>
        </div>
      )}
    </section>
  );
}
