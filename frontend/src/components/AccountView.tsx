import { ChevronLeft, KeyRound, LogOut, Headphones, Sliders, Wallet } from 'lucide-react';
import { PanelGroup, WalletAccount } from '../api/client';

interface Props {
  me: WalletAccount;
  panelGroups: PanelGroup[];
  onOpenConfigs: () => void;
  onOpenWallet: () => void;
  onOpenAPIKeys: () => void;
  onOpenSupport: () => void;
  onLogout: () => void;
}

export default function AccountView({
  me,
  panelGroups,
  onOpenConfigs,
  onOpenWallet,
  onOpenAPIKeys,
  onOpenSupport,
  onLogout,
}: Props) {
  const initial = (me.name || 'M').slice(0, 1).toUpperCase();

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div className="rounded-[26px] border border-slate-800 bg-slate-900/70 p-6 space-y-5">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex h-16 w-16 items-center justify-center rounded-full border border-indigo-500/30 bg-indigo-500/15 text-xl font-extrabold text-indigo-300">
            {initial}
          </div>
          <div>
            <h2 className="text-base font-extrabold text-white">{me.name}</h2>
            <p dir="ltr" className="text-xs text-slate-400">{me.email}</p>
          </div>
        </div>

        <div className="space-y-2.5 text-xs pt-2">
          <div className="flex justify-between border-b border-slate-800 py-2">
            <span className="text-slate-400">موجودی کیف پول</span>
            <span className="font-bold text-emerald-400 tabular-nums">{Math.round(me.wallet_balance).toLocaleString()} تومان</span>
          </div>
          <div className="flex justify-between border-b border-slate-800 py-2">
            <span className="text-slate-400">سقف اعتبار منفی</span>
            <span className="font-bold text-slate-200 tabular-nums">{me.negative_grace_limit.toLocaleString()} تومان</span>
          </div>
          <div className="flex justify-between border-b border-slate-800 py-2">
            <span className="text-slate-400">نرخ کارمزد پایه</span>
            <span className="font-bold text-indigo-300 tabular-nums">{(me.commission_rate * 100).toFixed(1)}٪</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-slate-400">گروه‌های تامین‌کننده فعال</span>
            <span className="font-bold text-slate-200 tabular-nums">{panelGroups.length} گروه</span>
          </div>
        </div>
      </div>

      <div className="rounded-[26px] border border-slate-800 bg-slate-900/70 p-4 space-y-1">
        <h3 className="px-2 pb-2 text-xs font-bold text-slate-300">دسترسی‌ها</h3>
        <button onClick={onOpenConfigs} className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-xs font-semibold hover:bg-slate-800/60">
          <span className="flex items-center gap-2.5"><Sliders className="h-4 w-4 text-indigo-400" /> کانفینگ‌های من</span>
          <ChevronLeft className="h-4 w-4 text-slate-500" />
        </button>
        <button onClick={onOpenWallet} className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-xs font-semibold hover:bg-slate-800/60">
          <span className="flex items-center gap-2.5"><Wallet className="h-4 w-4 text-sky-400" /> کیف پول و تراکنش‌ها</span>
          <ChevronLeft className="h-4 w-4 text-slate-500" />
        </button>
        <button onClick={onOpenAPIKeys} className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-xs font-semibold hover:bg-slate-800/60">
          <span className="flex items-center gap-2.5"><KeyRound className="h-4 w-4 text-indigo-400" /> کلید API ربات‌ها</span>
          <ChevronLeft className="h-4 w-4 text-slate-500" />
        </button>
        <button onClick={onOpenSupport} className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-xs font-semibold hover:bg-slate-800/60">
          <span className="flex items-center gap-2.5"><Headphones className="h-4 w-4 text-sky-400" /> پشتیبانی</span>
          <ChevronLeft className="h-4 w-4 text-slate-500" />
        </button>
        <button onClick={onLogout} className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-xs font-semibold text-rose-400 hover:bg-rose-500/10">
          <span className="flex items-center gap-2.5"><LogOut className="h-4 w-4" /> خروج از حساب</span>
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
