import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  RotateCcw,
  Save,
  GripVertical,
  RefreshCw,
  Zap,
  Tag,
  Layers,
  ChevronDown,
  X,
  Plus,
  Trash2,
  Info,
} from 'lucide-react';
import { api, PanelGroup, ResellerHostItem } from '../api/client';
import { SectionHeaderWithTutorial } from './SectionTutorialModal';

interface Props {
  panelGroups: PanelGroup[];
  onNotify: (type: 'ok' | 'err', msg: string) => void;
}

function toFaDigits(val: number | string): string {
  return String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

export default function MyHosts({ panelGroups, onNotify }: Props) {
  const [hosts, setHosts] = useState<ResellerHostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'on' | 'off'>('all');
  const [selectedGroupId, setSelectedGroupId] = useState<string>(() =>
    panelGroups.length > 0 ? panelGroups[0].id : 'all',
  );
  const [panelFilter, setPanelFilter] = useState<string>('all');
  const [subTitle, setSubTitle] = useState<string>(() => localStorage.getItem('mixpanels_sub_title') || 'MixShop VIP');
  const [customInfoConfigs, setCustomInfoConfigs] = useState<
    { id: string; remark: string; is_enabled: boolean; position: 'top' | 'bottom' }[]
  >([]);
  const [dragPos, setDragPos] = useState<number | null>(null);
  const [dragOverPos, setDragOverPos] = useState<number | null>(null);

  useEffect(() => {
    if (selectedGroupId !== 'all' && !panelGroups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId(panelGroups.length > 0 ? panelGroups[0].id : 'all');
    }
  }, [panelGroups, selectedGroupId]);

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
    api.getResellerSettings()
      .then((rs) => {
        if (rs && typeof rs.sub_title === 'string' && rs.sub_title.trim()) {
          setSubTitle(rs.sub_title);
        }
        if (rs && Array.isArray(rs.custom_info_configs)) {
          setCustomInfoConfigs(rs.custom_info_configs);
        }
      })
      .catch(() => {});
  }, []);

  const handleRefreshConfigs = async () => {
    setRefreshing(true);
    try {
      const list = await api.refreshResellerHosts();
      setHosts(list);
      onNotify('ok', 'لیست کانفیگ‌ها و پینگ هاست‌ها بروزرسانی شد.');
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در بروزرسانی کانفیگ‌ها');
    } finally {
      setRefreshing(false);
    }
  };

  const activeGroup = useMemo(
    () => panelGroups.find((g) => g.id === selectedGroupId) || null,
    [panelGroups, selectedGroupId],
  );

  const matchesGroupConfigFilter = (pg: PanelGroup | null, panelId: string, originalRemark: string): boolean => {
    if (!pg || !pg.config_filters) return true;
    const list = pg.config_filters[panelId];
    if (!list || list.length === 0) return true;
    const r = originalRemark.trim();
    if (!r) return false;
    if (list.some((x) => x.trim() === r)) return true;
    // Match 3x-ui per-user remark prefix (e.g. "🇩🇪 المان-userA" vs "🇩🇪 المان-userB")
    const dash = r.lastIndexOf('-');
    if (dash > 0 && !/\s/.test(r.slice(dash + 1))) {
      const pref = r.slice(0, dash + 1);
      if (list.some((x) => x.trim().startsWith(pref))) return true;
    }
    return false;
  };

  const groupScopedHosts = useMemo(() => {
    if (!activeGroup) return hosts;
    const allowed = new Set(activeGroup.panel_ids || []);
    return hosts.filter(
      (h) => allowed.has(h.panel_id) && matchesGroupConfigFilter(activeGroup, h.panel_id, h.original_remark),
    );
  }, [hosts, activeGroup]);

  const panelNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const h of groupScopedHosts) m.set(h.panel_id, h.panel_name);
    return Array.from(m.entries());
  }, [groupScopedHosts]);

  const enabledCount = useMemo(
    () => groupScopedHosts.filter((h) => h.is_enabled).length,
    [groupScopedHosts],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hosts
      .map((h, idx) => ({ ...h, _idx: idx }))
      .filter((h) => {
        if (activeGroup) {
          if (!(activeGroup.panel_ids || []).includes(h.panel_id)) return false;
          if (!matchesGroupConfigFilter(activeGroup, h.panel_id, h.original_remark)) return false;
        }
        if (panelFilter !== 'all' && h.panel_id !== panelFilter) return false;
        if (statusFilter === 'on' && !h.is_enabled) return false;
        if (statusFilter === 'off' && h.is_enabled) return false;
        if (!q) return true;
        return (
          h.custom_remark.toLowerCase().includes(q) ||
          h.original_remark.toLowerCase().includes(q) ||
          h.panel_name.toLowerCase().includes(q) ||
          h.address.toLowerCase().includes(q)
        );
      });
  }, [hosts, activeGroup, search, panelFilter, statusFilter]);

  const updateAt = (idx: number, patch: Partial<ResellerHostItem>) => {
    setHosts((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const reorderFiltered = (fromPos: number, toPos: number) => {
    if (fromPos === toPos || fromPos < 0 || toPos < 0 || fromPos >= filtered.length || toPos >= filtered.length) return;
    const fromIdx = filtered[fromPos]._idx;
    const toIdx = filtered[toPos]._idx;
    setHosts((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy.map((h, i) => ({ ...h, sort_order: i }));
    });
  };

  // Mobile + Desktop touch-friendly drag-and-drop via Pointer Events
  useEffect(() => {
    if (dragPos === null) return;
    const handlePointerMove = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-link-pos]') as HTMLElement | null;
      if (el) {
        const pos = Number(el.dataset.linkPos);
        if (!Number.isNaN(pos)) setDragOverPos(pos);
      }
    };
    const handlePointerUp = () => {
      if (dragPos !== null && dragOverPos !== null && dragPos !== dragOverPos) {
        reorderFiltered(dragPos, dragOverPos);
      }
      setDragPos(null);
      setDragOverPos(null);
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [dragPos, dragOverPos, filtered]);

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
      onNotify('ok', 'تنظیمات و ترتیب کانفیگ‌ها به حالت پیش‌فرض ادمین بازگشت.');
      loadHosts();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در بازنشانی');
    }
  };

  const copyVar = (v: string) => {
    navigator.clipboard?.writeText(v).catch(() => {});
    onNotify('ok', `متغیر ${v} کپی شد`);
  };

  return (
    <div className="space-y-3 lg:space-y-4 lg:max-w-none">
      <SectionHeaderWithTutorial
        title="ویرایش لینک‌ها"
        intro="تنظیم عنوان ساب، ترتیب نمایش و نام کانفیگ‌های داخل اشتراک مشتریان."
        sectionKey="configs"
        rightSlot={
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              try {
                localStorage.setItem('mixpanels_sub_title', subTitle.trim());
                const cur = await api.getResellerSettings().catch(() => null);
                if (cur) {
                  await api.saveResellerSettings({
                    ...cur,
                    sub_title: subTitle.trim(),
                    custom_info_configs: customInfoConfigs,
                  }).catch(() => {});
                }
              } catch {
                // ignore
              }
              handleSave();
            }}
            className="mp-btn-primary flex items-center gap-1 rounded-2xl px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? '...' : 'ذخیره'}
          </button>
        }
      />

      {/* TOP ROW: 3 Compact Summary KPI Cards */}
      <div className="grid grid-cols-3 gap-2.5 lg:gap-4 mp-stagger">
        <div className="rounded-2xl p-3 lg:p-4 bg-gradient-to-br from-emerald-50/90 to-white dark:from-emerald-950/50 dark:to-slate-900 border border-emerald-100/90 dark:border-emerald-500/30 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between lg:order-2">
            <div className="w-8 h-8 lg:w-10 lg:h-10 rounded-xl lg:rounded-2xl bg-emerald-100/80 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
              <Zap className="h-4 w-4 lg:h-5 lg:w-5 mp-float" />
            </div>
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse lg:hidden" />
          </div>
          <div className="lg:order-1">
            <div className="text-[10px] lg:text-[11px] font-semibold text-emerald-600/80 dark:text-emerald-300/80">لینک‌های روشن</div>
            <div className="text-base lg:text-xl font-black text-emerald-700 dark:text-emerald-300 leading-none tabular-nums mt-1">
              {toFaDigits(enabledCount)} / {toFaDigits(groupScopedHosts.length)}
            </div>
          </div>
        </div>

        <div className="rounded-2xl p-3 lg:p-4 bg-gradient-to-br from-indigo-50/90 to-white dark:from-indigo-950/50 dark:to-slate-900 border border-indigo-100/90 dark:border-indigo-500/30 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between lg:order-2 shrink-0">
            <div className="w-8 h-8 lg:w-10 lg:h-10 rounded-xl lg:rounded-2xl bg-indigo-100/80 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
              <Tag className="h-4 w-4 lg:h-5 lg:w-5 mp-float" />
            </div>
            <span className="text-[9px] font-bold text-indigo-400 lg:hidden">Title</span>
          </div>
          <div className="min-w-0 lg:order-1">
            <div className="text-[10px] lg:text-[11px] font-semibold text-indigo-600/80 dark:text-indigo-300/80">عنوان ساب فعلی</div>
            <div className="text-xs lg:text-sm font-black text-indigo-700 dark:text-indigo-300 leading-tight truncate mt-1">
              {subTitle.trim() || '—'}
            </div>
          </div>
        </div>

        <div className="rounded-2xl p-3 lg:p-4 bg-gradient-to-br from-slate-50 to-white dark:from-slate-800/80 dark:to-slate-900 border border-slate-200/80 dark:border-slate-700/70 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between lg:order-2 shrink-0">
            <div className="w-8 h-8 lg:w-10 lg:h-10 rounded-xl lg:rounded-2xl bg-slate-900 dark:bg-indigo-500/20 text-white dark:text-indigo-300 flex items-center justify-center">
              <Layers className="h-4 w-4 lg:h-5 lg:w-5 mp-float" />
            </div>
            <span className="text-[9px] font-bold text-slate-400 tabular-nums lg:hidden">
              {toFaDigits(panelNames.length)} پنل
            </span>
          </div>
          <div className="min-w-0 lg:order-1">
            <div className="text-[10px] lg:text-[11px] font-semibold text-slate-500 dark:text-slate-400">گروه فعال</div>
            <div className="text-xs lg:text-sm font-black text-slate-800 dark:text-slate-100 leading-tight truncate mt-1">
              {activeGroup ? activeGroup.name : 'همه پنل‌ها'}{' '}
              <span className="hidden lg:inline text-xs font-bold text-slate-400 tabular-nums">
                ({toFaDigits(panelNames.length)} پنل)
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-3 lg:grid lg:grid-cols-12 lg:gap-5 lg:space-y-0 lg:items-start">
      {/* RIGHT COLUMN (4 cols, sticky): Sub Title + Groups + Bulk Actions */}
      <div className="space-y-3 lg:col-span-4 lg:sticky lg:top-20">
      {/* Compact Sub Title + Variable Chips + Refresh/Reset */}
      <div className="soft-card mp-stagger rounded-[22px] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold text-slate-900 dark:text-white">عنوان ساب مشتریان</span>
          <span className="text-[10px] font-bold text-indigo-500">نمایش در کلاینت</span>
        </div>
        <input
          type="text"
          value={subTitle}
          onChange={(e) => {
            setSubTitle(e.target.value);
            try {
              localStorage.setItem('mixpanels_sub_title', e.target.value);
            } catch {
              // ignore
            }
          }}
          placeholder="نام نمایشی در اپلیکیشن مشتری"
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
        />
        <div className="flex flex-wrap items-center gap-1 text-[10px]" dir="ltr">
          <button
            type="button"
            onClick={() => copyVar('{USERNAME}')}
            className="rounded-lg bg-sky-50 dark:bg-sky-500/15 hover:bg-sky-100 border border-sky-200/70 dark:border-sky-500/30 px-2 py-0.5 font-mono font-bold text-sky-700 dark:text-sky-300 transition"
          >
            {'{USERNAME}'}
          </button>
          <button
            type="button"
            onClick={() => copyVar('{DATA_LEFT}')}
            className="rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 border border-emerald-200/70 dark:border-emerald-500/30 px-2 py-0.5 font-mono font-bold text-emerald-700 dark:text-emerald-300 transition"
          >
            {'{DATA_LEFT}'}
          </button>
          <button
            type="button"
            onClick={() => copyVar('{DAYS_LEFT}')}
            className="rounded-lg bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 border border-amber-200/70 dark:border-amber-500/30 px-2 py-0.5 font-mono font-bold text-amber-700 dark:text-amber-300 transition"
          >
            {'{DAYS_LEFT}'}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefreshConfigs}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-50 dark:bg-sky-500/15 hover:bg-sky-100 border border-sky-200/80 dark:border-sky-500/30 py-2 text-[11px] font-bold text-sky-700 dark:text-sky-300 transition active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? '...' : 'بروزرسانی کانفیگ‌ها'}</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 py-2 text-[11px] font-bold text-slate-600 dark:text-slate-300 transition active:scale-95"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>بازنشانی</span>
          </button>
        </div>
      </div>

      {/* Supplier Groups Selector */}
      <div className="soft-card mp-stagger rounded-[22px] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">گروه‌های تامین‌کننده</h3>
          <span className="text-[10.5px] font-bold text-slate-400 tabular-nums">{toFaDigits(panelGroups.length)} گروه</span>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:flex-col lg:items-stretch lg:overflow-visible lg:pb-0 lg:gap-2">
          {panelGroups.map((pg) => {
            const active = selectedGroupId === pg.id;
            return (
              <button
                key={pg.id}
                type="button"
                onClick={() => {
                  setSelectedGroupId(pg.id);
                  setPanelFilter('all');
                }}
                className={`shrink-0 inline-flex lg:w-full items-center justify-between gap-2 rounded-xl lg:rounded-2xl px-3 py-1.5 lg:py-2.5 text-[11px] lg:text-xs font-bold transition active:scale-95 ${
                  active
                    ? 'mp-btn-primary text-white shadow-xs'
                    : 'bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: active ? '#fff' : pg.color }} />
                  <span className="truncate">{pg.name}</span>
                </span>
                <span className="opacity-80 tabular-nums shrink-0 text-[10.5px]">
                  {toFaDigits(pg.panel_ids.length)} پنل
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setSelectedGroupId('all');
              setPanelFilter('all');
            }}
            className={`shrink-0 inline-flex lg:w-full items-center justify-between gap-2 rounded-xl lg:rounded-2xl px-3 py-1.5 lg:py-2.5 text-[11px] lg:text-xs font-bold transition active:scale-95 ${
              selectedGroupId === 'all'
                ? 'mp-btn-primary text-white shadow-xs'
                : 'bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
            }`}
          >
            <span>همه پنل‌ها</span>
            <span className="opacity-80 tabular-nums text-[10.5px]">{toFaDigits(hosts.length)} کانفیگ</span>
          </button>
        </div>
      </div>

      {/* Bulk Quick Actions (Desktop) */}
      {filtered.length > 0 && (
        <div className="hidden lg:block soft-card mp-stagger rounded-[22px] p-3.5 space-y-2.5">
          <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">عملیات سریع روی لیست</h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                const idxSet = new Set(filtered.map((f) => f._idx));
                setHosts((prev) => prev.map((item, idx) => (idxSet.has(idx) ? { ...item, is_enabled: true } : item)));
              }}
              className="rounded-xl bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 border border-emerald-200/80 dark:border-emerald-500/30 py-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 transition"
            >
              روشن کردن همه
            </button>
            <button
              type="button"
              onClick={() => {
                const idxSet = new Set(filtered.map((f) => f._idx));
                setHosts((prev) => prev.map((item, idx) => (idxSet.has(idx) ? { ...item, is_enabled: false } : item)));
              }}
              className="rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 py-2 text-[11px] font-bold text-slate-600 dark:text-slate-300 transition"
            >
              خاموش کردن همه
            </button>
          </div>
        </div>
      )}
      </div>

      {/* LEFT COLUMN (8 cols): Integrated Filter Header + Configs List */}
      <div className="lg:col-span-8 soft-card mp-stagger rounded-[24px] overflow-hidden">
        <div className="p-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              placeholder="جستجوی کانفیگ یا پنل..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-8.5 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 pr-8 pl-7 text-xs focus:border-indigo-500 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute left-2 top-2 text-slate-400 hover:text-slate-600 p-0.5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="relative shrink-0">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'on' | 'off')}
              className="appearance-none h-8.5 rounded-xl border border-indigo-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 pr-2.5 pl-6 text-[11px] font-bold text-indigo-700 dark:text-slate-200 focus:border-indigo-500 focus:outline-none cursor-pointer"
            >
              <option value="all">همه وضعیت‌ها</option>
              <option value="on">فقط روشن</option>
              <option value="off">فقط خاموش</option>
            </select>
            <ChevronDown className="pointer-events-none absolute left-1.5 top-2.5 h-3.5 w-3.5 text-indigo-500 dark:text-slate-400" />
          </div>
          <div className="relative shrink-0">
            <select
              value={panelFilter}
              onChange={(e) => setPanelFilter(e.target.value)}
              className="appearance-none h-8.5 max-w-[140px] rounded-xl border border-indigo-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 pr-2.5 pl-6 text-[11px] font-bold text-indigo-700 dark:text-slate-200 focus:border-indigo-500 focus:outline-none truncate cursor-pointer"
            >
              <option value="all">همه پنل‌ها</option>
              {panelNames.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute left-1.5 top-2.5 h-3.5 w-3.5 text-indigo-500 dark:text-slate-400" />
          </div>
          <button
            type="button"
            onClick={() =>
              setCustomInfoConfigs((prev) => [
                {
                  id: `info_${Date.now()}`,
                  remark: '👤 {USERNAME} • 📊 {DATA_LEFT} • ⏳ {DAYS_LEFT} روز',
                  is_enabled: true,
                  position: 'top',
                },
                ...prev,
              ])
            }
            className="inline-flex items-center gap-1 h-8.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3 text-[11px] font-extrabold text-white shadow-xs transition active:scale-95 shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>افزودن کانفیگ اطلاعات و حجم</span>
          </button>
        </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-400">
          در حال دریافت لیست کانفیگ‌ها...
        </div>
      ) : filtered.length === 0 && customInfoConfigs.length === 0 ? (
        <div className="space-y-3 p-8 text-center text-xs text-slate-400">
          <p>کانفیگی مطابق فیلتر یا گروه انتخابی یافت نشد.</p>
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefreshConfigs}
            className="mp-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            دریافت فوری کانفیگ‌ها
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {customInfoConfigs.map((ci, idx) => (
            <div
              key={ci.id}
              className={`px-3 py-2.5 lg:flex lg:items-center lg:justify-between lg:gap-3 bg-indigo-50/35 dark:bg-indigo-950/20 transition ${
                ci.is_enabled ? '' : 'opacity-55'
              }`}
            >
              <div className="flex items-center gap-1.5 lg:flex-1 lg:min-w-0">
                <span className="shrink-0 text-indigo-400 p-0.5">
                  <Info className="h-4 w-4" />
                </span>
                <span className="shrink-0 rounded-md bg-indigo-100 dark:bg-indigo-500/20 px-1.5 py-0.5 text-[9.5px] font-extrabold text-indigo-700 dark:text-indigo-300">
                  اطلاعات
                </span>
                <input
                  dir="auto"
                  value={ci.remark}
                  onChange={(e) =>
                    setCustomInfoConfigs((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, remark: e.target.value } : item)),
                    )
                  }
                  placeholder="مثلاً: 👤 {USERNAME} • 📊 {DATA_LEFT} • ⏳ {DAYS_LEFT} روز"
                  className="flex-1 min-w-0 rounded-lg border border-indigo-200/70 dark:border-indigo-500/30 focus:border-indigo-500 bg-white dark:bg-slate-900 px-2.5 py-1 lg:py-1.5 text-[11.5px] lg:text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none transition"
                />
              </div>

              <div className="flex items-center justify-between gap-2 mt-1.5 pr-6 lg:mt-0 lg:pr-0 lg:shrink-0 lg:gap-2.5">
                <div className="flex items-center gap-1.5 text-[10px]">
                  <select
                    value={ci.position}
                    onChange={(e) =>
                      setCustomInfoConfigs((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, position: e.target.value as 'top' | 'bottom' } : item,
                        ),
                      )
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 font-bold text-slate-600 dark:text-slate-300"
                  >
                    <option value="top">بالای لیست</option>
                    <option value="bottom">پایین لیست</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setCustomInfoConfigs((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, is_enabled: !item.is_enabled } : item)),
                      )
                    }
                    className="inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <span className={`text-[10px] font-bold ${ci.is_enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                      {ci.is_enabled ? 'روشن' : 'خاموش'}
                    </span>
                    <span
                      dir="ltr"
                      className={`inline-flex h-4 w-8 items-center rounded-full p-0.5 transition ${
                        ci.is_enabled ? 'bg-emerald-500 justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                      }`}
                    >
                      <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomInfoConfigs((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 rounded-lg"
                    title="حذف"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
          {filtered.map((h, fPos) => (
            <div
              key={`${h.panel_id}|${h.original_remark}|${h._idx}`}
              data-link-pos={fPos}
              draggable
              onDragStart={() => setDragPos(fPos)}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverPos !== fPos) setDragOverPos(fPos);
              }}
              onDragLeave={() => {
                if (dragOverPos === fPos) setDragOverPos(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragPos !== null) reorderFiltered(dragPos, fPos);
                setDragPos(null);
                setDragOverPos(null);
              }}
              onDragEnd={() => {
                setDragPos(null);
                setDragOverPos(null);
              }}
              className={`px-3 py-2.5 lg:flex lg:items-center lg:justify-between lg:gap-3 transition ${
                dragOverPos === fPos
                  ? 'bg-indigo-50/80 dark:bg-indigo-950/40 ring-1 ring-inset ring-indigo-500/40'
                  : h.is_enabled
                    ? 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                    : 'opacity-55 bg-slate-50/50 dark:bg-slate-950/40'
              } ${dragPos === fPos ? 'opacity-40 scale-[0.99]' : ''}`}
            >
              <div className="flex items-center gap-1.5 lg:flex-1 lg:min-w-0">
                <span
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setDragPos(fPos);
                    setDragOverPos(fPos);
                  }}
                  title="بکشید و جابه‌جا کنید"
                  className="touch-none select-none cursor-grab active:cursor-grabbing text-slate-300 dark:text-slate-600 hover:text-indigo-500 p-0.5 shrink-0"
                >
                  <GripVertical className="h-4 w-4" />
                </span>
                <span className="shrink-0 rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-extrabold text-slate-600 dark:text-slate-300 tabular-nums">
                  #{toFaDigits(fPos + 1)}
                </span>
                <input
                  dir="ltr"
                  value={h.custom_remark}
                  onChange={(e) => updateAt(h._idx, { custom_remark: e.target.value })}
                  className="flex-1 min-w-0 rounded-lg border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-indigo-500 bg-[#F8FAFC] dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-900 px-2.5 py-1 lg:py-1.5 text-[11.5px] lg:text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none transition"
                />
              </div>

              <div className="flex items-center justify-between gap-2 mt-1.5 pr-6 lg:mt-0 lg:pr-0 lg:shrink-0 lg:gap-3">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                  <span className="rounded-md bg-indigo-50 dark:bg-indigo-500/15 px-1.5 py-0.5 font-bold text-indigo-700 dark:text-indigo-300">
                    {h.panel_name}
                  </span>
                  <span dir="ltr" className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 uppercase font-semibold text-slate-600 dark:text-slate-300">
                    {h.protocol}
                  </span>
                  <span dir="ltr" className={`inline-flex items-center gap-1 tabular-nums font-semibold ${h.latency_ms > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${h.latency_ms > 0 ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                    {h.latency_ms > 0 ? `${h.latency_ms} ms` : 'Timeout'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => updateAt(h._idx, { is_enabled: !h.is_enabled })}
                  className="inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  title={h.is_enabled ? 'روشن (نمایش در ساب)' : 'خاموش (مخفی)'}
                >
                  <span className={`text-[10px] font-bold ${h.is_enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                    {h.is_enabled ? 'روشن' : 'خاموش'}
                  </span>
                  <span
                    dir="ltr"
                    className={`inline-flex h-4 w-8 items-center rounded-full p-0.5 transition ${
                      h.is_enabled ? 'bg-emerald-500 justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                    }`}
                  >
                    <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
                  </span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      </div>
      </div>
    </div>
  );
}
