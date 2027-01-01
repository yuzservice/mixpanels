import { useEffect, useState } from 'react';
import { Check, ChevronDown, Layers, Lock, Pencil, Plus, Server, Trash2, Users } from 'lucide-react';
import { api, Panel, PanelGroup, ResellerGroup, WalletAccount } from '../api/client';

interface Props {
  accounts: WalletAccount[];
  panels?: Panel[];
  panelGroups?: PanelGroup[];
  onNotify: (type: 'ok' | 'err', msg: string) => void;
  onRefreshAccounts: () => void;
}

const toFaDigits = (val: string | number) => String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
const faSlash = (n: number) => toFaDigits(Math.round(n).toLocaleString('en-US')).replace(/,/g, '/');

export default function AdminResellerGroupsCard({ accounts, panels = [], panelGroups = [], onNotify, onRefreshAccounts }: Props) {
  const [groups, setGroups] = useState<ResellerGroup[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [profitPct, setProfitPct] = useState('10');
  const [welcomeCredit, setWelcomeCredit] = useState('500000');
  const [panelRatesPct, setPanelRatesPct] = useState<Record<string, string>>({});
  const [allowedPanelIds, setAllowedPanelIds] = useState<string[]>([]);
  const [allowedPanelGroupIds, setAllowedPanelGroupIds] = useState<string[]>([]);
  const [defaultPanelGroupId, setDefaultPanelGroupId] = useState<string>('');
  const [showRatesMatrix, setShowRatesMatrix] = useState(false);
  const [showPanelsPicker, setShowPanelsPicker] = useState(false);
  const [showPanelGroupsPicker, setShowPanelGroupsPicker] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadGroups = async () => {
    try {
      const list = await api.adminListResellerGroups();
      setGroups(list);
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در دریافت گروه‌های همکار فروش');
    }
  };

  useEffect(() => {
    loadGroups();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setProfitPct('10');
    setWelcomeCredit('500000');
    setPanelRatesPct({});
    setAllowedPanelIds([]);
    setAllowedPanelGroupIds([]);
    setDefaultPanelGroupId('');
    setShowRatesMatrix(false);
    setShowPanelsPicker(false);
    setShowPanelGroupsPicker(false);
    setIsDefault(false);
  };

  const startEdit = (g: ResellerGroup) => {
    setEditingId(g.id);
    setName(g.name);
    setDescription(g.description || '');
    setProfitPct(String(Number((g.profit_rate * 100).toFixed(2))));
    setWelcomeCredit(String(Math.round(g.welcome_credit || 0)));
    const nextRates: Record<string, string> = {};
    if (g.panel_profit_rates) {
      for (const [k, v] of Object.entries(g.panel_profit_rates)) {
        nextRates[k] = String(Number((v * 100).toFixed(2)));
      }
    }
    setPanelRatesPct(nextRates);
    const nextAllowed = g.allowed_panel_ids || [];
    const nextAllowedPG = g.allowed_panel_group_ids || [];
    const nextDefaultPG = g.default_panel_group_id || '';
    setAllowedPanelIds(nextAllowed);
    setAllowedPanelGroupIds(nextAllowedPG);
    setDefaultPanelGroupId(nextDefaultPG);
    setShowRatesMatrix(Object.keys(nextRates).length > 0);
    setShowPanelsPicker(nextAllowed.length > 0);
    setShowPanelGroupsPicker(nextAllowedPG.length > 0 || nextDefaultPG !== '');
    setIsDefault(g.is_default);
  };

  const toggleAllowedPanel = (panelId: string) => {
    setAllowedPanelIds((prev) => (prev.includes(panelId) ? prev.filter((id) => id !== panelId) : [...prev, panelId]));
  };

  const toggleAllowedPanelGroup = (pgId: string) => {
    setAllowedPanelGroupIds((prev) => {
      const next = prev.includes(pgId) ? prev.filter((id) => id !== pgId) : [...prev, pgId];
      if (next.length > 0 && defaultPanelGroupId && !next.includes(defaultPanelGroupId)) {
        setDefaultPanelGroupId('');
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const pct = Number(profitPct);
    const gift = Math.max(0, Number(welcomeCredit) || 0);
    if (!cleanName) {
      onNotify('err', 'نام گروه الزامی است');
      return;
    }
    if (Number.isNaN(pct) || pct < 0) {
      onNotify('err', 'درصد سود نمی‌تواند منفی باشد');
      return;
    }
    const cleanOverrides: Record<string, number> = {};
    for (const [k, rawVal] of Object.entries(panelRatesPct)) {
      const trimmed = rawVal.trim();
      if (trimmed === '') continue;
      const num = Number(trimmed);
      if (Number.isNaN(num) || num < 0) {
        onNotify('err', 'درصد سود اختصاصی نمی‌تواند منفی باشد');
        return;
      }
      cleanOverrides[k] = num / 100;
    }
    setSaving(true);
    try {
      const payload = {
        name: cleanName,
        description: description.trim(),
        profit_rate: pct / 100,
        panel_profit_rates: cleanOverrides,
        allowed_panel_ids: allowedPanelIds,
        allowed_panel_group_ids: allowedPanelGroupIds,
        default_panel_group_id: defaultPanelGroupId || null,
        welcome_credit: gift,
        is_default: isDefault,
      };
      if (editingId) {
        await api.adminUpdateResellerGroup(editingId, payload);
        onNotify('ok', 'گروه همکار فروش ویرایش شد');
      } else {
        await api.adminCreateResellerGroup(payload);
        onNotify('ok', 'گروه همکار فروش ساخته شد');
      }
      resetForm();
      await loadGroups();
      onRefreshAccounts();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره گروه');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.adminDeleteResellerGroup(id);
      if (editingId === id) resetForm();
      onNotify('ok', 'گروه حذف شد');
      await loadGroups();
      onRefreshAccounts();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در حذف گروه');
    }
  };

  const handleAssign = async (accountId: string, groupId: string) => {
    try {
      await api.adminAssignResellerGroup(accountId, groupId);
      onNotify('ok', 'گروه همکار فروش به‌روزرسانی شد');
      await loadGroups();
      onRefreshAccounts();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در تخصیص گروه');
    }
  };

  const resellerAccounts = accounts.filter((a) => a.role === 'reseller');
  const activePanels = panels.filter((p) => p.is_active);
  const sampleBase = 10000;
  const pctNum = Math.max(0, Number(profitPct) || 0);
  const sampleFinal = Math.round(sampleBase * (1 + pctNum / 100));

  return (
    <div className="space-y-4 mp-stagger">
      {/* Top 3 KPI Summary */}
      <div className="grid grid-cols-3 gap-2.5 lg:gap-4">
        <div className="soft-card rounded-2xl p-3.5">
          <div className="text-[10.5px] font-semibold text-slate-400">تعداد گروه‌های همکاری</div>
          <div className="text-lg font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
            {toFaDigits(groups.length)}
          </div>
        </div>
        <div className="soft-card rounded-2xl p-3.5">
          <div className="text-[10.5px] font-semibold text-slate-400">همکاران فروش</div>
          <div className="text-lg font-black text-indigo-600 dark:text-indigo-300 mt-0.5 tabular-nums">
            {toFaDigits(resellerAccounts.length)}
          </div>
        </div>
        <div className="soft-card rounded-2xl p-3.5">
          <div className="text-[10.5px] font-semibold text-slate-400">پنل‌های فعال</div>
          <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
            {toFaDigits(activePanels.length)}
          </div>
        </div>
      </div>

      {/* Main 2-Column Desktop Layout */}
      <div className="grid gap-4 lg:grid-cols-12 items-start">
        {/* Left/Right: Create or Edit Form */}
        <form onSubmit={handleSubmit} className="lg:col-span-5 soft-card rounded-[24px] p-4 space-y-3.5 lg:sticky lg:top-20">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">
                  {editingId ? 'ویرایش گروه همکاری' : 'ساخت گروه همکاری جدید'}
                </h3>
                <p className="text-[10px] text-slate-400">تعیین درصد سود، هدیه خوش‌آمدگویی و پنل‌های مجاز</p>
              </div>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[10.5px] font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                انصراف
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="col-span-2">
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">نام گروه *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثلاً: همکار طلایی یا دسترسی محدود"
                className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-semibold focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">درصد سود پایه (%)</label>
              <input
                type="number"
                dir="ltr"
                min={0}
                step="0.5"
                value={profitPct}
                onChange={(e) => setProfitPct(e.target.value)}
                className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-bold text-left text-emerald-600 dark:text-emerald-300 tabular-nums focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">هدیه خوش‌آمدگویی (تومان)</label>
              <input
                type="number"
                dir="ltr"
                min={0}
                step="50000"
                value={welcomeCredit}
                onChange={(e) => setWelcomeCredit(e.target.value)}
                className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-bold text-left text-amber-600 dark:text-amber-300 tabular-nums focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="col-span-2">
              <label className="block text-[10.5px] font-bold text-slate-500 mb-1">توضیح کوتاه (اختیاری)</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="توضیحات این سطح همکاری..."
                className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-[11px]">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 accent-indigo-600 rounded"
              />
              <span>گروه پیش‌فرض همکاران جدید</span>
            </label>
            <span className="text-slate-500 tabular-nums">
              {faSlash(sampleBase)} ت ← <strong className="text-emerald-600 dark:text-emerald-400">{faSlash(sampleFinal)} ت</strong>
            </span>
          </div>

          {/* Allowed Server Groups Restriction Picker */}
          {panelGroups.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowPanelGroupsPicker((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-900 transition"
              >
                <span className="flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-emerald-500" />
                  <span>
                    دسترسی گروه‌های سرور مجاز (
                    {allowedPanelGroupIds.length === 0 ? 'همه گروه‌های سرور' : `فقط ${toFaDigits(allowedPanelGroupIds.length)} گروه`})
                  </span>
                </span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showPanelGroupsPicker ? 'rotate-180' : ''}`} />
              </button>
              {showPanelGroupsPicker && (
                <div className="border-t border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>اگر هیچ گروهی تیک نخورد، همکار همه گروه‌های سرور را می‌بیند.</span>
                    {allowedPanelGroupIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setAllowedPanelGroupIds([])}
                        className="text-rose-500 font-bold hover:underline"
                      >
                        پاک کردن (همه)
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
                    {panelGroups.map((pg) => {
                      const checked = allowedPanelGroupIds.includes(pg.id);
                      return (
                        <button
                          key={pg.id}
                          type="button"
                          onClick={() => toggleAllowedPanelGroup(pg.id)}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-right text-[11px] font-bold transition ${
                            checked
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                          }`}
                        >
                          <span className="truncate">{pg.name}</span>
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                              checked
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                      گروه سرور پیش‌فرض (انتخاب خودکار در ساخت اشتراک)
                    </label>
                    <select
                      value={defaultPanelGroupId}
                      onChange={(e) => setDefaultPanelGroupId(e.target.value)}
                      className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-[11.5px] font-bold text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    >
                      <option value="">پیش‌فرض خودکار سیستم</option>
                      {(allowedPanelGroupIds.length > 0
                        ? panelGroups.filter((pg) => allowedPanelGroupIds.includes(pg.id))
                        : panelGroups
                      ).map((pg) => (
                        <option key={pg.id} value={pg.id}>
                          {pg.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Allowed Panels Restriction Picker */}
          {activePanels.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowPanelsPicker((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-900 transition"
              >
                <span className="flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-indigo-500" />
                  <span>
                    دسترسی پنل‌های مجاز (
                    {allowedPanelIds.length === 0 ? 'همه پنل‌ها' : `فقط ${toFaDigits(allowedPanelIds.length)} پنل`})
                  </span>
                </span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showPanelsPicker ? 'rotate-180' : ''}`} />
              </button>
              {showPanelsPicker && (
                <div className="border-t border-slate-200 dark:border-slate-800 p-3 space-y-2">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>اگر هیچ پنلی تیک نخورد، همکار به همه پنل‌ها دسترسی دارد.</span>
                    {allowedPanelIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setAllowedPanelIds([])}
                        className="text-rose-500 font-bold hover:underline"
                      >
                        پاک کردن (همه)
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
                    {activePanels.map((p) => {
                      const checked = allowedPanelIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleAllowedPanel(p.id)}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-right text-[11px] font-bold transition ${
                            checked
                              ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <Server className="h-3 w-3 shrink-0 opacity-70" />
                            <span className="truncate">{p.name}</span>
                          </span>
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                              checked
                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                : 'border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Optional Per-Panel Profit Rate Overrides */}
          {activePanels.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowRatesMatrix((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-[11px] font-extrabold text-indigo-600 dark:text-indigo-300 hover:bg-slate-100/70 dark:hover:bg-slate-900 transition"
              >
                <span>درصد سود اختصاصی برای هر پنل (اختیاری)</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showRatesMatrix ? 'rotate-180' : ''}`} />
              </button>
              {showRatesMatrix && (
                <div className="border-t border-slate-200 dark:border-slate-800 p-3 space-y-2 max-h-56 overflow-y-auto">
                  {activePanels.map((p) => {
                    const pKey = `panel:${p.id}`;
                    const effPct =
                      panelRatesPct[pKey]?.trim() !== '' && panelRatesPct[pKey] !== undefined
                        ? Number(panelRatesPct[pKey]) || 0
                        : pctNum;
                    const finalPrice = Math.round((p.price_per_gb || 0) * (1 + effPct / 100));
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-slate-900 dark:text-white truncate">{p.name}</div>
                          <div className="text-[10px] text-slate-400 tabular-nums">
                            پایه {faSlash(p.price_per_gb)} ت ←{' '}
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">{faSlash(finalPrice)} ت</span>
                          </div>
                        </div>
                        <input
                          type="number"
                          dir="ltr"
                          min={0}
                          step="0.5"
                          placeholder={`${pctNum}%`}
                          value={panelRatesPct[pKey] ?? ''}
                          onChange={(e) => setPanelRatesPct((prev) => ({ ...prev, [pKey]: e.target.value }))}
                          className="w-16 shrink-0 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 text-left text-xs font-bold text-amber-600 dark:text-amber-300 tabular-nums focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="mp-btn-primary w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold text-white disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{saving ? 'در حال ذخیره...' : editingId ? 'ذخیره تغییرات گروه' : 'ساخت گروه جدید'}</span>
          </button>
        </form>

        {/* Right/Left: Groups List + Member Assignment */}
        <div className="lg:col-span-7 space-y-4">
          <div className="soft-card rounded-[24px] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/60 dark:bg-slate-950/40">
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">
                لیست گروه‌های همکاری ({toFaDigits(groups.length)})
              </h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {groups.map((g) => {
                const restrictedCount = g.allowed_panel_ids?.length || 0;
                const restrictedGroupsCount = g.allowed_panel_group_ids?.length || 0;
                return (
                  <div
                    key={g.id}
                    className={`px-4 py-3 flex items-center justify-between gap-2.5 transition ${
                      editingId === g.id ? 'bg-indigo-50/60 dark:bg-indigo-950/25' : 'hover:bg-slate-50/70 dark:hover:bg-slate-900/50'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{g.name}</span>
                        {g.is_default && (
                          <span className="rounded-md bg-indigo-50 dark:bg-indigo-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-600 dark:text-indigo-300">
                            پیش‌فرض
                          </span>
                        )}
                        <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          +{toFaDigits((g.profit_rate * 100).toFixed(1).replace(/\.0$/, ''))}٪ سود
                        </span>
                        {(g.welcome_credit || 0) > 0 && (
                          <span className="rounded-md bg-amber-50 dark:bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                            هدیه {faSlash(g.welcome_credit)} ت
                          </span>
                        )}
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-bold ${
                            restrictedCount > 0
                              ? 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {restrictedCount > 0 ? `فقط ${toFaDigits(restrictedCount)} پنل مجاز` : 'همه پنل‌ها'}
                        </span>
                        {restrictedGroupsCount > 0 && (
                          <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
                            فقط {toFaDigits(restrictedGroupsCount)} گروه سرور
                          </span>
                        )}
                        {g.default_panel_group_id && (
                          <span className="rounded-md bg-violet-50 dark:bg-violet-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-violet-700 dark:text-violet-300">
                            پیش‌فرض: {panelGroups.find((pg) => pg.id === g.default_panel_group_id)?.name || 'انتخاب‌شده'}
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-400 truncate">
                        {toFaDigits(g.members_count)} همکار فروش
                        {g.description ? ` • ${g.description}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(g)}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 p-2 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 transition"
                        title="ویرایش گروه"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(g.id)}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition"
                        title="حذف گروه"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {groups.length === 0 && (
                <p className="text-center text-xs text-slate-400 py-6">
                  هنوز گروهی برای همکاران فروش ساخته نشده است.
                </p>
              )}
            </div>
          </div>

          {/* Assign Reseller Accounts */}
          {resellerAccounts.length > 0 && (
            <div className="soft-card rounded-[24px] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2 bg-slate-50/60 dark:bg-slate-950/40">
                <Users className="h-4 w-4 text-indigo-500" />
                <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">
                  تخصیص سریع همکاران به گروه ({toFaDigits(resellerAccounts.length)})
                </h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-96 overflow-y-auto">
                {resellerAccounts.map((acc) => (
                  <div key={acc.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{acc.name}</div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {acc.mobile || acc.telegram_username || acc.email}
                      </div>
                    </div>
                    <select
                      value={acc.reseller_group_id || ''}
                      onChange={(e) => handleAssign(acc.id, e.target.value)}
                      className="h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 shrink-0"
                    >
                      <option value="">بدون گروه (پیش‌فرض)</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} (+{toFaDigits((g.profit_rate * 100).toFixed(1).replace(/\.0$/, ''))}٪)
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
