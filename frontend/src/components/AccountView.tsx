import { useState } from 'react';
import { WalletAccount, PanelGroup } from '../api/client';
import UsernameRuleCard from './UsernameRuleCard';

interface Props {
  me: WalletAccount;
  panelGroups: PanelGroup[];
  onNotify?: (type: 'ok' | 'err', msg: string) => void;
}

const toFaDigits = (val: string | number) =>
  String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

export default function AccountView({ me, panelGroups, onNotify }: Props) {
  const initial = (me.name || 'M').slice(0, 1).toUpperCase();
  const storageKey = `mixpanels_profile_${me.id}`;
  const savedProfile = (() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || '{}');
    } catch {
      return {};
    }
  })();

  const [displayName, setDisplayName] = useState<string>(savedProfile.name || me.name || '');
  const [mobile, setMobile] = useState<string>(savedProfile.mobile || '');
  const [email, setEmail] = useState<string>(savedProfile.email || me.email || '');
  const [newPassword, setNewPassword] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMobile = mobile.trim();
    if (!/^09\d{9}$/.test(cleanMobile)) {
      const msg = 'وارد کردن شماره موبایل معتبر اجباری است (مثلاً 09123456789)';
      setStatusMsg({ type: 'err', text: msg });
      onNotify?.('err', msg);
      return;
    }
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ name: displayName.trim() || me.name, mobile: cleanMobile, email: email.trim() || me.email }),
      );
    } catch {
      // ignore storage quota errors
    }
    setNewPassword('');
    const okMsg = 'اطلاعات حساب کاربری ذخیره شد';
    setStatusMsg({ type: 'ok', text: okMsg });
    onNotify?.('ok', okMsg);
  };

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div className="rounded-[26px] border border-slate-800 bg-slate-900/70 p-6 space-y-5">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="flex h-16 w-16 items-center justify-center rounded-full border border-indigo-500/30 bg-indigo-500/15 text-xl font-extrabold text-indigo-300">
            {initial}
          </div>
          <div>
            <h2 className="text-base font-extrabold text-white">{displayName || me.name}</h2>
            <p dir="ltr" className="text-xs text-slate-400">{email || me.email}</p>
            {mobile && (
              <p dir="ltr" className="text-[11px] font-semibold text-indigo-400 mt-0.5 tabular-nums">{mobile}</p>
            )}
          </div>
        </div>

        <div className="space-y-2.5 text-xs pt-2">
          <div className="flex justify-between border-b border-slate-800 py-2">
            <span className="text-slate-400">موجودی کیف پول</span>
            <span className="font-bold text-emerald-400 tabular-nums">
              {toFaDigits(Math.round(me.wallet_balance).toLocaleString('en-US')).replace(/,/g, '/')} تومان
            </span>
          </div>
          <div className="flex justify-between border-b border-slate-800 py-2">
            <span className="text-slate-400">سقف اعتبار منفی</span>
            <span className="font-bold text-slate-200 tabular-nums">
              {toFaDigits(me.negative_grace_limit.toLocaleString('en-US')).replace(/,/g, '/')} تومان
            </span>
          </div>
          <div className="flex justify-between border-b border-slate-800 py-2">
            <span className="text-slate-400">نرخ کارمزد پایه</span>
            <span className="font-bold text-indigo-300 tabular-nums">{toFaDigits((me.commission_rate * 100).toFixed(1))}٪</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-slate-400">گروه‌های تامین‌کننده فعال</span>
            <span className="font-bold text-slate-200 tabular-nums">{toFaDigits(panelGroups.length)} گروه</span>
          </div>
        </div>
      </div>

      {/* Edit Account Form (Mandatory Mobile) */}
      <form onSubmit={handleSave} className="rounded-[26px] border border-slate-800 bg-slate-900/70 p-6 space-y-3.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white">ویرایش اطلاعات حساب کاربری</h3>
          <span className="rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-0.5 text-[10px] font-bold text-rose-300">
            موبایل اجباری
          </span>
        </div>

        {statusMsg && (
          <div
            className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
              statusMsg.type === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">نام نمایشی</label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">
            شماره موبایل <span className="text-rose-400">*</span>
          </label>
          <input
            type="tel"
            dir="ltr"
            required
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            placeholder="09123456789"
            className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2.5 text-xs text-left text-white tabular-nums focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">ایمیل</label>
          <input
            type="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2.5 text-xs text-left text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1">رمز عبور جدید (اختیاری)</label>
          <input
            type="password"
            dir="ltr"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2.5 text-xs text-left text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          className="mp-btn-primary w-full rounded-xl py-2.5 text-xs font-bold text-white"
        >
          ذخیره اطلاعات حساب
        </button>
      </form>

      {me.role === 'reseller' && (
        <UsernameRuleCard
          scope="personal"
          title="قالب نام کاربری اختصاصی من"
          subtitle="نام دقیقاً با همین پیشوند/پسوند هم در پنل ما و هم در تمام پنل‌های تامین‌کننده ساخته می‌شود."
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
