import { useEffect, useState } from 'react';
import {
  Wallet,
  Users,
  TrendingUp,
  Activity,
  CheckCircle2,
  Clock,
  XCircle,
  Store,
  FolderKanban,
  Sparkles,
} from 'lucide-react';
import { api, PanelGroup, ResellerStats, TopupRequest, WalletAccount } from '../api/client';

interface Props {
  me: WalletAccount;
  panelGroups: PanelGroup[];
  panelsCount: number;
  onNotify: (type: 'ok' | 'err', msg: string) => void;
  onOpenMarketplace: () => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '۰ B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(2)} ${units[i]}`;
}

export default function ResellerDashboard({ me, panelGroups, panelsCount, onNotify, onOpenMarketplace }: Props) {
  const [stats, setStats] = useState<ResellerStats | null>(null);
  const [topups, setTopups] = useState<TopupRequest[]>([]);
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
      onNotify('ok', 'درخواست شارژ ثبت شد و پس از تایید سوپرادمین به کیف پول اضافه می‌شود.');
      loadReseller();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ثبت درخواست شارژ');
    }
  };

  const tierProgress =
    stats?.next_tier_gb && stats.next_tier_gb > 0
      ? Math.min(100, (stats.consumed_gb / stats.next_tier_gb) * 100)
      : 100;

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-slate-900 to-emerald-950/20 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>موجودی کیف پول</span>
            <Wallet className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-emerald-400 tabular-nums">
            {me.wallet_balance.toLocaleString()} <span className="text-xs font-normal text-slate-400">تومان</span>
          </p>
          <p className="mt-2 text-[11px] font-light text-slate-400 tabular-nums">
            سقف اعتبار منفی: -{me.negative_grace_limit.toLocaleString()} تومان
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>کاربران فعال شما</span>
            <Users className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white tabular-nums">
            {stats?.active_users ?? 0} <span className="text-xs font-normal text-slate-400">از {stats?.total_users ?? 0}</span>
          </p>
          <p className="mt-2 text-[11px] font-light text-slate-400">متصل به لینک‌های ساب تلفیقی</p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>مصرف کل کاربران</span>
            <Activity className="h-4 w-4 text-indigo-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white tabular-nums">
            {formatBytes(stats?.total_used_bytes ?? 0)}
          </p>
          <p className="mt-2 text-[11px] font-light text-slate-400 tabular-nums">
            کل تاریخچه: {formatBytes(stats?.total_lifetime_bytes ?? 0)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>پله کارمزد فعلی</span>
            <TrendingUp className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white tabular-nums">
            {stats ? (stats.current_tier_rate * 100).toFixed(1) : (me.commission_rate * 100).toFixed(1)}٪
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-amber-500" style={{ width: `${tierProgress}%` }} />
          </div>
          <p className="mt-1.5 text-[11px] font-light text-slate-400 tabular-nums">
            {stats?.next_tier_gb
              ? `تا پله ${((stats.next_tier_rate || 0) * 100).toFixed(1)}٪: ${Math.max(0, stats.next_tier_gb - stats.consumed_gb).toLocaleString()} GB مانده`
              : 'بهترین پله تخفیف فعال است'}
          </p>
        </div>
      </div>

      {/* Quick Marketplace Callout + Active Groups Summary */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-indigo-500/20 bg-slate-900/60 p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <FolderKanban className="h-4 w-4 text-indigo-400" />
            <span>گروه‌های تامین‌کننده آماده ساخت کاربر ({panelGroups.length})</span>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {panelGroups.length === 0 ? (
              <span className="text-xs font-light text-slate-400">
                هنوز گروهی نساخته‌اید؛ از ویترین تامین‌کنندگان پنل‌های دلخواه را انتخاب و گروه‌بندی کنید.
              </span>
            ) : (
              panelGroups.map((pg) => (
                <span key={pg.id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: pg.color }} />
                  <span>{pg.name}</span>
                  {pg.is_recommended && <Sparkles className="h-3 w-3 text-amber-400" />}
                  <span className="text-slate-500 tabular-nums">({pg.panel_ids.length})</span>
                </span>
              ))
            )}
          </div>
        </div>
        <button
          onClick={onOpenMarketplace}
          className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-500"
        >
          <Store className="h-4 w-4" /> ورود به ویترین تامین‌کنندگان ({panelsCount})
        </button>
      </div>

      {/* Topup Request + History */}
      <div className="grid gap-6 lg:grid-cols-3">
        <form onSubmit={handleTopupSubmit} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="text-base font-bold">درخواست شارژ کیف پول</h3>
          <div>
            <label className="text-[11px] font-medium text-slate-400">مبلغ شارژ (تومان)</label>
            <input
              required
              dir="ltr"
              type="number"
              min="10000"
              value={tAmount}
              onChange={(e) => setTAmount(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-left tabular-nums"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-400">روش پرداخت</label>
            <select
              value={tMethod}
              onChange={(e) => setTMethod(e.target.value as 'card_to_card' | 'usdt_trc20' | 'gateway')}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-medium"
            >
              <option value="card_to_card">کارت به کارت</option>
              <option value="usdt_trc20">تتر (USDT - TRC20)</option>
              <option value="gateway">درگاه پرداخت</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-400">کد پیگیری / هش تراکنش (TxHash)</label>
            <input
              required
              dir="ltr"
              placeholder="شماره پیگیری یا TxHash"
              value={tRef}
              onChange={(e) => setTRef(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-left"
            />
          </div>
          <button className="w-full rounded-lg bg-emerald-600 py-2 text-sm font-semibold text-white hover:bg-emerald-500">
            ثبت درخواست شارژ
          </button>
        </form>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-2">
          <h3 className="mb-3 text-base font-bold">تاریخچه درخواست‌های شارژ</h3>
          <div className="space-y-2">
            {topups.length === 0 ? (
              <p className="rounded-lg bg-slate-950 p-4 text-xs font-light text-slate-400">
                هنوز درخواست شارژی ثبت نکرده‌اید.
              </p>
            ) : (
              topups.map((tp) => (
                <div key={tp.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950 px-3.5 py-2.5 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-200 tabular-nums">{tp.amount.toLocaleString()} تومان</span>
                      <span dir="ltr" className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                        {tp.method}
                      </span>
                    </div>
                    <p dir="ltr" className="mt-1 font-mono text-[11px] text-slate-400 text-left">Ref: {tp.reference_code}</p>
                    {tp.admin_note && <p className="mt-0.5 text-[11px] text-slate-400">پاسخ ادمین: {tp.admin_note}</p>}
                  </div>
                  <div>
                    {tp.status === 'approved' && (
                      <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" /> تایید و شارژ شد
                      </span>
                    )}
                    {tp.status === 'pending' && (
                      <span className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 font-medium text-amber-300">
                        <Clock className="h-3.5 w-3.5" /> در انتظار بررسی
                      </span>
                    )}
                    {tp.status === 'rejected' && (
                      <span className="flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 font-medium text-rose-300">
                        <XCircle className="h-3.5 w-3.5" /> رد شد
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
