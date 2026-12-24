import { useEffect, useState } from 'react';
import { Camera, Package, Sparkles, Tag, Trash2, User } from 'lucide-react';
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

export default function AccountView({ me, panelGroups, onNotify }: Props) {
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
  const [mobile, setMobile] = useState<string>(me.mobile || savedProfile.mobile || '');
  const [avatarUrl, setAvatarUrl] = useState<string>(me.avatar_url || '');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [currentPassword, setCurrentPassword] = useState<string>('');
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
    if (newPassword.trim() && !currentPassword) {
      const errMsg = 'برای تغییر رمز عبور، وارد کردن رمز عبور فعلی الزامی است';
      setStatusMsg({ type: 'err', text: errMsg });
      onNotify?.('err', errMsg);
      return;
    }
    try {
      await api.updateMe({
        name: displayName.trim() || me.name,
        mobile: cleanMobile,
        current_password: currentPassword || undefined,
        password: newPassword.trim() || undefined,
      });
      localStorage.setItem(
        storageKey,
        JSON.stringify({ name: displayName.trim() || me.name, mobile: cleanMobile }),
      );
      await persistAllToServer({ mobile: cleanMobile, display_name: displayName.trim() || me.name }).catch(() => {});
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات حساب';
      setStatusMsg({ type: 'err', text: errMsg });
      onNotify?.('err', errMsg);
      return;
    }
    setCurrentPassword('');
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
    <div className="mx-auto max-w-xl lg:max-w-none space-y-4">
      <SectionHeaderWithTutorial
        title="تنظیمات پنل"
        intro="تنظیمات برند و پیشوند پنل، اطلاعات حساب کاربری و بسته‌های آماده."
        sectionKey="settings"
      />

      {/* 3 Compact Summary KPI Cards */}
      <div className="grid grid-cols-3 gap-2.5 mp-stagger">
        <div className="rounded-2xl p-3 bg-gradient-to-br from-indigo-50/90 to-white dark:from-indigo-950/50 dark:to-slate-900 border border-indigo-100/90 dark:border-indigo-500/30 shadow-xs flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-indigo-100/80 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
              <Tag className="h-4 w-4 mp-float" />
            </div>
            <span className="text-[9px] font-bold text-indigo-400 tabular-nums">
              {toFaDigits(defaultGb)}G/{toFaDigits(defaultDays)}د
            </span>
          </div>
          <div>
            <div className="text-xs font-extrabold text-indigo-700 dark:text-indigo-300 leading-tight truncate">
              {brandName || 'MixShop'}
            </div>
            <div className="text-[10px] font-semibold text-indigo-600/80 dark:text-indigo-300/80 mt-1">برند و پیش‌فرض</div>
          </div>
        </div>

        <div className="rounded-2xl p-3 bg-gradient-to-br from-emerald-50/90 to-white dark:from-emerald-950/50 dark:to-slate-900 border border-emerald-100/90 dark:border-emerald-500/30 shadow-xs flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-emerald-100/80 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
              <User className="h-4 w-4 mp-float" />
            </div>
            <span className={`h-2 w-2 rounded-full ${mobile ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'}`} />
          </div>
          <div>
            <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 leading-tight truncate">
              {displayName || me.name}
            </div>
            <div className="text-[10px] font-semibold text-emerald-600/80 dark:text-emerald-300/80 mt-1 truncate">
              {mobile || 'موبایل ثبت‌نشده'}
            </div>
          </div>
        </div>

        <div className="rounded-2xl p-3 bg-gradient-to-br from-slate-50 to-white dark:from-slate-800/80 dark:to-slate-900 border border-slate-200/80 dark:border-slate-700/70 shadow-xs flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-indigo-500/20 text-white dark:text-indigo-300 flex items-center justify-center">
              <Package className="h-4 w-4 mp-float" />
            </div>
            <span className="text-[9px] font-bold text-slate-400 tabular-nums">
              {toFaDigits(panelGroups.length)} گروه
            </span>
          </div>
          <div>
            <div className="text-base font-extrabold text-slate-800 dark:text-slate-100 leading-none tabular-nums">
              {toFaDigits(packages.length)}
            </div>
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-1">بسته‌های آماده</div>
          </div>
        </div>
      </div>

      {/* 3 Settings Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/70 dark:bg-slate-900 p-1 text-[11px]">
        <button
          type="button"
          onClick={() => setActiveTab('brand')}
          className={`flex items-center justify-center gap-1 rounded-xl py-2 transition ${
            activeTab === 'brand'
              ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white font-bold shadow-xs'
              : 'text-slate-600 dark:text-slate-400 font-semibold hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Tag className="h-3.5 w-3.5" />
          <span>تنظیمات برند</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('account')}
          className={`flex items-center justify-center gap-1 rounded-xl py-2 transition ${
            activeTab === 'account'
              ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white font-bold shadow-xs'
              : 'text-slate-600 dark:text-slate-400 font-semibold hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <User className="h-3.5 w-3.5" />
          <span>اطلاعات حساب</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('packages')}
          className={`flex items-center justify-center gap-1 rounded-xl py-2 transition ${
            activeTab === 'packages'
              ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white font-bold shadow-xs'
              : 'text-slate-600 dark:text-slate-400 font-semibold hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Package className="h-3.5 w-3.5" />
          <span>تنظیمات بسته‌ها</span>
        </button>
      </div>

      {/* TAB 1: BRAND & PANEL SETTINGS */}
      {activeTab === 'brand' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-stretch mp-stagger">
          <form
            onSubmit={handleSaveBrand}
            className={`soft-card rounded-[24px] p-4 flex flex-col justify-between gap-3 ${
              me.role === 'reseller' ? 'lg:col-span-6' : 'lg:col-span-7'
            }`}
          >
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                  <Sparkles className="h-4 w-4 mp-float" />
                </div>
                <div>
                  <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">تنظیمات برند و پنل‌ها</h3>
                  <p className="text-[10px] text-slate-400">تنظیمات عمومی نمایش اشتراک و ساخت سریع کاربر</p>
                </div>
              </div>

              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  نام نمایشی فروشگاه در عنوان ساب
                </label>
                <input
                  type="text"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="مثلاً: فروشگاه وی‌پی‌ان من"
                  className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs font-semibold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    حجم پیش‌فرض ساخت سریع (گیگ)
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={defaultGb}
                    onChange={(e) => setDefaultGb(e.target.value)}
                    className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left font-bold tabular-nums text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    مدت پیش‌فرض ساخت سریع (روز)
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={defaultDays}
                    onChange={(e) => setDefaultDays(e.target.value)}
                    className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left font-bold tabular-nums text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <button type="submit" className="mp-btn-primary w-full lg:w-auto lg:self-end lg:px-5 h-9 rounded-xl text-[11.5px] font-bold text-white">
              ذخیره تنظیمات برند و پنل
            </button>
          </form>

          {me.role === 'reseller' && (
            <div className="lg:col-span-6 [&>*]:h-full">
              <UsernameRuleCard
                scope="personal"
                title="پیشوند و قالب نام کاربری پنل‌ها"
                subtitle="نام دقیقاً با همین پیشوند/پسوند هم در پنل ما و هم در تمام پنل‌های تامین‌کننده ساخته می‌شود."
                onNotify={onNotify}
              />
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ACCOUNT INFO */}
      {activeTab === 'account' && (
        <div className="grid lg:grid-cols-12 gap-5 items-start mp-stagger">
          <div className="lg:col-span-5 soft-card rounded-[24px] overflow-hidden">
            <div className="p-4 flex items-center gap-3 border-b border-slate-100 dark:border-slate-800">
              <label className="relative flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-2xl border border-indigo-500/30 bg-indigo-500/15 text-lg font-extrabold text-indigo-600 dark:text-indigo-300 overflow-hidden group">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={me.name} className="h-full w-full object-cover" />
                ) : (
                  initial
                )}
                <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                  <Camera className="h-4 w-4 text-white" />
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingAvatar}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setUploadingAvatar(true);
                    try {
                      const res = await api.uploadMyAvatar(f);
                      setAvatarUrl(res.avatar_url);
                      onNotify?.('ok', 'عکس پروفایل بروزرسانی شد');
                    } catch (err) {
                      onNotify?.('err', err instanceof Error ? err.message : 'خطا در آپلود عکس');
                    } finally {
                      setUploadingAvatar(false);
                    }
                  }}
                />
              </label>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">{displayName || me.name}</h2>
              </div>
              {mobile && (
                <span dir="ltr" className="rounded-xl bg-indigo-50 dark:bg-indigo-500/15 px-2.5 py-1 text-[10.5px] font-bold text-indigo-600 dark:text-indigo-300 tabular-nums shrink-0">
                  {mobile}
                </span>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-400">موجودی کیف پول</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {toFaDigits(Math.round(me.wallet_balance).toLocaleString('en-US')).replace(/,/g, '/')} تومان
                </span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-400">سقف اعتبار منفی</span>
                <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                  {toFaDigits(me.negative_grace_limit.toLocaleString('en-US')).replace(/,/g, '/')} تومان
                </span>
              </div>
              <div className="flex justify-between px-4 py-2.5">
                <span className="text-slate-400">گروه‌های تامین‌کننده فعال</span>
                <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">{toFaDigits(panelGroups.length)} گروه</span>
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="lg:col-span-7 soft-card rounded-[24px] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
                  <User className="h-4 w-4 mp-float" />
                </div>
                <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">ویرایش اطلاعات حساب کاربری</h3>
              </div>
              <span className="rounded-full bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[10px] font-bold text-rose-500 dark:text-rose-300">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10.5px] font-semibold text-slate-400 mb-1">نام نمایشی</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/70 px-2.5 text-[11px] text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10.5px] font-semibold text-slate-400 mb-1">
                  شماره موبایل <span className="text-rose-400">*</span>
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="09123456789"
                  className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/70 px-2.5 text-[11px] text-left text-slate-800 dark:text-white tabular-nums focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[10.5px] font-semibold text-slate-400 mb-1">رمز عبور فعلی (برای تغییر رمز)</label>
                <input
                  type="password"
                  dir="ltr"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/70 px-2.5 text-[11px] text-left text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-semibold text-slate-400 mb-1">رمز عبور جدید (اختیاری)</label>
                <input
                  type="password"
                  dir="ltr"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/70 px-2.5 text-[11px] text-left text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <button type="submit" className="mp-btn-primary w-full h-9 rounded-xl text-[11.5px] font-bold text-white">
              ذخیره اطلاعات حساب
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: PACKAGES SETTINGS */}
      {activeTab === 'packages' && (
        <div className="grid lg:grid-cols-12 gap-5 items-start mp-stagger">
          <form onSubmit={handleAddPackage} className="lg:col-span-5 soft-card rounded-[24px] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                <Package className="h-4 w-4 mp-float" />
              </div>
              <div>
                <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">ایجاد بسته آماده خرید و تمدید</h3>
                <p className="text-[10px] text-slate-400">برای انتخاب سریع هنگام ساخت یا تمدید کاربر</p>
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">عنوان بسته</label>
                <input
                  type="text"
                  value={pkgTitle}
                  onChange={(e) => setPkgTitle(e.target.value)}
                  placeholder="مثلاً: بسته ویژه ماهانه"
                  className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-[11px] text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">حجم (گیگ)</label>
                  <input
                    type="number"
                    dir="ltr"
                    value={pkgGb}
                    onChange={(e) => setPkgGb(e.target.value)}
                    className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-[11px] text-left font-bold tabular-nums text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">مدت (روز)</label>
                  <input
                    type="number"
                    dir="ltr"
                    value={pkgDays}
                    onChange={(e) => setPkgDays(e.target.value)}
                    className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-[11px] text-left font-bold tabular-nums text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 py-1.5 cursor-pointer">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">در ساخت کاربر</span>
                  <input
                    type="checkbox"
                    checked={pkgForCreate}
                    onChange={(e) => setPkgForCreate(e.target.checked)}
                    className="w-3.5 h-3.5 accent-indigo-600 rounded"
                  />
                </label>
                <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 py-1.5 cursor-pointer">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">در تمدید کاربر</span>
                  <input
                    type="checkbox"
                    checked={pkgForRenew}
                    onChange={(e) => setPkgForRenew(e.target.checked)}
                    className="w-3.5 h-3.5 accent-emerald-600 rounded"
                  />
                </label>
              </div>
              <button type="submit" className="mp-btn-primary w-full h-9 rounded-xl text-[11.5px] font-bold text-white">
                + افزودن بسته آماده
              </button>
            </div>
          </form>

          {/* Apple-Style Unified Compact Packages List */}
          <div className="lg:col-span-7 soft-card rounded-[24px] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">بسته‌های تعریف‌شده شما</h3>
              <span className="rounded-lg bg-indigo-50 dark:bg-indigo-500/20 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                {toFaDigits(packages.length)} بسته
              </span>
            </div>
            {packages.length === 0 ? (
              <div className="text-center text-xs text-slate-400 py-6">هنوز بسته‌ای تعریف نشده است</div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {packages.map((pkg) => (
                  <div
                    key={pkg.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition"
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
                      className="w-7 h-7 rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0 transition"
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
