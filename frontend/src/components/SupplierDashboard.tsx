import { useEffect, useState } from 'react';
import {
  Wallet,
  TrendingUp,
  Server,
  ShieldAlert,
  ArrowUpRight,
  Users,
  CheckCircle2,
  Clock,
  XCircle,
  BarChart3,
} from 'lucide-react';
import { api, Panel, PayoutRequest, SupplierStats, WalletAccount } from '../api/client';

interface Props {
  me: WalletAccount;
  panels: Panel[];
  onNotify: (type: 'ok' | 'err', msg: string) => void;
  onRefresh: () => void;
  onOpenPanelsTab: () => void;
}

export default function SupplierDashboard({ me, panels, onNotify, onRefresh, onOpenPanelsTab }: Props) {
  const [stats, setStats] = useState<SupplierStats | null>(null);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'usdt_trc20' | 'sheba' | 'card'>('usdt_trc20');
  const [dest, setDest] = useState('');
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});

  const loadSupplierData = async () => {
    try {
      const [s, p] = await Promise.all([api.supplierStats(), api.listSupplierPayouts()]);
      setStats(s);
      setPayouts(p);
    } catch {
      // handled silently
    }
  };

  useEffect(() => {
    loadSupplierData();
  }, [panels.length]);

  const handlePayoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createSupplierPayout({
        amount: Number(amount),
        method,
        destination: dest,
      });
      setAmount('');
      setDest('');
      onNotify('ok', 'درخواست تسویه ثبت شد و مبلغ از موجودی قابل برداشت کسر گردید.');
      loadSupplierData();
      onRefresh();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ثبت درخواست تسویه');
    }
  };

  const avgQuality =
    panels.length > 0
      ? panels.reduce((acc, p) => acc + p.quality_score, 0) / panels.length
      : 100;
  const penalizedPanels = panels.filter((p) => p.penalty_rate > 0);
  const maxDailyGB = Math.max(...(stats?.daily_stats.map((d) => d.gb) || [1]), 0.1);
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
            <span>درآمد قابل برداشت</span>
            <Wallet className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-emerald-400 tabular-nums">
            {me.wallet_balance.toLocaleString()} <span className="text-xs font-normal text-slate-400">تومان</span>
          </p>
          <p className="mt-2 text-[11px] font-light text-slate-400">تسویه از طریق تتر TRC20، شبا یا کارت</p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>پلکان کمیسیون فعلی</span>
            <TrendingUp className="h-4 w-4 text-indigo-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white tabular-nums">
            {stats ? (stats.current_tier_rate * 100).toFixed(1) : (me.commission_rate * 100).toFixed(1)}٪
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-indigo-500" style={{ width: `${tierProgress}%` }} />
          </div>
          <p className="mt-1.5 text-[11px] font-light text-slate-400 tabular-nums">
            {stats?.next_tier_gb
              ? `تا پله ${((stats.next_tier_rate || 0) * 100).toFixed(1)}٪: ${Math.max(0, stats.next_tier_gb - stats.consumed_gb).toLocaleString()} GB مانده`
              : 'بالاترین پله تخفیف کمیسیون فعال است'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>کاربران متصل به پنل‌ها</span>
            <Users className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white tabular-nums">
            {stats?.total_active_users ?? 0} <span className="text-xs font-normal text-slate-400">کاربر فعال</span>
          </p>
          <p className="mt-2 text-[11px] font-light text-slate-400 tabular-nums">
            روی {panels.filter((p) => p.is_active).length} پنل فعال از {panels.length} پنل
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>میانگین امتیاز کیفیت</span>
            <ShieldAlert className={`h-4 w-4 ${penalizedPanels.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`} />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-white tabular-nums">
            {avgQuality.toFixed(0)} <span className="text-xs font-normal text-slate-400">/ ۱۰۰</span>
          </p>
          <p className={`mt-2 text-[11px] font-medium ${penalizedPanels.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
            {penalizedPanels.length > 0
              ? `${penalizedPanels.length} پنل دارای جریمه افت کیفیت`
              : 'تمام پنل‌ها بدون جریمه و سالم'}
          </p>
        </div>
      </div>

      {/* 7-Day Chart + Per-Panel Stats */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <BarChart3 className="h-4 w-4 text-indigo-400" /> روند فروش ترافیک ۷ روز اخیر (GB)
            </h3>
            <span className="text-xs font-light text-slate-400 tabular-nums">
              کل فروش: {stats ? stats.consumed_gb.toLocaleString() : 0} GB
            </span>
          </div>
          <div className="flex h-44 items-end gap-3 pt-4">
            {(stats?.daily_stats || []).map((d) => {
              const heightPct = Math.max(6, Math.round((d.gb / maxDailyGB) * 100));
              return (
                <div key={d.date} className="flex flex-1 flex-col items-center gap-2">
                  <span className="text-[10px] font-medium text-slate-300 tabular-nums">
                    {d.gb > 0 ? d.gb.toFixed(2) : '0'}
                  </span>
                  <div className="flex h-28 w-full items-end rounded-lg bg-slate-950/70 p-1">
                    <div
                      className="w-full rounded-md bg-gradient-to-t from-indigo-600 to-sky-400 transition-all"
                      style={{ height: `${heightPct}%` }}
                      title={`${d.date}: ${d.gb.toFixed(3)} GB (~${Math.round(d.revenue).toLocaleString()} تومان)`}
                    />
                  </div>
                  <span dir="ltr" className="text-[10px] font-light text-slate-500 tabular-nums">
                    {d.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <Server className="h-4 w-4 text-sky-400" /> عملکرد پنل‌ها
            </h3>
            <button
              onClick={onOpenPanelsTab}
              className="flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              مدیریت پنل‌ها <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-2.5">
            {(stats?.panel_stats || []).length === 0 ? (
              <p className="rounded-lg bg-slate-950 p-3 text-xs font-light text-slate-400">
                هنوز پنلی اضافه نکرده‌اید.
              </p>
            ) : (
              stats?.panel_stats.map((ps) => {
                const panelObj = panels.find((x) => x.id === ps.panel_id);
                const draftVal = priceDrafts[ps.panel_id] ?? String(panelObj?.price_per_gb ?? 0);
                return (
                  <div key={ps.panel_id} className="rounded-xl bg-slate-950 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">{ps.panel_name}</span>
                      <span dir="ltr" className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-indigo-300">
                        {ps.panel_type}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-light text-slate-400 tabular-nums">
                      <span>{ps.active_users} کاربر فعال</span>
                      <span>{ps.total_gb.toFixed(2)} GB فروش</span>
                    </div>
                    <div className="mt-2 flex items-center gap-1.5 border-t border-slate-800/80 pt-2">
                      <input
                        dir="ltr"
                        type="number"
                        value={draftVal}
                        onChange={(e) => setPriceDrafts((prev) => ({ ...prev, [ps.panel_id]: e.target.value }))}
                        className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-left tabular-nums"
                      />
                      <span className="text-[10px] text-slate-500">تومان/GB</span>
                      <button
                        type="button"
                        onClick={() =>
                          api.updatePanelPrice(ps.panel_id, Number(draftVal) || 0).then(() => {
                            onNotify('ok', `قیمت پنل ${ps.panel_name} به‌روزرسانی شد.`);
                            onRefresh();
                          })
                        }
                        className="mr-auto rounded bg-indigo-600/20 px-2 py-1 text-[11px] font-medium text-indigo-300 hover:bg-indigo-600/30"
                      >
                        ثبت قیمت
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Payout Request + History */}
      <div className="grid gap-6 lg:grid-cols-3">
        <form onSubmit={handlePayoutSubmit} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <h3 className="text-base font-bold">درخواست تسویه درآمد</h3>
          <div>
            <label className="text-[11px] font-medium text-slate-400">مبلغ برداشت (تومان)</label>
            <input
              required
              dir="ltr"
              type="number"
              min="1000"
              max={Math.floor(me.wallet_balance)}
              placeholder="مثلاً 500000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-left tabular-nums"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-400">روش تسویه</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as 'usdt_trc20' | 'sheba' | 'card')}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-medium"
            >
              <option value="usdt_trc20">تتر (USDT - TRC20)</option>
              <option value="sheba">شماره شبا بانکی (IR...)</option>
              <option value="card">شماره کارت بانکی</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-400">آدرس کیف پول / شماره شبا / کارت</label>
            <input
              required
              dir="ltr"
              placeholder={method === 'usdt_trc20' ? 'T...' : method === 'sheba' ? 'IR...' : '6037...'}
              value={dest}
              onChange={(e) => setDest(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-left"
            />
          </div>
          <button
            disabled={me.wallet_balance <= 0}
            className="w-full rounded-lg bg-emerald-600 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            ثبت درخواست تسویه
          </button>
        </form>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-2">
          <h3 className="mb-3 text-base font-bold">تاریخچه درخواست‌های تسویه</h3>
          <div className="space-y-2">
            {payouts.length === 0 ? (
              <p className="rounded-lg bg-slate-950 p-4 text-xs font-light text-slate-400">
                هنوز درخواست تسویه‌ای ثبت نکرده‌اید.
              </p>
            ) : (
              payouts.map((po) => (
                <div key={po.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950 px-3.5 py-2.5 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-200 tabular-nums">{po.amount.toLocaleString()} تومان</span>
                      <span dir="ltr" className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                        {po.method}
                      </span>
                    </div>
                    <p dir="ltr" className="mt-1 font-mono text-[11px] text-slate-400 text-left">{po.destination}</p>
                    {po.tx_hash && <p dir="ltr" className="mt-0.5 text-[11px] text-emerald-400 text-left">TX: {po.tx_hash}</p>}
                    {po.admin_note && <p className="mt-0.5 text-[11px] text-slate-400">یادداشت ادمین: {po.admin_note}</p>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {po.status === 'approved' && (
                      <span className="flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" /> پرداخت‌شده
                      </span>
                    )}
                    {po.status === 'pending' && (
                      <span className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 font-medium text-amber-300">
                        <Clock className="h-3.5 w-3.5" /> در انتظار تایید
                      </span>
                    )}
                    {po.status === 'rejected' && (
                      <span className="flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 font-medium text-rose-300">
                        <XCircle className="h-3.5 w-3.5" /> رد و بازگشت وجه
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
