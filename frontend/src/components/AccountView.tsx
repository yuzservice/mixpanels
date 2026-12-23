import { useEffect, useState } from 'react';
import { Package, Trash2 } from 'lucide-react';
import { api, WalletAccount, PanelGroup } from '../api/client';
import UsernameRuleCard from './UsernameRuleCard';
import { SectionHeaderWithTutorial } from './SectionTutorialModal';
import { loadPresetPackages, PresetPackage, savePresetPackages } from '../lib/presets';

interface Props {
  me: WalletAccount;
  panelGroups: PanelGroup[];
  onNotify?: (type: 'ok' | 'err', msg: string) => void;
  onOpenConfigs?: () => void;
  onOpenQuickStart?: () => void;
}

const toFaDigits = (val: string | number) =>
  String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

export default function AccountView({ me, panelGroups, onNotify, onOpenConfigs, onOpenQuickStart }: Props) {
  const [activeTab, setActiveTab] = useState<'brand' | 'account' | 'packages'>('brand');

  // Account profile state
  const initial = (me.name || 'M').slice(0, 1).toUpperCase();
  const storageKey = `mixpanels_profile_${me.id}`;
  const brandStorageKey = `mixpanels_brand_${me.id}`;
  const savedProfile = (() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || '{}');
    } catch {
      return {};
    }
  })();
  const savedBrand = (() => {
    try {
      return JSON.parse(localStorage.getItem(brandStorageKey) || '{}');
    } catch {
      return {};
    }
  })();

  const [displayName, setDisplayName] = useState<string>(savedProfile.name || me.name || '');
  const [mobile, setMobile] = useState<string>(savedProfile.mobile || '');
  const [email, setEmail] = useState<string>(savedProfile.email || me.email || '');
  const [newPassword, setNewPassword] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Brand & Panel Settings state
  const [brandName, setBrandName] = useState<string>(savedBrand.brandName || 'MixShop');
  const [subTitle, setSubTitle] = useState<string>(() => localStorage.getItem('mixpanels_sub_title') || '');
  const [defaultGb, setDefaultGb] = useState<string>(String(savedBrand.defaultGb || 50));
  const [defaultDays, setDefaultDays] = useState<string>(String(savedBrand.defaultDays || 30));

  // Preset Packages state
  const [packages, setPackages] = useState<PresetPackage[]>(() => loadPresetPackages());
  const [pkgTitle, setPkgTitle] = useState('');
  const [pkgGb, setPkgGb] = useState('50');
  const [pkgDays, setPkgDays] = useState('30');
  const [pkgForCreate, setPkgForCreate] = useState(true);
  const [pkgForRenew, setPkgForRenew] = useState(true);

  useEffect(() => {
    api.getResellerSettings()
      .then((rs) => {
        if (!rs) return;
        if (rs.brand_name) setBrandName(rs.brand_name);
        if (typeof rs.sub_title === 'string') setSubTitle(rs.sub_title);
        if (rs.default_gb > 0) setDefaultGb(String(rs.default_gb));
        if (rs.default_days > 0) setDefaultDays(String(rs.default_days));
        if (rs.mobile) setMobile(rs.mobile);
        if (rs.display_name) setDisplayName(rs.display_name);
        if (Array.isArray(rs.preset_packages) && rs.preset_packages.length > 0) {
          setPackages(rs.preset_packages);
          savePresetPackages(rs.preset_packages);
        }
      })
      .catch(() => {});
  }, []);

  const persistAllToServer = async (overrides?: Partial<{
    brand_name: string;
    sub_title: string;
    default_gb: number;
    default_days: number;
    preset_packages: PresetPackage[];
    mobile: string;
    display_name: string;
  }>) => {
    await api.saveResellerSettings({
      brand_name: overrides?.brand_name ?? brandName.trim(),
      sub_title: overrides?.sub_title ?? subTitle.trim(),
      default_gb: overrides?.default_gb ?? (Number(defaultGb) || 50),
      default_days: overrides?.default_days ?? (Number(defaultDays) || 30),
      preset_packages: overrides?.preset_packages ?? packages,
      mobile: overrides?.mobile ?? mobile.trim(),
      display_name: overrides?.display_name ?? (displayName.trim() || me.name),
    });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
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
      await persistAllToServer({ mobile: cleanMobile, display_name: displayName.trim() || me.name });
    } catch {
      // ignore storage/network fallback errors
    }
    setNewPassword('');
    const okMsg = 'اطلاعات حساب کاربری ذخیره شد';
    setStatusMsg({ type: 'ok', text: okMsg });
    onNotify?.('ok', okMsg);
  };

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandName.trim()) {
      onNotify?.('err', 'نام نمایشی فروشگاه را وارد کنید');
      return;
    }
    try {
      localStorage.setItem(
        brandStorageKey,
        JSON.stringify({
          brandName: brandName.trim(),
          defaultGb: Number(defaultGb) || 50,
          defaultDays: Number(defaultDays) || 30,
        }),
      );
      await persistAllToServer();
    } catch {
      // ignore
    }
    onNotify?.('ok', 'تنظیمات برند و پنل ذخیره شد');
  };

  const handleAddPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = pkgTitle.trim();
    const gb = Math.max(0, Number(pkgGb) || 0);
    const days = Math.max(0, Number(pkgDays) || 0);
    if (!cleanTitle) {
      onNotify?.('err', 'لطفاً عنوان بسته را وارد کنید');
      return;
    }
    if (gb === 0 && days === 0) {
      onNotify?.('err', 'حداقل حجم یا مدت باید بیشتر از صفر باشد');
      return;
    }
    const next = [
      { id: `pkg-${Date.now()}`, title: cleanTitle, gb, days, forCreate: pkgForCreate, forRenew: pkgForRenew },
      ...packages,
    ];
    setPackages(next);
    savePresetPackages(next);
    setPkgTitle('');
    await persistAllToServer({ preset_packages: next }).catch(() => {});
    onNotify?.('ok', `بسته «${cleanTitle}» اضافه شد`);
  };

  const handleDeletePackage = async (id: string) => {
    const next = packages.filter((p) => p.id !== id);
    setPackages(next);
    savePresetPackages(next);
    await persistAllToServer({ preset_packages: next }).catch(() => {});
    onNotify?.('ok', 'بسته حذف شد');
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <SectionHeaderWithTutorial
        title="تنظیمات پنل"
        intro="تنظیمات برند و پیشوند پنل، اطلاعات حساب کاربری و بسته‌های آماده."
        sectionKey="settings"
      />

      {/* 3 Settings Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/70 dark:bg-slate-900 p-1 text-[11px]">
        <button
          type="button"
          onClick={() => setActiveTab('brand')}
          className={`rounded-xl py-2 transition ${
            activeTab === 'brand'
              ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white font-bold shadow-xs'
              : 'text-slate-600 dark:text-slate-400 font-semibold hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          تنظیمات برند
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('account')}
          className={`rounded-xl py-2 transition ${
            activeTab === 'account'
              ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white font-bold shadow-xs'
              : 'text-slate-600 dark:text-slate-400 font-semibold hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          اطلاعات حساب
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('packages')}
          className={`rounded-xl py-2 transition ${
            activeTab === 'packages'
              ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white font-bold shadow-xs'
              : 'text-slate-600 dark:text-slate-400 font-semibold hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          تنظیمات بسته‌ها
        </button>
      </div>

      {/* TAB 1: BRAND & PANEL SETTINGS */}
      {activeTab === 'brand' && (
        <div className="space-y-3.5">
          <form onSubmit={handleSaveBrand} className="soft-card rounded-[24px] p-4 space-y-3">
            <div>
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">تنظیمات برند و پنل‌ها</h3>
              <p className="text-[10.5px] text-slate-400 mt-0.5">تنظیمات عمومی نمایش اشتراک و ساخت کاربر</p>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                نام نمایشی فروشگاه در عنوان ساب
              </label>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="مثلاً: فروشگاه وی‌پی‌ان من"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  حجم پیش‌فرض ساخت سریع (گیگ)
                </label>
                <input
                  type="number"
                  dir="ltr"
                  value={defaultGb}
                  onChange={(e) => setDefaultGb(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs text-left font-bold tabular-nums text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  مدت پیش‌فرض ساخت سریع (روز)
                </label>
                <input
                  type="number"
                  dir="ltr"
                  value={defaultDays}
                  onChange={(e) => setDefaultDays(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs text-left font-bold tabular-nums text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <button type="submit" className="mp-btn-primary w-full rounded-xl py-2.5 text-xs font-bold text-white">
              ذخیره تنظیمات برند و پنل
            </button>
          </form>

          {me.role === 'reseller' && (
            <UsernameRuleCard
              scope="personal"
              title="پیشوند و قالب نام کاربری پنل‌ها"
              subtitle="نام دقیقاً با همین پیشوند/پسوند هم در پنل ما و هم در تمام پنل‌های تامین‌کننده ساخته می‌شود."
              onNotify={onNotify}
            />
          )}
        </div>
      )}

      {/* TAB 2: ACCOUNT INFO */}
      {activeTab === 'account' && (
        <div className="space-y-4">
          <div className="soft-card rounded-[26px] p-5 space-y-4">
            <div className="flex flex-col items-center text-center space-y-2">
              <div className="flex h-16 w-16 items-center justify-center rounded-full border border-indigo-500/30 bg-indigo-500/15 text-xl font-extrabold text-indigo-500 dark:text-indigo-300">
                {initial}
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">{displayName || me.name}</h2>
                <p dir="ltr" className="text-xs text-slate-400">{email || me.email}</p>
                {mobile && (
                  <p dir="ltr" className="text-[11px] font-semibold text-indigo-500 dark:text-indigo-400 mt-0.5 tabular-nums">{mobile}</p>
                )}
              </div>
            </div>

            <div className="space-y-2.5 text-xs pt-2">
              <div className="flex justify-between border-b border-slate-100 dark:border-slate-800 py-2">
                <span className="text-slate-400">موجودی کیف پول</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {toFaDigits(Math.round(me.wallet_balance).toLocaleString('en-US')).replace(/,/g, '/')} تومان
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-100 dark:border-slate-800 py-2">
                <span className="text-slate-400">سقف اعتبار منفی</span>
                <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                  {toFaDigits(me.negative_grace_limit.toLocaleString('en-US')).replace(/,/g, '/')} تومان
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-100 dark:border-slate-800 py-2">
                <span className="text-slate-400">نرخ کارمزد پایه</span>
                <span className="font-bold text-indigo-600 dark:text-indigo-300 tabular-nums">{toFaDigits((me.commission_rate * 100).toFixed(1))}٪</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-400">گروه‌های تامین‌کننده فعال</span>
                <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">{toFaDigits(panelGroups.length)} گروه</span>
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="soft-card rounded-[26px] p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">ویرایش اطلاعات حساب کاربری</h3>
              <span className="rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-0.5 text-[10px] font-bold text-rose-500 dark:text-rose-300">
                موبایل اجباری
              </span>
            </div>

            {statusMsg && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                  statusMsg.type === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500 dark:text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-500 dark:text-rose-300'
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
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/70 px-3 py-2.5 text-xs text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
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
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/70 px-3 py-2.5 text-xs text-left text-slate-800 dark:text-white tabular-nums focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">ایمیل</label>
              <input
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/70 px-3 py-2.5 text-xs text-left text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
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
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/70 px-3 py-2.5 text-xs text-left text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <button type="submit" className="mp-btn-primary w-full rounded-xl py-2.5 text-xs font-bold text-white">
              ذخیره اطلاعات حساب
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: PACKAGES SETTINGS */}
      {activeTab === 'packages' && (
        <div className="space-y-3.5 mp-stagger">
          <form onSubmit={handleAddPackage} className="soft-card rounded-[24px] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                <Package className="h-4 w-4 mp-float" />
              </div>
              <div>
                <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">ایجاد بسته آماده خرید و تمدید</h3>
                <p className="text-[10px] text-slate-400">برای انتخاب سریع هنگام ساخت یا تمدید کاربر</p>
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان بسته</label>
                <input
                  type="text"
                  value={pkgTitle}
                  onChange={(e) => setPkgTitle(e.target.value)}
                  placeholder="مثلاً: بسته ویژه ماهانه"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">حجم (گیگ)</label>
                  <input
                    type="number"
                    dir="ltr"
                    value={pkgGb}
                    onChange={(e) => setPkgGb(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs text-left font-bold tabular-nums text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">مدت (روز)</label>
                  <input
                    type="number"
                    dir="ltr"
                    value={pkgDays}
                    onChange={(e) => setPkgDays(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs text-left font-bold tabular-nums text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 cursor-pointer">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">در ساخت کاربر</span>
                  <input
                    type="checkbox"
                    checked={pkgForCreate}
                    onChange={(e) => setPkgForCreate(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                </label>
                <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 cursor-pointer">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">در تمدید کاربر</span>
                  <input
                    type="checkbox"
                    checked={pkgForRenew}
                    onChange={(e) => setPkgForRenew(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                </label>
              </div>
              <button type="submit" className="mp-btn-primary w-full rounded-xl py-2.5 text-xs font-bold text-white">
                + افزودن بسته آماده
              </button>
            </div>
          </form>

          <div className="soft-card rounded-[24px] p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">بسته‌های تعریف‌شده شما</h3>
              <span className="rounded-lg bg-indigo-50 dark:bg-indigo-500/20 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                {toFaDigits(packages.length)} بسته
              </span>
            </div>
            {packages.length === 0 ? (
              <div className="text-center text-xs text-slate-400 py-4">هنوز بسته‌ای تعریف نشده است</div>
            ) : (
              <div className="space-y-2">
                {packages.map((pkg) => (
                  <div
                    key={pkg.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">{pkg.title}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] tabular-nums">
                        <span className="rounded-md bg-indigo-50 dark:bg-indigo-500/20 px-1.5 py-0.5 font-bold text-indigo-700 dark:text-indigo-300">
                          {toFaDigits(pkg.gb)} گیگ
                        </span>
                        <span className="rounded-md bg-sky-50 dark:bg-sky-500/20 px-1.5 py-0.5 font-bold text-sky-700 dark:text-sky-300">
                          {toFaDigits(pkg.days)} روز
                        </span>
                        {pkg.forCreate && (
                          <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/20 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                            خرید
                          </span>
                        )}
                        {pkg.forRenew && (
                          <span className="rounded-md bg-amber-50 dark:bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                            تمدید
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeletePackage(pkg.id)}
                      className="rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 p-2 text-rose-600 dark:text-rose-300 shrink-0 transition"
                      title="حذف بسته"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
