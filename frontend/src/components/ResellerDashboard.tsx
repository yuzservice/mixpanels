import { useEffect, useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  Plus,
  ChevronLeft,
  Sparkles,
  CheckCircle2,
  Clock,
  XCircle,
  X,
  Play,
  Megaphone,
  ChevronRight,
  Receipt,
  Users,
  Cloud,
  Zap,
  Bell,
  SlidersHorizontal,
  AlertTriangle,
  Timer,
} from 'lucide-react';
import { api, Announcement, Panel, PanelGroup, ResellerStats, SubUser, TopupRequest, WalletAccount, WalletLedgerEntry } from '../api/client';
import { PresetPackage } from '../lib/presets';

interface Props {
  me: WalletAccount;
  users: SubUser[];
  panelGroups: PanelGroup[];
  panels?: Panel[];
  panelsCount: number;
  walletLedger?: WalletLedgerEntry[];
  onNotify: (type: 'ok' | 'err', msg: string) => void;
  onOpenMarketplace: () => void;
  onOpenUsers: () => void;
  onOpenCreateUser: () => void;
  onOpenConfigs: () => void;
  onOpenWallet: () => void;
  onOpenQuickStart?: () => void;
}

function formatGB(bytes: number): string {
  if (!bytes || bytes <= 0) return '۰';
  return (bytes / (1024 * 1024 * 1024)).toFixed(1);
}

export default function ResellerDashboard({
  me,
  users,
  panelGroups,
  panels = [],
  panelsCount,
  walletLedger,
  onNotify,
  onOpenMarketplace,
  onOpenUsers,
  onOpenCreateUser,
  onOpenWallet,
  onOpenQuickStart,
}: Props) {
  const [stats, setStats] = useState<ResellerStats | null>(null);
  const [topups, setTopups] = useState<TopupRequest[]>([]);
  const [ledger, setLedger] = useState<WalletLedgerEntry[]>([]);
  const [usageRange, setUsageRange] = useState<'7d' | '30d'>('7d');
  const [activityTab, setActivityTab] = useState<'tx' | 'topups'>('tx');
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [annIndex, setAnnIndex] = useState(0);
  const [showAnnModal, setShowAnnModal] = useState(false);
  const [hideBalance, setHideBalance] = useState(false);
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [tAmount, setTAmount] = useState('500000');
  const [tRef, setTRef] = useState('');
  const [tReceiptUrl, setTReceiptUrl] = useState('');
  const [tReceiptMode, setTReceiptMode] = useState<'image' | 'text'>('image');
  const [tUploadingReceipt, setTUploadingReceipt] = useState(false);
  const [rotatingCard, setRotatingCard] = useState<{ card_number: string; owner_name: string; bank_name: string } | null>(null);

  useEffect(() => {
    if (!showTopupModal) return;
    api.getRotatingPaymentCard()
      .then((res) => setRotatingCard(res.card))
      .catch(() => setRotatingCard(null));
  }, [showTopupModal]);
  const [qsGroupId, setQsGroupId] = useState<string>('');
  const [qsGb, setQsGb] = useState<number>(50);
  const [qsDays, setQsDays] = useState<number>(30);
  const [qsOnHold, setQsOnHold] = useState<boolean>(true);
  const [qsUsername, setQsUsername] = useState<string>('');
  const [qsCreating, setQsCreating] = useState<boolean>(false);
  const [showQsPriceDetails, setShowQsPriceDetails] = useState<boolean>(false);
  const [presetPackages, setPresetPackages] = useState<PresetPackage[]>([]);
  const [showAlertCfg, setShowAlertCfg] = useState(false);
  const [alertCfg, setAlertCfg] = useState<{
    showExpired: boolean;
    showLimited: boolean;
    showExpiringSoon: boolean;
    expireSoonDays: number;
    showLowBalance: boolean;
    lowBalanceAmount: number;
  }>(() => {
    try {
      const saved = localStorage.getItem('mp_reseller_alerts');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return {
      showExpired: true,
      showLimited: true,
      showExpiringSoon: true,
      expireSoonDays: 3,
      showLowBalance: true,
      lowBalanceAmount: 100000,
    };
  });

  const updateAlertCfg = (patch: Partial<typeof alertCfg>) => {
    setAlertCfg((prev) => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem('mp_reseller_alerts', JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  useEffect(() => {
    if (!qsGroupId && panelGroups.length > 0) {
      setQsGroupId(panelGroups[0].id);
    }
  }, [panelGroups, qsGroupId]);

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const grp = panelGroups.find((g) => g.id === qsGroupId) || panelGroups[0];
    if (!grp || grp.panel_ids.length === 0) {
      onNotify('err', 'ابتدا یک گروه تامین‌کننده بسازید');
      onOpenMarketplace();
      return;
    }
    const cleanName = qsUsername.trim() || `user_${Math.floor(1000 + Math.random() * 9000)}`;
    setQsCreating(true);
    try {
      const expireAt = qsOnHold ? null : new Date(Date.now() + qsDays * 86400 * 1000).toISOString();
      await api.createUser({
        username: cleanName,
        data_limit_bytes: Math.round(qsGb * 1024 * 1024 * 1024),
        expire_at: expireAt,
        on_hold_days: qsOnHold ? qsDays : 0,
        ip_limit: 0,
        note: 'ساخت سریع کاربر',
        panel_group_id: grp.id,
        panel_ids: grp.panel_ids,
      });
      setQsUsername('');
      onNotify('ok', `کاربر ${cleanName} ساخته شد`);
      onOpenUsers();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ساخت سریع کاربر');
    } finally {
      setQsCreating(false);
    }
  };

  const loadReseller = async () => {
    try {
      const [s, t, anns, rset] = await Promise.all([
        api.resellerStats(),
        api.listResellerTopups(),
        api.listAnnouncements().catch(() => [] as Announcement[]),
        api.getResellerSettings().catch(() => null),
      ]);
      setStats(s);
      setTopups(t);
      setAnnouncements(anns);
      if (rset?.preset_packages?.length) setPresetPackages(rset.preset_packages as PresetPackage[]);
      if (anns.length > 0) setAnnIndex(0);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (walletLedger) setLedger(walletLedger);
  }, [walletLedger]);

  useEffect(() => {
    loadReseller();
  }, []);

  const handleTopupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tRef.trim() && !tReceiptUrl.trim()) {
      onNotify('err', 'لطفاً تصویر رسید یا متن رسید واریزی را وارد کنید');
      return;
    }
    try {
      await api.createResellerTopup({
        amount: Number(tAmount),
        method: 'card_to_card',
        reference_code: tRef.trim(),
        receipt_url: tReceiptUrl.trim(),
      } as unknown as { amount: number; method: string; reference_code: string });
      setTRef('');
      setTReceiptUrl('');
      setShowTopupModal(false);
      onNotify('ok', 'درخواست شارژ ثبت شد و پس از تایید سوپرادمین به کیف پول اضافه می‌شود.');
      loadReseller();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ثبت درخواست شارژ');
    }
  };

  const totalTrafficBytes = users.reduce((acc, u) => acc + (u.data_limit_bytes || 0), 0);
  const usedTrafficBytes = users.reduce((acc, u) => acc + (u.used_bytes || 0), 0);
  const remainingTrafficBytes = Math.max(0, totalTrafficBytes - usedTrafficBytes);

  // Build 7-day or 30-day usage chart series from wallet_ledger usage_charge entries
  const usageSeries = useMemo(() => {
    const days = usageRange === '7d' ? 7 : 30;
    const now = new Date();
    const buckets: { label: string; cost: number }[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const dayKey = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('fa-IR', { weekday: 'long' });
      const dayCost = ledger
        .filter((e) => e.entry_type === 'usage_charge' && e.created_at.slice(0, 10) === dayKey)
        .reduce((sum, e) => sum + Math.abs(e.amount), 0);
      buckets.push({ label, cost: dayCost });
    }
    return buckets;
  }, [ledger, usageRange]);

  const periodCost = useMemo(() => usageSeries.reduce((s, b) => s + b.cost, 0), [usageSeries]);
  const chartPoints = useMemo(() => {
    const maxVal = Math.max(1, ...usageSeries.map((b) => b.cost));
    const w = 320;
    const h = 76;
    const padX = 8;
    const padY = 10;
    return usageSeries.map((b, idx) => {
      const x = usageSeries.length === 1 ? w / 2 : padX + (idx / (usageSeries.length - 1)) * (w - padX * 2);
      const y = h - padY - (b.cost / maxVal) * (h - padY * 2);
      return { x, y, cost: b.cost, label: b.label };
    });
  }, [usageSeries]);
  const chartPolyline = chartPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const lastChartPt = chartPoints[chartPoints.length - 1];
  const recentTx = ledger.slice(0, 4);

  const currentAnn = announcements[annIndex] || null;
  const formatFaDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('fa-IR', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch {
      return '';
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Row: Dashboard Title (mobile/tablet only since desktop header shows it) + آموزش و راه‌اندازی */}
      <div className="flex items-center justify-between gap-2 lg:hidden">
        <div className="min-w-0">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">داشبورد نمایندگی</h2>
          <p className="text-[11px] text-slate-400">نمای کلی فروش، موجودی و اطلاعیه‌ها</p>
        </div>
        {onOpenQuickStart && (
          <button
            type="button"
            onClick={onOpenQuickStart}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-2xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-[11px] font-extrabold text-indigo-700 hover:bg-indigo-100 transition active:scale-95"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>آموزش و راه‌اندازی</span>
          </button>
        )}
      </div>

      {/* Page Intro Strip + Desktop Quick-Start Button */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-100 dark:border-indigo-500/20 bg-indigo-50/70 dark:bg-indigo-500/10 px-3.5 py-2 text-[11px] text-indigo-900 dark:text-indigo-200">
        <span className="truncate">نمای کلی فروش، موجودی کیف پول و ساخت سریع اشتراک در یک نگاه.</span>
        {onOpenQuickStart && (
          <button
            type="button"
            onClick={onOpenQuickStart}
            className="hidden lg:inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-500/30 px-3 py-1 text-[11px] font-extrabold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 transition"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>آموزش و راه‌اندازی</span>
          </button>
        )}
      </div>

      {/* 1 & 2. Desktop Split (Wallet Hero + 2x2 KPIs) / Mobile Stacked */}
      <div className="grid xl:grid-cols-12 gap-5 items-stretch">
      {/* 1. Unified Hero Card: Wallet + Embedded Important Announcement */}
      <section className="xl:col-span-6 mp-wave-card mp-stagger relative overflow-hidden rounded-[26px] p-5 sm:p-6 flex flex-col justify-between" style={{ animationDelay: '0.03s' }}>
        <div className="mp-orb-float pointer-events-none absolute -top-10 -left-10 w-36 h-36 rounded-full bg-cyan-300/20 blur-2xl" />
        <div className="mp-orb-float pointer-events-none absolute -bottom-10 -right-8 w-32 h-32 rounded-full bg-indigo-300/20 blur-2xl" style={{ animationDelay: '-3s' }} />
        <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-25" viewBox="0 0 400 180" preserveAspectRatio="none">
          <path className="mp-wave-flow" d="M-20,120 C70,40 160,170 250,90 C320,30 370,110 430,70" fill="none" stroke="white" strokeWidth="1.5" />
          <path d="M-20,135 C80,55 170,180 260,100 C330,40 380,120 430,85" fill="none" stroke="white" strokeWidth="1.2" opacity="0.7" />
          <path className="mp-wave-flow" d="M-20,150 C90,70 180,190 270,110 C340,50 390,130 430,100" fill="none" stroke="white" strokeWidth="1" opacity="0.6" />
          <circle cx="315" cy="36" r="2.5" fill="white" opacity="0.8" />
          <path d="M290 22 v8 M286 26 h8" stroke="white" strokeWidth="1.4" strokeLinecap="round" opacity="0.7" />
        </svg>

        <div className="relative z-10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-sky-100">
              <span>موجودی کیف پول</span>
              <button
                type="button"
                onClick={() => setHideBalance((v) => !v)}
                className="rounded-lg p-1 hover:bg-white/15 transition"
                title="نمایش / مخفی کردن موجودی"
              >
                {hideBalance ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-medium backdrop-blur tabular-nums">
              اعتبار منفی: -{me.negative_grace_limit.toLocaleString()} ت
            </span>
          </div>

          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tracking-tight tabular-nums">
              {hideBalance ? '••••••' : Math.round(me.wallet_balance).toLocaleString()}
            </span>
            <span className="text-sm font-medium text-sky-100">تومان</span>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setShowTopupModal(true)}
              className="flex items-center gap-1.5 rounded-2xl bg-white px-4 py-2.5 text-xs font-bold text-indigo-700 shadow-md hover:bg-sky-50 transition"
              style={{ color: '#4338ca' }}
            >
              <Plus className="h-4 w-4" />
              <span>افزایش موجودی</span>
            </button>
            <button
              type="button"
              onClick={onOpenWallet}
              className="flex items-center gap-1 text-xs font-medium text-sky-50 hover:text-white transition"
            >
              <span>تراکنش‌ها</span>
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          {/* Embedded Announcement Bar (Always visible in Wallet Card: Urgent vs General) */}
          <div className="pt-3 border-t border-white/15">
            {currentAnn ? (
              <button
                type="button"
                onClick={() => setShowAnnModal(true)}
                className={`w-full flex items-center gap-2.5 rounded-2xl border px-3 py-2 text-right transition group ${
                  currentAnn.is_pinned
                    ? 'bg-rose-950/35 hover:bg-rose-950/45 border-rose-300/35'
                    : 'bg-slate-950/25 hover:bg-slate-950/35 border-white/15'
                }`}
              >
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span
                    className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                      currentAnn.is_pinned ? 'bg-rose-300' : 'bg-sky-300'
                    }`}
                  />
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                      currentAnn.is_pinned ? 'bg-rose-400' : 'bg-sky-300'
                    }`}
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-bold shrink-0 ${
                        currentAnn.is_pinned
                          ? 'bg-rose-400/25 text-rose-100 border border-rose-300/30'
                          : 'bg-sky-400/25 text-sky-100 border border-sky-200/30'
                      }`}
                    >
                      {currentAnn.is_pinned ? 'اطلاعیه اضطراری' : 'اطلاعیه عمومی'}
                    </span>
                    <span className="text-[9.5px] text-sky-100/80 tabular-nums shrink-0">
                      {formatFaDate(currentAnn.created_at)}
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-white/95 truncate mt-0.5">
                    {currentAnn.title}
                  </p>
                </div>
                <div className="flex items-center gap-0.5 shrink-0 text-[10px] font-bold text-sky-100/90">
                  <span>مشاهده</span>
                  <ChevronLeft className="h-3.5 w-3.5 transition group-hover:-translate-x-0.5" />
                </div>
              </button>
            ) : (
              <div className="w-full flex items-center justify-between gap-2.5 rounded-2xl bg-slate-950/20 border border-white/15 px-3 py-2 text-right">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="rounded-md bg-sky-400/25 border border-sky-200/30 px-1.5 py-0.5 text-[9.5px] font-bold text-sky-100 shrink-0">
                    اطلاعیه عمومی
                  </span>
                  <span className="text-[11px] text-white/85 truncate">در حال حاضر اطلاعیه جدیدی ثبت نشده است</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. KPI Cards (Active Users + Remaining Traffic + Desktop Expiring Soon & Period Usage) */}
      <section className="xl:col-span-6 grid grid-cols-2 gap-3 sm:gap-4 mp-stagger" style={{ animationDelay: '0.08s' }}>
        <div
          onClick={onOpenUsers}
          className="soft-card cursor-pointer rounded-2xl p-3.5 space-y-2 hover:border-emerald-300/60 hover:-translate-y-0.5 active:scale-[0.98]"
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-50 to-teal-100/70 border border-emerald-200/70 flex items-center justify-center text-emerald-600">
              <Users className="h-4 w-4 mp-float" />
            </div>
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-500">کاربران فعال</div>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">{stats?.active_users ?? 0}</p>
            <p className="text-[10px] text-slate-400 tabular-nums mt-0.5">
              کل: <strong className="text-slate-600 dark:text-slate-200">{stats?.total_users ?? users.length}</strong> • آنلاین:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400">{stats?.active_users ?? 0}</strong>
            </p>
          </div>
        </div>

        <div className="soft-card rounded-2xl p-3.5 space-y-2 hover:border-indigo-300/60 hover:-translate-y-0.5">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-50 to-sky-100/70 border border-indigo-200/70 flex items-center justify-center text-indigo-600">
              <Cloud className="h-4 w-4 mp-float" />
            </div>
            <svg className="w-6 h-6 -rotate-90" viewBox="0 0 28 28">
              <circle cx="14" cy="14" r="10" fill="none" stroke="currentColor" className="text-slate-200 dark:text-slate-700" strokeWidth="3" />
              <circle className="mp-gauge-draw" cx="14" cy="14" r="10" fill="none" stroke="#4f46e5" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-500">ترافیک مانده</div>
            <p className="text-2xl font-extrabold text-indigo-700 dark:text-indigo-400 tabular-nums mt-0.5">
              {totalTrafficBytes > 0 ? formatGB(remainingTrafficBytes) : 'نامحدود'}{' '}
              {totalTrafficBytes > 0 && <span className="text-xs font-semibold">گیگ</span>}
            </p>
            <p className="text-[10px] text-slate-400 tabular-nums mt-0.5">
              کل ترافیک: <strong className="text-slate-600 dark:text-slate-200">{totalTrafficBytes > 0 ? `${formatGB(totalTrafficBytes)} گیگ` : 'نامحدود'}</strong>
            </p>
          </div>
        </div>

        {/* Desktop-only KPI 3: Total Consumed */}
        <div className="hidden xl:flex flex-col justify-between soft-card rounded-2xl p-4 space-y-2 hover:border-cyan-300/60 transition">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-50 to-sky-100/70 border border-cyan-200/70 flex items-center justify-center text-cyan-600">
              <Zap className="h-4 w-4 mp-float" />
            </div>
            <span className="text-[10px] font-bold text-slate-400">کل مصرف</span>
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-500">مصرف ثبت‌شده دوره</div>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
              {formatGB(users.reduce((s, u) => s + (u.used_bytes || 0), 0))}{' '}
              <span className="text-xs font-semibold">گیگ</span>
            </p>
            <p className="text-[10px] text-slate-400 tabular-nums mt-0.5">
              از {panelGroups.length.toLocaleString('fa-IR')} گروه تامین‌کننده
            </p>
          </div>
        </div>

        {/* Desktop-only KPI 4: Expiring Soon / Renewal Opportunity */}
        {(() => {
          const nowMs = Date.now();
          const soonMs = (alertCfg.expireSoonDays || 3) * 86400 * 1000;
          const soonCount = users.filter(
            (u) => u.status === 'active' && u.expire_at && new Date(u.expire_at).getTime() > nowMs && new Date(u.expire_at).getTime() - nowMs <= soonMs
          ).length;
          return (
            <div
              onClick={onOpenUsers}
              className="hidden xl:flex flex-col justify-between soft-card cursor-pointer rounded-2xl p-4 space-y-2 hover:border-rose-300/60 hover:-translate-y-0.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-50 to-amber-100/70 border border-rose-200/70 flex items-center justify-center text-rose-600">
                  <Timer className="h-4 w-4 mp-float" />
                </div>
                <span className="rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-300 px-2 py-0.5 text-[10px] font-bold">
                  فرصت تمدید
                </span>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500">در آستانه انقضا</div>
                <p className="text-2xl font-extrabold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                  {soonCount.toLocaleString('fa-IR')} <span className="text-xs font-semibold">اشتراک</span>
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  کمتر از {(alertCfg.expireSoonDays || 3).toLocaleString('fa-IR')} روز مانده • کلیک برای تمدید
                </p>
              </div>
            </div>
          );
        })()}
      </section>
      </div>

      {/* 2b. Actionable Alerts & Follow-ups */}
      {(() => {
        const expiredUsers = users.filter((u) => u.status === 'expired');
        const limitedUsers = users.filter((u) => u.status === 'limited');
        const nowMs = Date.now();
        const soonMs = (alertCfg.expireSoonDays || 3) * 86400 * 1000;
        const expiringSoon = users.filter(
          (u) => u.status === 'active' && u.expire_at && new Date(u.expire_at).getTime() > nowMs && new Date(u.expire_at).getTime() - nowMs <= soonMs
        );
        const lowBalance = alertCfg.showLowBalance && (me.wallet_balance || 0) <= (alertCfg.lowBalanceAmount || 100000);
        const rejectedTopups = topups.filter((t) => t.status === 'rejected');

        const alerts: { key: string; label: string; sub: string; tone: 'rose' | 'amber' | 'sky'; onClick: () => void }[] = [];
        if (alertCfg.showExpired && expiredUsers.length > 0) {
          alerts.push({
            key: 'expired',
            label: `${expiredUsers.length.toLocaleString('fa-IR')} کاربر منقضی شده`,
            sub: 'نیازمند تمدید اشتراک',
            tone: 'rose',
            onClick: onOpenUsers,
          });
        }
        if (alertCfg.showLimited && limitedUsers.length > 0) {
          alerts.push({
            key: 'limited',
            label: `${limitedUsers.length.toLocaleString('fa-IR')} کاربر اتمام حجم`,
            sub: 'نیازمند افزایش حجم یا تمدید',
            tone: 'amber',
            onClick: onOpenUsers,
          });
        }
        if (alertCfg.showExpiringSoon && expiringSoon.length > 0) {
          alerts.push({
            key: 'soon',
            label: `${expiringSoon.length.toLocaleString('fa-IR')} اشتراک در آستانه انقضا`,
            sub: `کمتر از ${(alertCfg.expireSoonDays || 3).toLocaleString('fa-IR')} روز مانده`,
            tone: 'amber',
            onClick: onOpenUsers,
          });
        }
        if (lowBalance) {
          alerts.push({
            key: 'lowbal',
            label: 'موجودی کیف پول کم است',
            sub: `موجودی فعلی: ${Math.round(me.wallet_balance).toLocaleString('fa-IR')} تومان`,
            tone: 'rose',
            onClick: () => setShowTopupModal(true),
          });
        }
        if (rejectedTopups.length > 0) {
          alerts.push({
            key: 'rejtopup',
            label: `${rejectedTopups.length.toLocaleString('fa-IR')} درخواست شارژ رد شده`,
            sub: 'بررسی وضعیت شارژ در کیف پول',
            tone: 'sky',
            onClick: onOpenWallet,
          });
        }

        if (alerts.length === 0 && !showAlertCfg) return null;

        return (
          <section className="soft-card mp-stagger rounded-[24px] p-4 space-y-2.5" style={{ animationDelay: '0.11s' }}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Bell className="h-3.5 w-3.5" />
                </div>
                <div>
                  <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">اعلان‌ها و پیگیری فوری</h2>
                  <p className="text-[10px] text-slate-400">موارد نیازمند تمدید، شارژ یا پیگیری</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAlertCfg((v) => !v)}
                className={`flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[10px] font-bold transition ${
                  showAlertCfg
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" />
                تنظیمات
              </button>
            </div>

            {showAlertCfg && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 p-3 space-y-2 text-[11px]">
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span>کاربران منقضی</span>
                    <input type="checkbox" checked={alertCfg.showExpired} onChange={(e) => updateAlertCfg({ showExpired: e.target.checked })} className="accent-indigo-600" />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span>اتمام حجم</span>
                    <input type="checkbox" checked={alertCfg.showLimited} onChange={(e) => updateAlertCfg({ showLimited: e.target.checked })} className="accent-indigo-600" />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span>در آستانه انقضا</span>
                    <input type="checkbox" checked={alertCfg.showExpiringSoon} onChange={(e) => updateAlertCfg({ showExpiringSoon: e.target.checked })} className="accent-indigo-600" />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span>هشدار موجودی کم</span>
                    <input type="checkbox" checked={alertCfg.showLowBalance} onChange={(e) => updateAlertCfg({ showLowBalance: e.target.checked })} className="accent-indigo-600" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <span className="block text-[9.5px] text-slate-400 mb-0.5">روز مانده به انقضا</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={alertCfg.expireSoonDays}
                      onChange={(e) => updateAlertCfg({ expireSoonDays: Number(e.target.value) || 3 })}
                      className="w-full h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] text-center"
                    />
                  </div>
                  <div>
                    <span className="block text-[9.5px] text-slate-400 mb-0.5">حداقل موجودی (تومان)</span>
                    <input
                      type="number"
                      min={0}
                      step={50000}
                      value={alertCfg.lowBalanceAmount}
                      onChange={(e) => updateAlertCfg({ lowBalanceAmount: Number(e.target.value) || 0 })}
                      className="w-full h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] text-center"
                    />
                  </div>
                </div>
              </div>
            )}

            {alerts.length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                {alerts.map((al) => (
                  <button
                    key={al.key}
                    type="button"
                    onClick={al.onClick}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 text-right bg-[#F8FAFC] dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-900 transition"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertTriangle
                        className={`h-3.5 w-3.5 shrink-0 ${
                          al.tone === 'rose' ? 'text-rose-500' : al.tone === 'amber' ? 'text-amber-500' : 'text-sky-500'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">{al.label}</p>
                        <p className="text-[9.5px] text-slate-400 truncate">{al.sub}</p>
                      </div>
                    </div>
                    <ChevronLeft className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {/* 3 & 4. Desktop Split: Quick Create User + Usage Report */}
      <div className="grid lg:grid-cols-12 gap-5 items-start">
      {/* 3. Quick Create User Card */}
      <section className="lg:col-span-5 soft-card mp-stagger rounded-[24px] p-5 space-y-3 border-indigo-100" style={{ animationDelay: '0.13s' }}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 text-white flex items-center justify-center mp-glow-pulse">
              <Zap className="h-4 w-4 mp-float fill-current" />
            </div>
            <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">ساخت سریع کاربر</h2>
          </div>
        </div>

        {panelGroups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3.5 text-center space-y-2">
            <p className="text-[11px] text-slate-500">ابتدا یک گروه تامین‌کننده بسازید تا ساخت سریع فعال شود.</p>
            <button
              type="button"
              onClick={onOpenMarketplace}
              className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-[11px] font-bold text-white"
            >
              + ساخت گروه تامین‌کننده
            </button>
          </div>
        ) : (
          <form onSubmit={handleQuickCreate} className="space-y-2.5">
            <div className="space-y-1">
              <label className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400">انتخاب گروه تامین‌کننده</label>
              <div className={`grid gap-1.5 ${panelGroups.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {panelGroups.slice(0, 2).map((pg) => {
                  const active = (qsGroupId || panelGroups[0]?.id) === pg.id;
                  return (
                    <button
                      key={pg.id}
                      type="button"
                      onClick={() => setQsGroupId(pg.id)}
                      className={`rounded-xl border px-2.5 py-2 text-right transition ${
                        active
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                          : 'border-slate-200 bg-[#F8FAFC] text-slate-700'
                      }`}
                    >
                      <div className="text-[11px] font-extrabold truncate">{pg.name}</div>
                      <div className="text-[10px] opacity-75 tabular-nums">{pg.panel_ids.length} پنل متصل</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {(() => {
              const pkgs = presetPackages.filter((p) => p.forCreate && p.gb > 0 && p.days > 0).length > 0
                ? presetPackages.filter((p) => p.forCreate && p.gb > 0 && p.days > 0).slice(0, 3)
                : [
                    { id: 'd1', title: 'بسته اقتصادی', gb: 30, days: 30, forCreate: true, forRenew: true },
                    { id: 'd2', title: 'بسته استاندارد', gb: 50, days: 30, forCreate: true, forRenew: true },
                    { id: 'd3', title: 'بسته پرفروش', gb: 100, days: 30, forCreate: true, forRenew: true },
                  ];
              return (
                <div className="space-y-1">
                  <label className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400">بسته‌های آماده</label>
                  <div className="grid grid-cols-3 gap-1.5 tabular-nums">
                    {pkgs.map((pk) => {
                      const active = qsGb === pk.gb && qsDays === pk.days;
                      return (
                        <button
                          key={pk.id}
                          type="button"
                          onClick={() => {
                            setQsGb(pk.gb);
                            setQsDays(pk.days);
                          }}
                          className={`flex flex-col items-start rounded-xl border px-2.5 py-1.5 text-right transition ${
                            active
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-200 shadow-xs'
                              : 'border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-indigo-300'
                          }`}
                        >
                          <span className="text-[10.5px] font-extrabold leading-tight truncate w-full">{pk.title}</span>
                          <span className="text-[9.5px] opacity-75">
                            {pk.gb.toLocaleString('fa-IR')} گیگ • {pk.days.toLocaleString('fa-IR')} روز
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-1.5 text-[10.5px] cursor-pointer">
              <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
                <Timer className="h-3.5 w-3.5 text-indigo-500" />
                محاسبه زمان از اولین اتصال ({qsDays} روز)
              </span>
              <input
                type="checkbox"
                checked={qsOnHold}
                onChange={(e) => setQsOnHold(e.target.checked)}
                className="accent-indigo-600"
              />
            </label>

            {(() => {
              const activePg = panelGroups.find((pg) => pg.id === (qsGroupId || panelGroups[0]?.id));
              const selPanels = activePg ? panels.filter((p) => activePg.panel_ids.includes(p.id)) : [];
              if (selPanels.length === 0) return null;
              const maxPrice = Math.max(...selPanels.map((p) => p.price_per_gb || 0));
              return (
                <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/70 dark:bg-indigo-500/10 px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-slate-600 dark:text-slate-300">
                      حداکثر تعرفه: <strong className="text-indigo-700 dark:text-indigo-300 font-black tabular-nums">{Math.round(maxPrice).toLocaleString('fa-IR')} ت / گیگ</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowQsPriceDetails((v) => !v)}
                      className="text-[10.5px] font-extrabold text-indigo-600 dark:text-indigo-300 hover:underline shrink-0"
                    >
                      {showQsPriceDetails ? 'بستن' : 'جزئیات'}
                    </button>
                  </div>
                  {showQsPriceDetails && (
                    <div className="border-t border-indigo-200/60 dark:border-indigo-500/20 pt-1.5 space-y-1">
                      {selPanels.map((sp) => (
                        <div key={sp.id} className="flex items-center justify-between text-[10.5px]">
                          <span className="text-slate-700 dark:text-slate-200 font-semibold truncate">{sp.name}</span>
                          <span className="text-indigo-600 dark:text-indigo-300 font-extrabold tabular-nums shrink-0">
                            {Math.round(sp.price_per_gb).toLocaleString('fa-IR')} ت / گیگ
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={qsUsername}
                onChange={(e) => setQsUsername(e.target.value)}
                placeholder="نام کاربری (یا خالی = تصادفی)"
                className="flex-1 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                disabled={qsCreating}
                className="mp-btn-primary shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold text-white disabled:opacity-60"
              >
                {qsCreating ? '...' : 'ایجاد کاربر'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 4. Usage Report Card */}
      <section className="lg:col-span-7 soft-card rounded-[24px] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-slate-900">گزارش مصرف</h2>
          <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setUsageRange('7d')}
              className={`rounded-lg px-3 py-1 text-[11px] font-bold transition ${
                usageRange === '7d'
                  ? 'bg-white text-emerald-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              ۷ روزه
            </button>
            <button
              type="button"
              onClick={() => setUsageRange('30d')}
              className={`rounded-lg px-3 py-1 text-[11px] font-bold transition ${
                usageRange === '30d'
                  ? 'bg-white text-emerald-600 shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              ۳۰ روزه
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 tabular-nums">
          <div className="space-y-0.5 text-right">
            <div className="text-[11px] text-slate-400">حجم مصرفی</div>
            <div className="text-sm font-extrabold text-slate-900">
              {formatGB(usedTrafficBytes)} گیگابایت
            </div>
          </div>
          <div className="space-y-0.5 text-left">
            <div className="text-[11px] text-slate-400">هزینه مصرف</div>
            <div className="text-sm font-extrabold text-slate-900">
              {Math.round(periodCost).toLocaleString()} تومان
            </div>
          </div>
        </div>

        {/* Clean Dashed Grid + Smooth Emerald Line Chart */}
        <div className="space-y-1.5 pt-1">
          <div className="relative h-20 w-full">
            <svg viewBox="0 0 320 76" className="h-full w-full overflow-visible" preserveAspectRatio="none">
              <line x1="0" y1="12" x2="320" y2="12" stroke="currentColor" strokeDasharray="3 4" className="text-slate-200 dark:text-slate-700" strokeWidth="1" />
              <line x1="0" y1="39" x2="320" y2="39" stroke="currentColor" strokeDasharray="3 4" className="text-slate-200 dark:text-slate-700" strokeWidth="1" />
              <line x1="0" y1="66" x2="320" y2="66" stroke="currentColor" strokeDasharray="3 4" className="text-slate-200 dark:text-slate-700" strokeWidth="1" />
              {chartPoints.length > 1 && (
                <polyline
                  className="mp-chart-draw"
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={chartPolyline}
                />
              )}
              {lastChartPt && (
                <>
                  <circle
                    cx={lastChartPt.x}
                    cy={lastChartPt.y}
                    r="8"
                    fill="#10b981"
                    opacity="0.25"
                    className="animate-ping"
                    style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                  />
                  <circle cx={lastChartPt.x} cy={lastChartPt.y} r="4" fill="#10b981" stroke="#ffffff" strokeWidth="1.5" />
                </>
              )}
            </svg>
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            {(usageRange === '7d'
              ? usageSeries
              : [usageSeries[0], usageSeries[7], usageSeries[14], usageSeries[21], usageSeries[usageSeries.length - 1]]
            ).map((b, i) => (
              <span key={i} className="truncate">{b?.label}</span>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] tabular-nums">
          <span className="text-slate-400">حجم مانده کل کاربران</span>
          <strong className="text-slate-800">
            {totalTrafficBytes > 0 ? `${formatGB(remainingTrafficBytes)} گیگابایت` : 'نامحدود'}
          </strong>
        </div>
      </section>
      </div>

      {/* 5 & 6. Desktop Split: My Supplier Groups (5 cols) + Recent Transactions (7 cols) */}
      <div className="grid lg:grid-cols-12 gap-5 items-start">
      {/* 5. My Supplier Groups Card */}
      <section className="lg:col-span-5 soft-card rounded-[24px] p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">گروه‌های تامین‌کننده من ({panelGroups.length})</h2>
          <button
            type="button"
            onClick={onOpenMarketplace}
            className="flex items-center gap-0.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            <span>مشاهده همه ({panelsCount})</span>
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>

        {panelGroups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center space-y-2">
            <p className="text-xs text-slate-400">هنوز گروه تامین‌کننده‌ای نساخته‌اید.</p>
            <button
              type="button"
              onClick={onOpenMarketplace}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              + انتخاب از تامین‌کننده‌ها
            </button>
          </div>
        ) : (
          <div className={`grid gap-2.5 ${panelGroups.length === 1 ? 'grid-cols-1' : 'sm:grid-cols-2'}`}>
            {panelGroups.map((pg) => (
              <div
                key={pg.id}
                className="flex items-center justify-between rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 px-3.5 py-3"
              >
                <div className="flex items-center gap-2.5">
                  <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: pg.color }} />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{pg.name}</span>
                      {pg.is_recommended && <Sparkles className="h-3 w-3 text-amber-400" />}
                    </div>
                    <p className="text-[11px] text-slate-400 tabular-nums">{pg.panel_ids.length} پنل متصل</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenCreateUser}
                  className="rounded-xl bg-indigo-50 dark:bg-indigo-600/20 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600 hover:text-white transition"
                >
                  + کاربر
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 6. Segmented Card: Recent Transactions | Topup Requests */}
      <section className="lg:col-span-7 soft-card mp-stagger rounded-[24px] p-5 space-y-3" style={{ animationDelay: '0.2s' }}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">تراکنش‌های اخیر</h2>
          <button
            type="button"
            onClick={onOpenWallet}
            className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-600 hover:text-emerald-700 transition shrink-0"
          >
            <span>مشاهده همه</span>
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-950 p-1 text-[11px]">
          <button
            type="button"
            onClick={() => setActivityTab('tx')}
            className={`rounded-lg py-1.5 font-bold transition ${
              activityTab === 'tx'
                ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            تراکنش‌های اخیر
          </button>
          <button
            type="button"
            onClick={() => setActivityTab('topups')}
            className={`rounded-lg py-1.5 font-bold transition flex items-center justify-center gap-1.5 ${
              activityTab === 'topups'
                ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-xs'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <span>درخواست‌های شارژ</span>
            {topups.length > 0 && (
              <span className="rounded-full bg-indigo-100 dark:bg-indigo-500/25 px-1.5 py-0.5 text-[9.5px] font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                {topups.length}
              </span>
            )}
          </button>
        </div>

        {activityTab === 'tx' ? (
          recentTx.length === 0 ? (
            <div className="py-5 flex flex-col items-center justify-center gap-2 text-center">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-50 to-teal-100/70 border border-emerald-200/70 text-emerald-600 flex items-center justify-center mp-float">
                <Receipt className="h-4 w-4" />
              </div>
              <p className="text-xs font-semibold text-slate-600">تراکنشی در این بخش ندارید</p>
            </div>
          ) : (
            <div className="space-y-2">
              {recentTx.map((tx) => {
                const isPos = tx.amount >= 0;
                const cleanDesc = (tx.description || tx.entry_type)
                  .replace(/^Traffic usage on\s+/i, 'مصرف ترافیک ')
                  .replace(/\s*\(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\)$/, '');
                return (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 truncate">{cleanDesc}</div>
                      <div className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                        {new Date(tx.created_at).toLocaleString('fa-IR', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                    <div
                      dir="ltr"
                      className={`font-extrabold tabular-nums shrink-0 ${
                        isPos ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {isPos ? '+' : ''}{Math.round(tx.amount).toLocaleString()} ت
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : topups.length === 0 ? (
          <div className="py-6 flex flex-col items-center justify-center gap-2.5 text-center">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Clock className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-slate-600">درخواست شارژی ثبت نشده است</p>
          </div>
        ) : (
          <div className="space-y-2">
            {topups.slice(0, 4).map((tp) => (
              <div
                key={tp.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-bold text-slate-800 tabular-nums">{tp.amount.toLocaleString()} تومان</span>
                  <p dir="ltr" className="text-[10.5px] font-mono text-slate-400 text-left">Ref: {tp.reference_code}</p>
                </div>
                {tp.status === 'approved' ? (
                  <span className="flex items-center gap-1 text-emerald-600 font-medium"><CheckCircle2 className="h-3.5 w-3.5" /> تایید شد</span>
                ) : tp.status === 'pending' ? (
                  <span className="flex items-center gap-1 text-amber-600 font-medium"><Clock className="h-3.5 w-3.5" /> در انتظار</span>
                ) : (
                  <span className="flex items-center gap-1 text-rose-600 font-medium"><XCircle className="h-3.5 w-3.5" /> رد شد</span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
      </div>

      {/* Topup Request Modal / Sheet (Full Card-to-Card Form) */}
      {showTopupModal && (
        <div
          onClick={() => setShowTopupModal(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-xs"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleTopupSubmit}
            className="w-full max-w-md space-y-3.5 rounded-t-[28px] sm:rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">افزایش موجودی کیف پول</h3>
              <button type="button" onClick={() => setShowTopupModal(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/10 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-indigo-300">کارت به کارت (مقصد چرخشی)</span>
                <span className="text-slate-300 font-semibold">
                  {rotatingCard ? `${rotatingCard.bank_name} • ${rotatingCard.owner_name}` : 'کارت از پنل مدیریت تنظیم نشده'}
                </span>
              </div>
              {rotatingCard && (
                <div className="flex items-center justify-between rounded-xl border border-slate-700 bg-slate-950 px-3 py-2">
                  <span dir="ltr" className="text-xs font-extrabold tracking-wider text-white tabular-nums">
                    {rotatingCard.card_number}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(rotatingCard.card_number.replace(/[^0-9]/g, ''));
                      onNotify('ok', 'شماره کارت کپی شد');
                    }}
                    className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-indigo-500"
                  >
                    کپی
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5 tabular-nums">
              {[500000, 1000000, 2000000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTAmount(String(preset))}
                  className="rounded-xl border border-slate-700 bg-slate-950 py-2 text-[11px] font-bold text-slate-200 hover:border-indigo-500"
                >
                  {preset.toLocaleString()} ت
                </button>
              ))}
            </div>

            <div>
              <label className="text-[11px] font-medium text-slate-400">مبلغ شارژ (تومان)</label>
              <input
                required
                dir="ltr"
                type="number"
                min="10000"
                value={tAmount}
                onChange={(e) => setTAmount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-left tabular-nums"
              />
            </div>

            {/* Mandatory Bold Receipt Upload / Text Box */}
            <div className="rounded-2xl border border-indigo-500/35 bg-indigo-500/10 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-white">
                  رسید واریزی <span className="text-rose-400">*</span>
                </span>
                <div className="inline-flex rounded-xl bg-slate-950 border border-slate-800 p-0.5 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => setTReceiptMode('image')}
                    className={`rounded-lg px-2.5 py-1 font-bold transition ${
                      tReceiptMode === 'image' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    تصویر رسید
                  </button>
                  <button
                    type="button"
                    onClick={() => setTReceiptMode('text')}
                    className={`rounded-lg px-2.5 py-1 font-bold transition ${
                      tReceiptMode === 'text' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    متن رسید
                  </button>
                </div>
              </div>

              {tReceiptMode === 'image' ? (
                <label className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-indigo-400/50 bg-slate-950 px-4 py-4 text-center cursor-pointer hover:border-indigo-400 transition">
                  <span className="text-xs font-extrabold text-slate-100">
                    {tUploadingReceipt
                      ? 'در حال آپلود تصویر رسید...'
                      : tReceiptUrl
                        ? 'تصویر رسید پیوست شد (برای تغییر کلیک کنید)'
                        : 'انتخاب و آپلود تصویر فیش واریزی'}
                  </span>
                  <span className="text-[10px] text-slate-400">فرمت‌های مجاز: JPG, PNG, WebP</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={tUploadingReceipt}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setTUploadingReceipt(true);
                      try {
                        const res = await api.uploadTopupReceipt(f);
                        setTReceiptUrl(res.url);
                        onNotify('ok', 'تصویر رسید آپلود شد');
                      } catch (err) {
                        onNotify('err', err instanceof Error ? err.message : 'خطا در آپلود رسید');
                      } finally {
                        setTUploadingReceipt(false);
                      }
                    }}
                  />
                </label>
              ) : (
                <textarea
                  rows={3}
                  value={tRef}
                  onChange={(e) => setTRef(e.target.value)}
                  placeholder="متن پیامک بانکی یا جزئیات رسید واریزی را اینجا بنویسید یا پیست کنید..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-white outline-none focus:border-indigo-500"
                />
              )}
            </div>
            <button className="mp-btn-primary w-full rounded-2xl py-3 text-xs font-bold text-white">
              ثبت درخواست شارژ
            </button>
          </form>
        </div>
      )}

      {/* Full Announcement Detail Modal */}
      {showAnnModal && currentAnn && (
        <div
          onClick={() => setShowAnnModal(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 p-0 sm:p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-white border border-slate-200 shadow-2xl overflow-hidden max-h-[88vh] flex flex-col"
          >
            <div className="mp-wave-card px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                    currentAnn.is_pinned
                      ? 'bg-rose-400/25 border-rose-200/40 text-rose-100'
                      : 'bg-sky-400/25 border-sky-200/40 text-sky-100'
                  }`}
                >
                  <Megaphone className="h-3 w-3" />
                  {currentAnn.is_pinned ? 'اطلاعیه اضطراری' : 'اطلاعیه عمومی'}
                </span>
                <span className="text-[10.5px] text-sky-100 tabular-nums">
                  {formatFaDate(currentAnn.created_at)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowAnnModal(false)}
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 overflow-y-auto flex-1">
              {currentAnn.media_url && (
                <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-900">
                  {currentAnn.media_type === 'video' ? (
                    <video
                      src={currentAnn.media_url}
                      controls
                      className="w-full max-h-60 object-contain bg-black"
                    />
                  ) : (
                    <img
                      src={currentAnn.media_url}
                      alt={currentAnn.title}
                      className="w-full max-h-60 object-cover"
                    />
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <h3 className="text-sm font-extrabold text-slate-900 leading-snug">{currentAnn.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">{currentAnn.body}</p>
              </div>
            </div>

            <div className="p-4 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
              {announcements.length > 1 ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAnnIndex((i) => (i - 1 + announcements.length) % announcements.length)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                    قبلی
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnnIndex((i) => (i + 1) % announcements.length)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"
                  >
                    بعدی
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-[10.5px] font-bold text-slate-400 px-1 tabular-nums">
                    {annIndex + 1}/{announcements.length}
                  </span>
                </div>
              ) : <div />}
              <button
                type="button"
                onClick={() => setShowAnnModal(false)}
                className="mp-btn-primary rounded-xl px-5 py-2 text-xs font-bold text-white"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
