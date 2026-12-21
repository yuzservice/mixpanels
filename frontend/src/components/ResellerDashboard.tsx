import { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  Plus,
  Store,
  Sliders,
  BarChart3,
  ChevronLeft,
  Sparkles,
  CheckCircle2,
  Clock,
  XCircle,
  X,
} from 'lucide-react';
import { api, PanelGroup, ResellerStats, SubUser, TopupRequest, WalletAccount } from '../api/client';

interface Props {
  me: WalletAccount;
  users: SubUser[];
  panelGroups: PanelGroup[];
  panelsCount: number;
  onNotify: (type: 'ok' | 'err', msg: string) => void;
  onOpenMarketplace: () => void;
  onOpenUsers: () => void;
  onOpenCreateUser: () => void;
  onOpenConfigs: () => void;
  onOpenWallet: () => void;
}

function formatGB(bytes: number): string {
  if (!bytes || bytes <= 0) return '۰';
  return (bytes / (1024 * 1024 * 1024)).toFixed(1);
}

export default function ResellerDashboard({
  me,
  users,
  panelGroups,
  panelsCount,
  onNotify,
  onOpenMarketplace,
  onOpenUsers,
  onOpenCreateUser,
  onOpenConfigs,
  onOpenWallet,
}: Props) {
  const [stats, setStats] = useState<ResellerStats | null>(null);
  const [topups, setTopups] = useState<TopupRequest[]>([]);
  const [hideBalance, setHideBalance] = useState(false);
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [tAmount, setTAmount] = useState('500000');
  const [tMethod, setTMethod] = useState<'card_to_card' | 'usdt_trc20' | 'gateway'>('card_to_card');
  const [tRef, setTRef] = useState('');

  const loadReseller = async () => {
    try {
      const [s, t] = await Promise.all([api.resellerStats(), api.listResellerTopups()]);
      setStats(s);
      setTopups(t);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadReseller();
  }, []);

  const handleTopupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createResellerTopup({
        amount: Number(tAmount),
        method: tMethod,
        reference_code: tRef,
      });
      setTRef('');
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

  return (
    <div className="space-y-5">
      {/* Hero Blue Wave Wallet Card */}
      <section className="mp-wave-card relative overflow-hidden rounded-[26px] p-5 sm:p-6">
        <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-20" viewBox="0 0 400 180" preserveAspectRatio="none">
          <path d="M-20,120 C70,40 160,170 250,90 C320,30 370,110 430,70" fill="none" stroke="white" strokeWidth="1.5" />
          <path d="M-20,135 C80,55 170,180 260,100 C330,40 380,120 430,85" fill="none" stroke="white" strokeWidth="1.2" />
          <path d="M-20,150 C90,70 180,190 270,110 C340,50 390,130 430,100" fill="none" stroke="white" strokeWidth="1" />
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
        </div>
      </section>

      {/* 4 Quick Action Tiles */}
      <section className="grid grid-cols-4 gap-2 text-center">
        <button type="button" onClick={onOpenCreateUser} className="group flex flex-col items-center gap-1.5">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-500/20 bg-indigo-500/10 text-indigo-400 transition group-hover:bg-indigo-600 group-hover:text-white">
            <Plus className="h-6 w-6" />
          </div>
          <span className="text-[11px] font-semibold text-slate-300 leading-tight">ساخت کاربر</span>
        </button>

        <button type="button" onClick={onOpenMarketplace} className="group flex flex-col items-center gap-1.5">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-500/20 bg-sky-500/10 text-sky-400 transition group-hover:bg-sky-600 group-hover:text-white">
            <Store className="h-6 w-6" />
          </div>
          <span className="text-[11px] font-semibold text-slate-300 leading-tight">تامین‌کننده‌ها</span>
        </button>

        <button type="button" onClick={onOpenConfigs} className="group flex flex-col items-center gap-1.5">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-500/20 bg-indigo-500/10 text-indigo-400 transition group-hover:bg-indigo-600 group-hover:text-white">
            <Sliders className="h-6 w-6" />
          </div>
          <span className="text-[11px] font-semibold text-slate-300 leading-tight">ویرایش لینک‌ها</span>
        </button>

        <button type="button" onClick={onOpenWallet} className="group flex flex-col items-center gap-1.5">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-500/20 bg-sky-500/10 text-sky-400 transition group-hover:bg-sky-600 group-hover:text-white">
            <BarChart3 className="h-6 w-6" />
          </div>
          <span className="text-[11px] font-semibold text-slate-300 leading-tight">گزارش مصرف</span>
        </button>
      </section>

      {/* 2 KPI Cards (Active Users + Remaining Traffic) */}
      <section className="grid grid-cols-2 gap-3">
        <div
          onClick={onOpenUsers}
          className="cursor-pointer rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-1.5 hover:border-indigo-500/40 transition"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>کاربران فعال</span>
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
          </div>
          <p className="text-2xl font-extrabold text-white tabular-nums">{stats?.active_users ?? 0}</p>
          <p className="text-[10.5px] text-slate-400 tabular-nums">
            کل کاربران: <strong className="text-slate-200">{stats?.total_users ?? users.length}</strong> • آنلاین:{' '}
            <strong className="text-emerald-400">{stats?.active_users ?? 0}</strong>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>ترافیک مانده</span>
            <span className="h-2 w-2 rounded-full bg-indigo-500" />
          </div>
          <p className="text-2xl font-extrabold text-indigo-400 tabular-nums">
            {totalTrafficBytes > 0 ? formatGB(remainingTrafficBytes) : 'نامحدود'}{' '}
            {totalTrafficBytes > 0 && <span className="text-xs font-semibold">گیگ</span>}
          </p>
          <p className="text-[10.5px] text-slate-400 tabular-nums">
            کل ترافیک: <strong className="text-slate-200">{totalTrafficBytes > 0 ? `${formatGB(totalTrafficBytes)} گیگ` : 'نامحدود'}</strong>
          </p>
        </div>
      </section>

      {/* My Supplier Groups Card */}
      <section className="rounded-[24px] border border-slate-800 bg-slate-900/70 p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">گروه‌های تامین‌کننده من ({panelGroups.length})</h2>
          <button
            type="button"
            onClick={onOpenMarketplace}
            className="flex items-center gap-0.5 text-xs font-semibold text-indigo-400 hover:text-indigo-300"
          >
            <span>مشاهده همه ({panelsCount})</span>
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>

        {panelGroups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-700 p-5 text-center space-y-2">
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
          <div className="grid gap-2.5 sm:grid-cols-2">
            {panelGroups.map((pg) => (
              <div
                key={pg.id}
                className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-950 px-3.5 py-3"
              >
                <div className="flex items-center gap-2.5">
                  <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: pg.color }} />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-100">{pg.name}</span>
                      {pg.is_recommended && <Sparkles className="h-3 w-3 text-amber-400" />}
                    </div>
                    <p className="text-[11px] text-slate-400 tabular-nums">{pg.panel_ids.length} پنل متصل</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenCreateUser}
                  className="rounded-xl bg-indigo-600/20 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-300 hover:bg-indigo-600 hover:text-white transition"
                >
                  + کاربر
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Topup Requests */}
      {topups.length > 0 && (
        <section className="rounded-[24px] border border-slate-800 bg-slate-900/70 p-5 space-y-2.5">
          <h3 className="text-sm font-bold text-white">آخرین درخواست‌های شارژ</h3>
          {topups.slice(0, 4).map((tp) => (
            <div key={tp.id} className="flex items-center justify-between rounded-xl bg-slate-950 px-3.5 py-2.5 text-xs">
              <div>
                <span className="font-bold text-slate-200 tabular-nums">{tp.amount.toLocaleString()} تومان</span>
                <p dir="ltr" className="text-[10.5px] font-mono text-slate-400 text-left">Ref: {tp.reference_code}</p>
              </div>
              {tp.status === 'approved' ? (
                <span className="flex items-center gap-1 text-emerald-400 font-medium"><CheckCircle2 className="h-3.5 w-3.5" /> تایید شد</span>
              ) : tp.status === 'pending' ? (
                <span className="flex items-center gap-1 text-amber-400 font-medium"><Clock className="h-3.5 w-3.5" /> در انتظار</span>
              ) : (
                <span className="flex items-center gap-1 text-rose-400 font-medium"><XCircle className="h-3.5 w-3.5" /> رد شد</span>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Topup Request Modal / Sheet (Full Card-to-Card Form) */}
      {showTopupModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4 backdrop-blur-xs">
          <form
            onSubmit={handleTopupSubmit}
            className="w-full max-w-md space-y-3.5 rounded-t-[28px] sm:rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">افزایش موجودی کیف پول</h3>
              <button type="button" onClick={() => setShowTopupModal(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="text-[11px] font-medium text-slate-400">روش پرداخت</label>
              <select
                value={tMethod}
                onChange={(e) => setTMethod(e.target.value as 'card_to_card' | 'usdt_trc20' | 'gateway')}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-medium"
              >
                <option value="card_to_card">کارت به کارت (تایید سریع)</option>
                <option value="usdt_trc20">تتر (USDT - TRC20)</option>
                <option value="gateway">درگاه پرداخت آنلاین</option>
              </select>
            </div>

            {tMethod === 'card_to_card' && (
              <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/10 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-indigo-300">شماره کارت مقصد</span>
                  <span className="text-slate-400">قابل تنظیم در پنل مدیریت</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-slate-700 bg-slate-950 px-3 py-2">
                  <span dir="ltr" className="text-xs font-extrabold tracking-wider text-white tabular-nums">6037-9975-9012-4810</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText('6037997590124810');
                      onNotify('ok', 'شماره کارت کپی شد');
                    }}
                    className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-indigo-500"
                  >
                    کپی
                  </button>
                </div>
              </div>
            )}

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

            <div>
              <label className="text-[11px] font-medium text-slate-400">
                {tMethod === 'card_to_card' ? 'کد پیگیری / ۴ رقم آخر کارت' : 'شماره پیگیری / هش تراکنش (TxHash)'}
              </label>
              <input
                required
                dir="ltr"
                placeholder={tMethod === 'card_to_card' ? 'Ref / Last 4 digits' : 'Ref / TxHash'}
                value={tRef}
                onChange={(e) => setTRef(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-left"
              />
            </div>
            <button className="mp-btn-primary w-full rounded-2xl py-3 text-xs font-bold text-white">
              ثبت درخواست شارژ
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
