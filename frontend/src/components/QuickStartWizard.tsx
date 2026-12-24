import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Play } from 'lucide-react';
import { api, Panel, PanelGroup } from '../api/client';

interface Props {
  panels: Panel[];
  panelGroups: PanelGroup[];
  onNotify: (type: 'ok' | 'err', msg: string) => void;
  onRefresh: () => Promise<void> | void;
  onExit: () => void;
}

function panelTypeFa(t: string): string {
  if (t === '3x-ui') return 'ثنایی (3x-ui)';
  if (t === 'pasarguard') return 'پاسارگارد';
  if (t === 'nodex') return 'نودکس';
  if (t === 'marzban') return 'مرزبان';
  return t;
}

function panelBadgeCls(t: string): string {
  if (t === 'pasarguard') return 'bg-indigo-50 text-indigo-700';
  if (t === 'nodex') return 'bg-cyan-50 text-cyan-700';
  if (t === '3x-ui') return 'bg-emerald-50 text-emerald-700';
  return 'bg-sky-50 text-sky-700';
}

export default function QuickStartWizard({ panels, panelGroups, onNotify, onRefresh, onExit }: Props) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [videoUrl, setVideoUrl] = useState('');
  const [saving, setSaving] = useState(false);

  // Step 1: Supplier group
  const [groupName, setGroupName] = useState('پکیج ضدقطعی من');
  const [selectedPanelIds, setSelectedPanelIds] = useState<string[]>([]);
  const [createdGroupId, setCreatedGroupId] = useState('');

  // Step 2: General settings
  const [brandName, setBrandName] = useState('');
  const [prefix, setPrefix] = useState('');
  const [defaultGb, setDefaultGb] = useState<30 | 50 | 100>(50);

  // Step 3: First user
  const [firstUser, setFirstUser] = useState('ali_test');
  const [firstGb, setFirstGb] = useState(50);
  const [firstDays, setFirstDays] = useState(30);
  const [createdSubUrl, setCreatedSubUrl] = useState('');
  const [createdUsername, setCreatedUsername] = useState('');

  const activePanels = useMemo(() => panels.filter((p) => p.is_active), [panels]);

  useEffect(() => {
    api.getUISettings()
      .then((s) => {
        setVideoUrl(s.quickstart_video_url || '');
        if (s.reseller_brand_name) setBrandName(s.reseller_brand_name);
      })
      .catch(() => {});
    api.getUsernameRule('personal')
      .then((r) => {
        if (r?.prefix) {
          setPrefix(r.prefix.replace(/[^a-zA-Z0-9]/g, '').toLowerCase());
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedPanelIds.length === 0 && activePanels.length > 0) {
      setSelectedPanelIds(activePanels.slice(0, 2).map((p) => p.id));
    }
  }, [activePanels, selectedPanelIds.length]);

  const togglePanel = (id: string) => {
    setSelectedPanelIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const pickedPanels = useMemo(
    () => activePanels.filter((p) => selectedPanelIds.includes(p.id)),
    [activePanels, selectedPanelIds]
  );
  const maxPricePerGb = useMemo(
    () => (pickedPanels.length ? Math.max(...pickedPanels.map((p) => p.price_per_gb || 0)) : 0),
    [pickedPanels]
  );

  const handleStep1Next = async () => {
    const cleanName = groupName.trim();
    if (!cleanName) {
      onNotify('err', 'لطفاً نام گروه را وارد کنید');
      return;
    }
    if (selectedPanelIds.length === 0) {
      onNotify('err', 'حداقل یک تامین‌کننده انتخاب کنید');
      return;
    }
    setSaving(true);
    try {
      if (createdGroupId) {
        await api.updatePanelGroup(createdGroupId, { name: cleanName, color: '#4f46e5', panel_ids: selectedPanelIds });
      } else {
        const res = await api.createPanelGroup({ name: cleanName, color: '#4f46e5', panel_ids: selectedPanelIds }) as { id?: string };
        if (res?.id) setCreatedGroupId(res.id);
      }
      await onRefresh();
      onNotify('ok', 'گروه تامین‌کننده ذخیره شد');
      setStep(2);
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره گروه');
    } finally {
      setSaving(false);
    }
  };

  const handleStep2Next = async () => {
    const cleanBrand = brandName.trim();
    if (!cleanBrand) {
      onNotify('err', 'لطفاً نام نمایشی فروشگاه شما در عنوان ساب را وارد کنید');
      return;
    }
    const cleanPrefix = prefix.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    setSaving(true);
    try {
      await api.saveResellerBrandName(cleanBrand);
      await api.saveUsernameRule({
        scope: 'personal',
        prefix: cleanPrefix ? `${cleanPrefix}_` : '',
        suffix_mode: 'none',
        suffix_value: '',
      });
      setFirstGb(defaultGb);
      onNotify('ok', 'تنظیمات عمومی پنل ذخیره شد');
      setStep(3);
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
    } finally {
      setSaving(false);
    }
  };

  const handleStep3Finish = async () => {
    const cleanRaw = firstUser.trim() || 'customer1';
    const cleanPrefix = prefix.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const fullPrefix = cleanPrefix ? `${cleanPrefix}_` : '';
    const finalUsername = fullPrefix && !cleanRaw.startsWith(fullPrefix) ? `${fullPrefix}${cleanRaw}` : cleanRaw;

    if (selectedPanelIds.length === 0) {
      onNotify('err', 'ابتدا در مرحله ۱ حداقل یک پنل انتخاب کنید');
      return;
    }
    setSaving(true);
    try {
      const targetPanels = selectedPanelIds.map((pid) => {
        const p = activePanels.find((x) => x.id === pid);
        const firstInbound = p?.cached_inbounds?.[0];
        return {
          panel_id: pid,
          inbound_id: firstInbound?.id || 1,
          inbound_tag: firstInbound?.tag || '',
        };
      });
      const expireDate = new Date(Date.now() + Math.max(1, firstDays) * 86400 * 1000).toISOString();
      const res = await api.createUser({
        username: finalUsername,
        data_limit_bytes: Math.max(1, firstGb) * 1024 * 1024 * 1024,
        expire_at: expireDate,
        note: 'ساخته‌شده در راه‌اندازی سریع',
        panel_group_id: createdGroupId || undefined,
        panels: targetPanels,
      }) as { sub_url?: string; sub_token?: string; username?: string };
      setCreatedUsername(res?.username || finalUsername);
      setCreatedSubUrl(res?.sub_url || (res?.sub_token ? `${window.location.origin}/sub/${res.sub_token}` : ''));
      await onRefresh();
      onNotify('ok', 'اولین کاربر ساخته شد! پنل آماده فروش است');
      setStep(4);
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ساخت کاربر');
    } finally {
      setSaving(false);
    }
  };

  const copySub = () => {
    if (!createdSubUrl) return;
    navigator.clipboard.writeText(createdSubUrl);
    onNotify('ok', 'لینک اشتراک کپی شد');
  };

  const effectiveGroupName =
    groupName.trim() || panelGroups.find((g) => g.id === createdGroupId)?.name || 'پکیج ضدقطعی من';

  return (
    <div className="mx-auto max-w-lg space-y-4">
      {/* Wizard Header Banner */}
      <section className="mp-wave-card rounded-[24px] p-4 sm:p-5 text-white space-y-3">
        <div className="flex items-center justify-between">
          <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-bold">
            راه‌اندازی اولیه • Quick Start
          </span>
          <button
            type="button"
            onClick={onExit}
            className="rounded-xl bg-white/15 hover:bg-white/25 px-2.5 py-1 text-[10.5px] font-semibold transition"
          >
            رد کردن و خروج
          </button>
        </div>
        <div>
          <h2 className="text-base font-extrabold leading-snug">راه‌اندازی گام‌به‌گام پنل همکار فروش</h2>
          <p className="text-[11px] text-sky-100 mt-0.5">
            {step === 1 && 'مرحله ۱ از ۳: انتخاب تامین‌کننده‌ها و ساخت اولین گروه ضدقطعی'}
            {step === 2 && 'مرحله ۲ از ۳: تنظیم نام برند، پیشوند و پیش‌فرض‌های فروش'}
            {step === 3 && 'مرحله ۳ از ۳: ساخت اولین کاربر و دریافت لینک یکپارچه'}
            {step === 4 && 'راه‌اندازی کامل شد! پنل شما آماده فروش است.'}
          </p>
        </div>

        {/* 3-Step Progress Stepper */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          {[
            { n: 1, label: '۱. گروه تامین‌کننده' },
            { n: 2, label: '۲. تنظیمات عمومی' },
            { n: 3, label: '۳. اولین کاربر' },
          ].map((item) => {
            const done = step >= 4 || item.n < step;
            const active = item.n === step;
            return (
              <div
                key={item.n}
                className={`rounded-2xl px-2.5 py-2 text-center transition ${
                  done
                    ? 'bg-emerald-400/25 border border-emerald-200/40 text-emerald-50'
                    : active
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'bg-white/15 text-white/80'
                }`}
              >
                <div className="text-[10px] font-extrabold">{item.label}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Tutorial Video at Top of Quick Start */}
      <section className="soft-card rounded-[24px] p-3">
        {videoUrl ? (
          <video
            src={videoUrl}
            controls
            className="w-full rounded-2xl max-h-56 bg-slate-900 border border-slate-200"
          />
        ) : (
          <div className="relative h-36 rounded-2xl bg-slate-900 overflow-hidden flex flex-col items-center justify-center border border-slate-200 text-center px-4">
            <div className="absolute inset-0 bg-gradient-to-tr from-indigo-900/90 via-slate-900/70 to-sky-900/90" />
            <div className="relative z-10 w-12 h-12 rounded-full bg-white text-indigo-700 flex items-center justify-center shadow-lg pl-0.5">
              <Play className="h-5 w-5 fill-current" />
            </div>
            <div className="relative z-10 mt-2 text-xs font-extrabold text-white">
              ویدیوی آموزش راه‌اندازی سریع پنل
            </div>
            <div className="relative z-10 text-[10px] text-sky-200 mt-0.5">
              از بخش تنظیمات سوپرادمین قابل آپلود و تنظیم است
            </div>
          </div>
        )}
      </section>

      {/* STEP 1: Supplier Group Builder */}
      {step === 1 && (
        <section className="soft-card rounded-[24px] p-4 space-y-3.5">
          <div className="rounded-2xl bg-gradient-to-l from-indigo-50 via-sky-50/70 to-indigo-50/40 border border-indigo-100 p-3.5 space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0">۱</span>
              <h3 className="text-xs font-extrabold text-indigo-900">انتخاب تامین‌کننده‌ها و ساخت گروه</h3>
            </div>
            <p className="text-[11px] font-medium text-indigo-900/90 leading-relaxed">
              <strong className="text-indigo-950">دیگه گیر هیچ پنل‌فروشی نیستی!</strong> با تحلیل هوش مصنوعی، پنل‌ها و حتی لینک‌ها رو گلچین کن و یه اشتراک اختصاصی بساز.
            </p>
            <div className="space-y-1.5">
              <div className="flex items-start gap-2 rounded-xl bg-white/85 border border-indigo-100/80 px-2.5 py-2">
                <span className="text-xs leading-none mt-0.5 shrink-0">⚡</span>
                <p className="text-[10.5px] text-slate-700 leading-relaxed">
                  <strong className="text-indigo-800">کنترل لحظه‌ای:</strong> با هر لینک حال نکردی، یک‌کلیکه غیرفعالش کن.
                </p>
              </div>
              <div className="flex items-start gap-2 rounded-xl bg-white/85 border border-indigo-100/80 px-2.5 py-2">
                <span className="text-xs leading-none mt-0.5 shrink-0">🤖</span>
                <p className="text-[10.5px] text-slate-700 leading-relaxed">
                  <strong className="text-indigo-800">پایش ۲۴ ساعته:</strong> رتبه‌بندی خودکار قیمت، کیفیت و پینگ واقعی.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-700">نام گروه / پکیج شما</label>
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700">انتخاب پنل‌ها</span>
              <span className="text-[10.5px] font-bold text-indigo-600 tabular-nums">
                {pickedPanels.length
                  ? `${pickedPanels.length} پنل • حداکثر ${Math.round(maxPricePerGb).toLocaleString()} ت/گیگ`
                  : 'حداقل ۱ پنل انتخاب کنید'}
              </span>
            </div>

            <div className="space-y-2">
              {activePanels.map((p) => {
                const checked = selectedPanelIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => togglePanel(p.id)}
                    className={`w-full flex items-center justify-between gap-2.5 rounded-2xl border p-3 text-right transition ${
                      checked
                        ? 'border-indigo-400 bg-indigo-50/70'
                        : 'border-slate-200 bg-[#F8FAFC] hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-lg flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-indigo-600 text-white'
                            : 'border border-slate-300 bg-white text-transparent'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-extrabold text-slate-800 truncate">{p.name}</span>
                          <span className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-bold ${panelBadgeCls(p.panel_type)}`}>
                            {panelTypeFa(p.panel_type)}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                          پینگ: {p.latency_ms ? `${p.latency_ms}ms` : '—'} • آپتایم: {(p.uptime_pct ?? 100).toFixed(1)}٪
                        </div>
                      </div>
                    </div>
                    <div className="text-left shrink-0 tabular-nums">
                      <div className="text-[11px] font-extrabold text-indigo-700">
                        {Math.round(p.price_per_gb || 0).toLocaleString()} ت
                      </div>
                      <div className="text-[9.5px] text-slate-400">هر گیگ</div>
                    </div>
                  </button>
                );
              })}
              {activePanels.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-400">
                  هنوز تامین‌کننده فعالی ثبت نشده است.
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleStep1Next}
            className="mp-btn-primary w-full rounded-2xl py-3 text-xs font-bold text-white disabled:opacity-60"
          >
            {saving ? 'در حال ذخیره...' : 'ذخیره گروه و مرحله بعد ←'}
          </button>
        </section>
      )}

      {/* STEP 2: General Panel Settings */}
      {step === 2 && (
        <section className="soft-card rounded-[24px] p-4 space-y-3.5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-sky-50 text-sky-700 text-xs font-extrabold flex items-center justify-center">۲</span>
              <h3 className="text-xs font-extrabold text-slate-900">تنظیمات عمومی پنل</h3>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              نام برند و پیشوند اشتراک‌ها را مشخص کنید تا مشتری با نام فروشگاه شما کانفیگ‌ها را ببیند.
            </p>
          </div>

          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700">نام نمایشی فروشگاه شما در عنوان ساب</label>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="مثلاً: MixShop"
                className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-700">پیشوند نام کاربری (فقط حروف و اعداد انگلیسی)</label>
              <div
                dir="ltr"
                className="flex items-center rounded-xl border border-slate-200 bg-[#F8FAFC] overflow-hidden focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-100 transition"
              >
                <input
                  type="text"
                  maxLength={12}
                  value={prefix}
                  placeholder="shop"
                  onChange={(e) => setPrefix(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toLowerCase())}
                  className="flex-1 min-w-0 bg-white px-3 py-2 text-xs font-extrabold font-mono text-indigo-700 text-left focus:outline-none"
                />
                <span className="px-2.5 py-2 text-xs font-extrabold font-mono text-slate-400 bg-slate-100 border-x border-slate-200 select-none">
                  _
                </span>
                <span className="px-3 py-2 text-xs font-semibold font-mono text-slate-400 select-none">
                  نام_مشتری
                </span>
              </div>
              <p className="text-[10.5px] text-slate-500 leading-relaxed">
                این کلمه فقط به‌صورت خودکار قبل از نام هر مشتری قرار می‌گیرد تا کاربران شما با دیگر همکاران فروش قاطی نشوند. نیازی به وارد کردن <span className="font-mono font-bold text-slate-700">_</span> نیست.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-700">حجم پیش‌فرض فروش سریع</label>
              <div className="grid grid-cols-3 gap-1.5 tabular-nums">
                {([30, 50, 100] as const).map((gb) => (
                  <button
                    key={gb}
                    type="button"
                    onClick={() => setDefaultGb(gb)}
                    className={`rounded-xl border py-2 text-[11px] font-bold transition ${
                      defaultGb === gb
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-[#F8FAFC] text-slate-700'
                    }`}
                  >
                    {gb} گیگ
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-indigo-50/70 border border-indigo-100 p-2.5 flex items-center justify-between">
              <span className="text-[10.5px] font-semibold text-indigo-700">پیش‌نمایش نام کاربر:</span>
              <span dir="ltr" className="text-[11px] font-extrabold text-indigo-900 font-mono">
                {prefix ? `${prefix}_ali` : 'ali'} | {defaultGb}GB
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-2xl border border-slate-200 px-4 py-3 text-xs font-semibold text-slate-600"
            >
              قبلی
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleStep2Next}
              className="mp-btn-primary flex-1 rounded-2xl py-3 text-xs font-bold text-white disabled:opacity-60"
            >
              {saving ? 'در حال ذخیره...' : 'ذخیره تنظیمات و مرحله بعد ←'}
            </button>
          </div>
        </section>
      )}

      {/* STEP 3: Create First User */}
      {step === 3 && (
        <section className="soft-card rounded-[24px] p-4 space-y-3.5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-extrabold flex items-center justify-center">۳</span>
              <h3 className="text-xs font-extrabold text-slate-900">ساخت اولین کاربر تستی یا مشتری</h3>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              کاربر شما به‌صورت همزمان روی تمام پنل‌های گروه انتخاب‌شده ساخته می‌شود و یک لینک یکپارچه می‌گیرد.
            </p>
          </div>

          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 flex items-center justify-between">
            <span className="text-[11px] text-slate-500">گروه متصل:</span>
            <span className="text-[11px] font-extrabold text-indigo-700">{effectiveGroupName}</span>
          </div>

          <div className="space-y-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700">نام مشتری</label>
              <input
                type="text"
                value={firstUser}
                onChange={(e) => setFirstUser(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 tabular-nums">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700">حجم (گیگابایت)</label>
                <input
                  type="number"
                  min={1}
                  value={firstGb}
                  onChange={(e) => setFirstGb(Math.max(1, Number(e.target.value || 1)))}
                  className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700">مدت اعتبار (روز)</label>
                <input
                  type="number"
                  min={1}
                  value={firstDays}
                  onChange={(e) => setFirstDays(Math.max(1, Number(e.target.value || 1)))}
                  className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 bg-sky-50/70 border border-sky-100 rounded-xl px-3 py-2 tabular-nums">
              <span>حداکثر هزینه مصرف کامل:</span>
              <strong className="text-sky-800">{Math.round(firstGb * maxPricePerGb).toLocaleString()} تومان</strong>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="rounded-2xl border border-slate-200 px-4 py-3 text-xs font-semibold text-slate-600"
            >
              قبلی
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleStep3Finish}
              className="mp-btn-primary flex-1 rounded-2xl py-3 text-xs font-bold text-white disabled:opacity-60"
            >
              {saving ? 'در حال ساخت...' : 'ساخت کاربر و پایان راه‌اندازی'}
            </button>
          </div>
        </section>
      )}

      {/* STEP 4: Success Summary */}
      {step === 4 && (
        <section className="soft-card rounded-[24px] p-5 space-y-4 text-center">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-2xl mx-auto shadow-xs">
            <Check className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-slate-900">تبریک! پنل شما آماده فروش است</h3>
            <p className="text-[11px] text-slate-500">تمام مراحل با موفقیت ثبت شد و اولین لینک اشتراک شما ساخته شد.</p>
          </div>

          <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-3 text-right space-y-2 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">گروه تامین‌کننده:</span>
              <strong className="text-slate-800">{effectiveGroupName}</strong>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">برند / پیشوند:</span>
              <strong className="text-slate-800">{brandName || '—'} ({prefix ? `${prefix}_` : 'بدون پیشوند'})</strong>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">اولین کاربر:</span>
              <strong dir="ltr" className="text-indigo-700 font-mono">{createdUsername || '—'}</strong>
            </div>
          </div>

          <div className="space-y-2">
            {createdSubUrl && (
              <button
                type="button"
                onClick={copySub}
                className="w-full rounded-2xl border border-indigo-200 bg-indigo-50 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition inline-flex items-center justify-center gap-1.5"
              >
                <Copy className="h-4 w-4" />
                کپی لینک اشتراک اولین کاربر
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="mp-btn-primary w-full rounded-2xl py-3 text-xs font-bold text-white"
            >
              ورود به داشبورد اصلی
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
