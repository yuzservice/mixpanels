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
    <div className="space-y-4">
      {/* 1 & 2. Desktop Split (Wallet Hero + KPIs) / Mobile Stacked */}
      <div className="grid xl:grid-cols-12 gap-5 items-stretch">
      {/* 1. Unified Hero Card: Executive Navy-Blue Wallet + Embedded Important Announcement */}
      <section className="xl:col-span-6 mp-wave-card mp-stagger relative overflow-hidden rounded-2xl border border-blue-800/60 p-5 sm:p-6 flex flex-col justify-between" style={{ animationDelay: '0.03s' }}>
        <svg className="mp-wave-flow pointer-events-none absolute inset-0 w-[120%] h-full opacity-45" viewBox="0 0 420 200" preserveAspectRatio="none">
          <path d="M-20 132 C 80 72, 165 170, 265 104 C 345 50, 395 124, 455 86" fill="none" stroke="#93c5fd" strokeWidth="1.8" strokeOpacity="0.7" />
          <path d="M-20 156 C 95 100, 185 182, 285 126 C 365 78, 405 144, 455 112" fill="none" stroke="#ffffff" strokeWidth="1.4" strokeOpacity="0.5" />
          <path d="M-20 104 C 75 56, 155 140, 255 82 C 335 34, 385 96, 455 64" fill="none" stroke="#60a5fa" strokeWidth="1.2" strokeOpacity="0.6" />
        </svg>

        <div className="relative z-10 space-y-4">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-blue-200/90">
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

          <div className="flex items-baseline gap-2">
            <span className="text-[28px] font-black tracking-tight tabular-nums">
              {hideBalance ? '••••••' : Math.round(me.wallet_balance).toLocaleString()}
            </span>
            <span className="text-xs font-semibold text-blue-200">تومان</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setShowTopupModal(true)}
              className="h-10 flex items-center justify-center gap-1.5 rounded-xl bg-white text-xs font-extrabold shadow-sm hover:bg-blue-50 transition active:scale-[0.98]"
              style={{ color: '#0B1B36' }}
            >
              <Plus className="h-4 w-4" />
              <span>افزایش موجودی</span>
            </button>
            <button
              type="button"
              onClick={onOpenWallet}
              className="h-10 flex items-center justify-center gap-1.5 rounded-xl bg-white/12 hover:bg-white/20 border border-white/25 text-xs font-bold text-white transition active:scale-[0.98]"
            >
              <span>گزارش مالی</span>
            </button>
          </div>

          {/* Embedded Announcement Bar (Eye-catching, without "فعال") */}
          <div className="pt-1">
            {currentAnn ? (
              <button
                type="button"
                onClick={() => setShowAnnModal(true)}
                className={`w-full flex items-center gap-2 rounded-xl border px-3 py-2 text-right transition group ${
                  currentAnn.is_pinned
                    ? 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-300/45'
                    : 'bg-amber-400/15 hover:bg-amber-400/25 border-amber-300/40'
                }`}
              >
                <span
                  className={`rounded px-1.5 py-0.5 text-[9.5px] font-black shrink-0 ${
                    currentAnn.is_pinned
                      ? 'bg-rose-300 text-slate-900'
                      : 'bg-amber-300 text-slate-900'
                  }`}
                >
                  {currentAnn.is_pinned ? 'فوری' : 'اطلاعیه'}
                </span>
                <p className="text-[11px] font-semibold text-white truncate flex-1">
                  {currentAnn.title}
                </p>
                <ChevronLeft className="h-3.5 w-3.5 text-white/80 shrink-0 transition group-hover:-translate-x-0.5" />
              </button>
            ) : (
              <div className="w-full flex items-center gap-2 rounded-xl border border-amber-300/40 bg-amber-400/15 px-3 py-2 text-right">
                <span className="rounded bg-amber-300 px-1.5 py-0.5 text-[9.5px] font-black text-slate-900 shrink-0">
                  اطلاعیه
                </span>
                <span className="text-[10.5px] font-semibold text-white truncate">
                  در حال حاضر اطلاعیه جدیدی ثبت نشده است
                </span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. KPI Cards (Active Users + Expiring Soon + Consumed/Unused Traffic) */}
      <section className="xl:col-span-6 space-y-2.5 sm:space-y-3 mp-stagger" style={{ animationDelay: '0.08s' }}>
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          <div
            onClick={onOpenUsers}
            className="soft-card cursor-pointer rounded-xl p-3.5 space-y-1 hover:border-slate-300 transition active:scale-[0.98]"
          >
            <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-500">
              <span>کاربران فعال</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
            </div>
            <p className="text-xl font-black text-slate-900 dark:text-white tabular-nums">{stats?.active_users ?? 0}</p>
            <p className="text-[10px] text-slate-400 tabular-nums">
              کل: <strong className="text-slate-700 dark:text-slate-200">{stats?.total_users ?? users.length}</strong> • آنلاین:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400">{stats?.active_users ?? 0}</strong>
            </p>
          </div>

          {(() => {
            const nowMs = Date.now();
            const soonMs = (alertCfg.expireSoonDays || 3) * 86400 * 1000;
            const soonCount = users.filter(
              (u) => u.status === 'active' && u.expire_at && new Date(u.expire_at).getTime() > nowMs && new Date(u.expire_at).getTime() - nowMs <= soonMs
            ).length;
            return (
              <div
                onClick={onOpenUsers}
                className="soft-card cursor-pointer rounded-xl p-3.5 space-y-1 hover:border-slate-300 transition active:scale-[0.98]"
              >
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-500">
                  <span>در آستانه انقضا</span>
                  <span className="rounded bg-amber-50 dark:bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-800 dark:text-amber-300">
                    پیگیری
                  </span>
                </div>
                <p className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
                  {soonCount.toLocaleString('fa-IR')} <span className="text-[11px] font-semibold text-slate-400">کاربر</span>
                </p>
                <p className="text-[10px] text-slate-400">
                  کمتر از {(alertCfg.expireSoonDays || 3).toLocaleString('fa-IR')} روز مانده
                </p>
              </div>
            );
          })()}
        </div>

        <div className="soft-card rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">ترافیک مصرف‌شده</span>
            <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/80 dark:border-emerald-500/30 px-2 py-0.5 text-[9.5px] font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
              مصرف‌نشده (سود شما): {totalTrafficBytes > 0 ? `${formatGB(remainingTrafficBytes)} گیگ` : 'نامحدود'}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
              {formatGB(usedTrafficBytes)} <span className="text-xs font-semibold text-slate-400">گیگابایت</span>
            </div>
            <div className="text-[10.5px] font-semibold text-slate-500 tabular-nums">
              ترافیک کل: {totalTrafficBytes > 0 ? `${formatGB(totalTrafficBytes)} گیگ` : 'نامحدود'}
            </div>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#132D58] dark:bg-blue-400 transition-all"
              style={{
                width: `${totalTrafficBytes > 0 ? Math.min(100, Math.max(4, Math.round((usedTrafficBytes / totalTrafficBytes) * 100))) : 10}%`,
              }}
            />
          </div>
        </div>
      </section>
      </div>

      {/* 3 & 4. Desktop Split: Quick Create User + Usage Report */}
      <div className="grid lg:grid-cols-12 gap-4 items-start">
      {/* 3. Quick Create User Card (Formal Prototype Style) */}
      <section className="lg:col-span-5 soft-card mp-stagger rounded-2xl p-4 space-y-3" style={{ animationDelay: '0.13s' }}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">ساخت سریع کاربر</h2>
          <span className="text-[10px] font-medium text-slate-400">تحویل فوری ساب</span>
        </div>

        {panelGroups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3.5 text-center space-y-2">
            <p className="text-[11px] text-slate-500">ابتدا یک گروه تامین‌کننده بسازید تا ساخت سریع فعال شود.</p>
            <button
              type="button"
              onClick={onOpenMarketplace}
              className="rounded-lg bg-[#0B1B36] px-3.5 py-1.5 text-[11px] font-bold text-white"
            >
              + انتخاب از سرورها
            </button>
          </div>
        ) : (
          <form onSubmit={handleQuickCreate} className="space-y-2.5">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">انتخاب گروه تامین‌کننده</label>
              <select
                value={qsGroupId || panelGroups[0]?.id || ''}
                onChange={(e) => setQsGroupId(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 text-xs font-bold text-slate-800 dark:text-white focus:border-[#132D58] focus:outline-none"
              >
                {panelGroups.map((pg) => (
                  <option key={pg.id} value={pg.id}>
                    {pg.name} ({pg.panel_ids.length} پنل)
                  </option>
                ))}
              </select>
            </div>

            {(() => {
              const pkgs = presetPackages.filter((p) => p.forCreate && p.gb > 0 && p.days > 0).length > 0
                ? presetPackages.filter((p) => p.forCreate && p.gb > 0 && p.days > 0).slice(0, 3)
                : [
                    { id: 'd1', title: 'اقتصادی', gb: 30, days: 30, forCreate: true, forRenew: true },
                    { id: 'd2', title: 'استاندارد', gb: 50, days: 30, forCreate: true, forRenew: true },
                    { id: 'd3', title: 'پرفروش', gb: 100, days: 30, forCreate: true, forRenew: true },
                  ];
              return (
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
                        className={`rounded-lg border py-2 px-1.5 text-[10.5px] font-bold transition ${
                          active
                            ? 'border-[#0B1B36] dark:border-slate-200 bg-[#0B1B36] dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                        }`}
                      >
                        {pk.gb.toLocaleString('fa-IR')} گیگ • {pk.days.toLocaleString('fa-IR')} روز
                      </button>
                    );
                  })}
                </div>
              );
            })()}

            <label className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3 py-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <span>محاسبه زمان از اولین اتصال ({qsDays.toLocaleString('fa-IR')} روز)</span>
              <input
                type="checkbox"
                checked={qsOnHold}
                onChange={(e) => setQsOnHold(e.target.checked)}
                className="w-4 h-4 accent-[#0B1B36]"
              />
            </label>

            <div className="flex items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={qsUsername}
                onChange={(e) => setQsUsername(e.target.value)}
                placeholder="نام کاربری (خالی = تصادفی)"
                className="flex-1 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-left focus:outline-none focus:border-[#132D58]"
              />
              <button
                type="submit"
                disabled={qsCreating}
                className="h-9 px-4 rounded-lg bg-[#0B1B36] dark:bg-white text-white dark:text-slate-900 text-xs font-extrabold hover:opacity-90 disabled:opacity-60 transition shrink-0"
              >
                {qsCreating ? '...' : 'ایجاد کاربر'}
              </button>
            </div>

            {(() => {
              const activePg = panelGroups.find((pg) => pg.id === (qsGroupId || panelGroups[0]?.id));
              const selPanels = activePg ? panels.filter((p) => activePg.panel_ids.includes(p.id)) : [];
              if (selPanels.length === 0) return null;
              const maxPrice = Math.max(...selPanels.map((p) => p.price_per_gb || 0));
              return (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>
                      حداکثر تعرفه هر گیگ:{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {Math.round(maxPrice).toLocaleString('fa-IR')} تومان
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowQsPriceDetails((v) => !v)}
                      className="underline font-semibold hover:text-slate-800 dark:hover:text-white"
                    >
                      {showQsPriceDetails ? 'بستن' : 'جزئیات نرخ'}
                    </button>
                  </div>
                  {showQsPriceDetails && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-2 space-y-1">
                      {selPanels.map((sp) => (
                        <div key={sp.id} className="flex items-center justify-between text-[10px]">
                          <span className="text-slate-700 dark:text-slate-200 font-semibold truncate">{sp.name}</span>
                          <span className="text-[#132D58] dark:text-blue-300 font-extrabold tabular-nums shrink-0">
                            {Math.round(sp.price_per_gb).toLocaleString('fa-IR')} ت / گیگ
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </form>
        )}
      </section>

      {/* 4. Usage Report Card (Formal Prototype Style) */}
      <section className="lg:col-span-7 soft-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">نمودار مصرف</h2>
          <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => setUsageRange('7d')}
              className={`rounded-md px-2.5 py-0.5 transition ${
                usageRange === '7d'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              ۷ روزه
            </button>
            <button
              type="button"
              onClick={() => setUsageRange('30d')}
              className={`rounded-md px-2.5 py-0.5 transition ${
                usageRange === '30d'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              ۳۰ روزه
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] tabular-nums">
          <span className="text-slate-500">
            حجم مصرفی: <strong className="text-slate-900 dark:text-white">{formatGB(usedTrafficBytes)} گیگ</strong>
          </span>
          <span className="text-slate-500">
            هزینه: <strong className="text-slate-900 dark:text-white">{Math.round(periodCost).toLocaleString()} تومان</strong>
          </span>
        </div>

        {/* Clean Formal Bar Chart */}
        {(() => {
          const bars =
            usageRange === '7d'
              ? usageSeries
              : usageSeries.filter((_, i) => i % Math.max(1, Math.floor(usageSeries.length / 7)) === 0).slice(-7);
          const maxCost = Math.max(1, ...bars.map((b) => b.cost || 0));
          return (
            <div className="space-y-1.5 pt-1">
              <div className="h-20 flex items-end gap-1.5">
                {bars.map((b, idx) => {
                  const pct = b.cost > 0 ? Math.max(12, Math.round((b.cost / maxCost) * 100)) : 8;
                  return (
                    <div
                      key={idx}
                      title={`${b.label}: ${Math.round(b.cost).toLocaleString()} تومان`}
                      className="flex-1 rounded-t-md bg-[#132D58] dark:bg-blue-400/85 transition-all"
                      style={{ height: `${pct}%` }}
                    />
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-[9.5px] text-slate-400 tabular-nums">
                {bars.map((b, i) => (
                  <span key={i} className="truncate">{b?.label}</span>
                ))}
              </div>
            </div>
          );
        })()}
      </section>
      </div>

      {/* 5. Segmented Card: Recent Transactions | Topup Requests */}
      <section className="soft-card mp-stagger rounded-2xl p-4 space-y-3" style={{ animationDelay: '0.2s' }}>
        <div className="flex items-center justify-between gap-2">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[10.5px] font-bold flex-1">
            <button
              type="button"
              onClick={() => setActivityTab('tx')}
              className={`rounded-md py-1 transition ${
                activityTab === 'tx'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              تراکنش‌های اخیر
            </button>
            <button
              type="button"
              onClick={() => setActivityTab('topups')}
              className={`rounded-md py-1 transition flex items-center justify-center gap-1 ${
                activityTab === 'topups'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <span>درخواست‌های شارژ</span>
              {topups.length > 0 && <span className="tabular-nums">({topups.length})</span>}
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenWallet}
            className="text-[10.5px] font-bold text-[#132D58] dark:text-blue-400 hover:underline shrink-0"
          >
            همه ‹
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
