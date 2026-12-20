import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  RotateCcw,
  Save,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Info,
  Sparkles,
} from 'lucide-react';
import { api, ResellerHostItem } from '../api/client';

interface Props {
  onNotify: (type: 'ok' | 'err', msg: string) => void;
}

export default function MyHosts({ onNotify }: Props) {
  const [hosts, setHosts] = useState<ResellerHostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [panelFilter, setPanelFilter] = useState<string>('all');

  const loadHosts = async () => {
    setLoading(true);
    try {
      const list = await api.listResellerHosts();
      setHosts(list);
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در دریافت لیست هاست‌ها');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHosts();
  }, []);

  const panelNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const h of hosts) m.set(h.panel_id, h.panel_name);
    return Array.from(m.entries());
  }, [hosts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hosts
      .map((h, idx) => ({ ...h, _idx: idx }))
      .filter((h) => {
        if (panelFilter !== 'all' && h.panel_id !== panelFilter) return false;
        if (!q) return true;
        return (
          h.custom_remark.toLowerCase().includes(q) ||
          h.original_remark.toLowerCase().includes(q) ||
          h.panel_name.toLowerCase().includes(q) ||
          h.address.toLowerCase().includes(q)
        );
      });
  }, [hosts, search, panelFilter]);

  const updateAt = (idx: number, patch: Partial<ResellerHostItem>) => {
    setHosts((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= hosts.length) return;
    setHosts((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy.map((h, i) => ({ ...h, sort_order: i }));
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = hosts.map((h, i) => ({ ...h, sort_order: i }));
      await api.saveResellerHosts(payload);
      onNotify('ok', 'نام، وضعیت و ترتیب هاست‌های شما ذخیره شد و در لینک‌های ساب اعمال می‌شود.');
      loadHosts();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره هاست‌ها');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    try {
      await api.resetResellerHosts();
      onNotify('ok', 'تنظیمات هاست‌ها به حالت پیش‌فرض تامین‌کنندگان بازگشت.');
      loadHosts();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در بازنشانی');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header matching PasarGuard My Hosts */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-extrabold text-white">هاست‌های من</h2>
            <Info className="h-4 w-4 text-slate-400" />
          </div>
          <p className="text-xs font-light text-slate-300">
            نام، ترتیب و وضعیت فعال/غیرفعال سرورها را برای حساب خودتان تغییر دهید. این تغییرات فقط برای کاربران شما در لینک اشتراک اعمال می‌شوند.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-400">
            <span className="flex items-center gap-1 text-indigo-300">
              <Sparkles className="h-3.5 w-3.5" /> متغیرهای قابل استفاده در نام:
            </span>
            <code dir="ltr" className="rounded bg-slate-950 px-2 py-0.5 text-sky-300">{'{USERNAME}'}</code>
            <code dir="ltr" className="rounded bg-slate-950 px-2 py-0.5 text-emerald-300">{'{DATA_LEFT}'}</code>
            <code dir="ltr" className="rounded bg-slate-950 px-2 py-0.5 text-amber-300">{'{DAYS_LEFT}'}</code>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" /> بازنشانی پیش‌فرض
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-500" />
          <input
            placeholder="جستجوی هاست‌ها..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pr-9 pl-3 text-xs"
          />
        </div>
        <select
          value={panelFilter}
          onChange={(e) => setPanelFilter(e.target.value)}
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium"
        >
          <option value="all">همه پنل‌ها ({hosts.length})</option>
          {panelNames.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
      </div>

      {/* 2-Column Host Cards Grid (PasarGuard-style + Ping & Panel badge) */}
      {loading ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center text-xs text-slate-400">
          در حال دریافت لیست کانفیگ‌ها...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center text-xs text-slate-400">
          هاستی یافت نشد.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((h) => (
            <div
              key={`${h.panel_id}|${h.original_remark}|${h._idx}`}
              className={`space-y-3 rounded-2xl border p-4 transition ${
                h.is_enabled
                  ? 'border-slate-800 bg-slate-900/70'
                  : 'border-slate-800/50 bg-slate-950/50 opacity-60'
              }`}
            >
              <div className="flex items-center gap-2">
                <input
                  dir="ltr"
                  value={h.custom_remark}
                  onChange={(e) => updateAt(h._idx, { custom_remark: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Toggle switch */}
                  <button
                    type="button"
                    onClick={() => updateAt(h._idx, { is_enabled: !h.is_enabled })}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
                      h.is_enabled ? 'bg-indigo-600' : 'bg-slate-700'
                    }`}
                    title={h.is_enabled ? 'فعال در ساب' : 'غیرفعال'}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                        h.is_enabled ? '-translate-x-1' : '-translate-x-4.5'
                      }`}
                    />
                  </button>

                  <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                    {h.panel_name}
                  </span>
                  <span dir="ltr" className="rounded bg-slate-950 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                    {h.protocol}
                  </span>
                  <span dir="ltr" className="tabular-nums text-[10px] text-emerald-400">
                    {h.latency_ms > 0 ? `${h.latency_ms} ms` : 'Timeout'}
                  </span>
                </div>

                {/* Reorder buttons */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveItem(h._idx, -1)}
                    disabled={h._idx === 0}
                    className="rounded-lg border border-slate-700 bg-slate-950 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                    title="انتقال به بالا"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(h._idx, 1)}
                    disabled={h._idx === hosts.length - 1}
                    className="rounded-lg border border-slate-700 bg-slate-950 p-1.5 text-slate-300 hover:bg-slate-800 disabled:opacity-30"
                    title="انتقال به پایین"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-1 text-slate-600">
                    <GripVertical className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
