import { useEffect, useState } from 'react';
import { ChevronDown, Layers, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { api, Panel, ResellerGroup, WalletAccount } from '../api/client';

interface Props {
  accounts: WalletAccount[];
  panels?: Panel[];
  onNotify: (type: 'ok' | 'err', msg: string) => void;
  onRefreshAccounts: () => void;
}

const PANEL_TYPES = [
  { key: 'pasarguard', label: 'پاسارگارد' },
  { key: '3x-ui', label: 'ثنایی (3x-ui)' },
  { key: 'nodex', label: 'نودکس' },
  { key: 'marzban', label: 'مرزبان' },
];

export default function AdminResellerGroupsCard({ accounts, panels = [], onNotify, onRefreshAccounts }: Props) {
  const [groups, setGroups] = useState<ResellerGroup[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [profitPct, setProfitPct] = useState('10');
  const [welcomeCredit, setWelcomeCredit] = useState('500000');
  const [panelRatesPct, setPanelRatesPct] = useState<Record<string, string>>({});
  const [showRatesMatrix, setShowRatesMatrix] = useState(false);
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
    setShowRatesMatrix(false);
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
    setShowRatesMatrix(Object.keys(nextRates).length > 0);
    setIsDefault(g.is_default);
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
    if (Number.isNaN(pct) || pct < 0 || pct > 200) {
      onNotify('err', 'درصد سود باید بین ۰ تا ۲۰۰ باشد');
      return;
    }
    const cleanOverrides: Record<string, number> = {};
    for (const [k, rawVal] of Object.entries(panelRatesPct)) {
      const trimmed = rawVal.trim();
      if (trimmed === '') continue;
      const num = Number(trimmed);
      if (Number.isNaN(num) || num < 0 || num > 200) {
        onNotify('err', 'درصد سود اختصاصی باید بین ۰ تا ۲۰۰ باشد');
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
  const sampleBase = 10000;
  const pctNum = Math.max(0, Number(profitPct) || 0);
  const sampleFinal = Math.round(sampleBase * (1 + pctNum / 100));

  return (
    <div className="rounded-2xl border border-indigo-500/25 bg-slate-900/75 p-5 space-y-4">
      <div className="flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-300 flex items-center justify-center shrink-0">
          <Layers className="h-4.5 w-4.5" />
        </div>
        <div>
          <h3 className="text-base font-bold text-white">گروه‌بندی همکاران فروش و درصد سود</h3>
          <p className="text-xs font-light text-slate-400">
            درصد سود هر گروه روی قیمت پایه تامین‌کننده‌ها اضافه می‌شود و با همکار فروش محاسبه می‌شود.
          </p>
        </div>
      </div>

      {/* Create / Edit Group Form */}
      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-3">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="نام گروه (مثلاً: همکار طلایی)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="توضیح کوتاه (اختیاری)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />
          <div className="relative">
            <input
              type="number"
              dir="ltr"
              min={0}
              max={200}
              step="0.5"
              value={profitPct}
              onChange={(e) => setProfitPct(e.target.value)}
              placeholder="درصد سود"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 pl-8 text-xs font-bold text-left text-emerald-300 tabular-nums focus:border-indigo-500 focus:outline-none"
            />
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">%</span>
          </div>
          <div className="relative">
            <input
              type="number"
              dir="ltr"
              min={0}
              step="50000"
              value={welcomeCredit}
              onChange={(e) => setWelcomeCredit(e.target.value)}
              placeholder="شارژ هدیه (تومان)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 pl-12 text-xs font-bold text-left text-amber-300 tabular-nums focus:border-indigo-500 focus:outline-none"
            />
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">هدیه ت</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="h-4 w-4 accent-indigo-600 rounded"
            />
            <span>گروه پیش‌فرض برای همکاران فروش بدون گروه</span>
          </label>
          <span className="text-slate-400 tabular-nums">
            مثال: {sampleBase.toLocaleString()} ت ← <strong className="text-emerald-300">{sampleFinal.toLocaleString()} ت</strong>
          </span>
        </div>

        {/* Optional Per-Type & Per-Panel Profit Rate Overrides */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowRatesMatrix((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-bold text-indigo-300 hover:bg-slate-800/60 transition"
          >
            <span>ضریب سود اختصاصی بر اساس نوع پنل و پنل خاص (اختیاری)</span>
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showRatesMatrix ? 'rotate-180' : ''}`} />
          </button>
          {showRatesMatrix && (
            <div className="border-t border-slate-800 p-3 space-y-3 text-[11px]">
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-bold text-slate-400">درصد سود بر اساس نوع پنل (خالی = نرخ پایه گروه):</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PANEL_TYPES.map((pt) => {
                    const key = `type:${pt.key}`;
                    return (
                      <div key={key} className="space-y-1">
                        <label className="block text-[10px] text-slate-400">{pt.label}</label>
                        <input
                          type="number"
                          dir="ltr"
                          min={0}
                          max={200}
                          step="0.5"
                          placeholder={`${pctNum}%`}
                          value={panelRatesPct[key] ?? ''}
                          onChange={(e) => setPanelRatesPct((prev) => ({ ...prev, [key]: e.target.value }))}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-left text-xs font-bold text-emerald-300 tabular-nums focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {panels.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-bold text-slate-400">درصد سود اختصاصی برای هر پنل تامین‌کننده (اولویت بالاتر):</div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {panels.map((p) => {
                      const pKey = `panel:${p.id}`;
                      const tKey = `type:${p.panel_type}`;
                      const effPct =
                        panelRatesPct[pKey]?.trim() !== '' && panelRatesPct[pKey] !== undefined
                          ? Number(panelRatesPct[pKey]) || 0
                          : panelRatesPct[tKey]?.trim() !== '' && panelRatesPct[tKey] !== undefined
                            ? Number(panelRatesPct[tKey]) || 0
                            : pctNum;
                      const finalPrice = Math.round((p.price_per_gb || 0) * (1 + effPct / 100));
                      return (
                        <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-white truncate">{p.name}</div>
                            <div className="text-[10px] text-slate-400 tabular-nums">
                              پایه {Math.round(p.price_per_gb).toLocaleString()} ت ←{' '}
                              <span className="text-emerald-300 font-bold">{finalPrice.toLocaleString()} ت</span>
                            </div>
                          </div>
                          <input
                            type="number"
                            dir="ltr"
                            min={0}
                            max={200}
                            step="0.5"
                            placeholder={`${effPct}%`}
                            value={panelRatesPct[pKey] ?? ''}
                            onChange={(e) => setPanelRatesPct((prev) => ({ ...prev, [pKey]: e.target.value }))}
                            className="w-16 shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-left text-xs font-bold text-amber-300 tabular-nums focus:border-indigo-500 focus:outline-none"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="mp-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{saving ? 'در حال ذخیره...' : editingId ? 'ذخیره تغییرات گروه' : 'ساخت گروه جدید'}</span>
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              انصراف
            </button>
          )}
        </div>
      </form>

      {/* Groups List */}
      <div className="grid gap-2 sm:grid-cols-2">
        {groups.map((g) => (
          <div
            key={g.id}
            className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-white truncate">{g.name}</span>
                {g.is_default && (
                  <span className="rounded-md bg-indigo-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-300">
                    پیش‌فرض
                  </span>
                )}
                <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-300 tabular-nums">
                  +{(g.profit_rate * 100).toFixed(1).replace(/\.0$/, '')}٪ سود
                </span>
                {(g.welcome_credit || 0) > 0 && (
                  <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-300 tabular-nums">
                    هدیه {Math.round(g.welcome_credit).toLocaleString()} ت
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[10.5px] text-slate-400 truncate">
                {g.description || `${g.members_count} همکار فروش`}
                {g.description ? ` • ${g.members_count} همکار فروش` : ''}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => startEdit(g)}
                className="rounded-lg p-1.5 text-sky-300 hover:bg-sky-500/15"
                title="ویرایش گروه"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleDelete(g.id)}
                className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
                title="حذف گروه"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
        {groups.length === 0 && (
          <p className="sm:col-span-2 text-center text-xs text-slate-500 py-2">
            هنوز گروهی برای همکاران فروش ساخته نشده است.
          </p>
        )}
      </div>

      {/* Assign Reseller Accounts to Groups */}
      {resellerAccounts.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-slate-800">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
            <Users className="h-3.5 w-3.5 text-indigo-300" />
            <span>تخصیص همکاران فروش به گروه</span>
          </div>
          <div className="space-y-1.5">
            {resellerAccounts.map((acc) => (
              <div
                key={acc.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{acc.name}</div>
                  <div dir="ltr" className="text-[10px] text-slate-400 truncate text-right">{acc.email}</div>
                </div>
                <select
                  value={acc.reseller_group_id || ''}
                  onChange={(e) => handleAssign(acc.id, e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white shrink-0"
                >
                  <option value="">بدون گروه (پیش‌فرض)</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} (+{(g.profit_rate * 100).toFixed(1).replace(/\.0$/, '')}٪)
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
