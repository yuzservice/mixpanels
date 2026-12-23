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
  ArrowUp,
  ArrowDown,
  ChevronDown,
  X,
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

  const groupScopedHosts = useMemo(() => {
    if (!activeGroup) return hosts;
    const allowed = new Set(activeGroup.panel_ids || []);
    return hosts.filter((h) => allowed.has(h.panel_id));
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
        if (activeGroup && !(activeGroup.panel_ids || []).includes(h.panel_id)) return false;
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
      onNotify('ok', 'تنظیمات هاست‌ها به حالت پیش‌فرض تامین‌کنندگان بازگشت.');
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
    <div className="space-y-3">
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
                  await api.saveResellerSettings({ ...cur, sub_title: subTitle.trim() }).catch(() => {});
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

      {/* 3 Compact Summary KPI Cards */}
      <div className="grid grid-cols-3 gap-2.5 mp-stagger">
        <div className="rounded-2xl p-3 bg-gradient-to-br from-emerald-50/90 to-white dark:from-emerald-950/50 dark:to-slate-900 border border-emerald-100/90 dark:border-emerald-500/30 shadow-xs flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-emerald-100/80 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
              <Zap className="h-4 w-4 mp-float" />
            </div>
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          </div>
          <div>
            <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-300 leading-none tabular-nums">
              {toFaDigits(enabledCount)} / {toFaDigits(groupScopedHosts.length)}
            </div>
            <div className="text-[10px] font-semibold text-emerald-600/80 dark:text-emerald-300/80 mt-1">لینک‌های روشن</div>
          </div>
        </div>

        <div className="rounded-2xl p-3 bg-gradient-to-br from-indigo-50/90 to-white dark:from-indigo-950/50 dark:to-slate-900 border border-indigo-100/90 dark:border-indigo-500/30 shadow-xs flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-indigo-100/80 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
              <Tag className="h-4 w-4 mp-float" />
            </div>
            <span className="text-[9px] font-bold text-indigo-400">Title</span>
          </div>
          <div>
            <div className="text-xs font-extrabold text-indigo-700 dark:text-indigo-300 leading-tight truncate">
              {subTitle.trim() || '—'}
            </div>
            <div className="text-[10px] font-semibold text-indigo-600/80 dark:text-indigo-300/80 mt-1">عنوان ساب</div>
          </div>
        </div>

        <div className="rounded-2xl p-3 bg-gradient-to-br from-slate-50 to-white dark:from-slate-800/80 dark:to-slate-900 border border-slate-200/80 dark:border-slate-700/70 shadow-xs flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-indigo-500/20 text-white dark:text-indigo-300 flex items-center justify-center">
              <Layers className="h-4 w-4 mp-float" />
            </div>
            <span className="text-[9px] font-bold text-slate-400 tabular-nums">
              {toFaDigits(panelNames.length)} پنل
            </span>
          </div>
          <div>
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 leading-tight truncate">
              {activeGroup ? activeGroup.name : 'همه پنل‌ها'}
            </div>
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-1">گروه فعال</div>
          </div>
        </div>
      </div>

      {/* Compact Sub Title + Variable Chips + Refresh/Reset */}
      <div className="soft-card mp-stagger rounded-[22px] p-3 space-y-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">عنوان ساب:</span>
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
            className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1 text-[10px]" dir="ltr">
            <button
              type="button"
              onClick={() => copyVar('{USERNAME}')}
              className="rounded-lg bg-sky-50 dark:bg-sky-500/15 hover:bg-sky-100 border border-sky-200/70 dark:border-sky-500/30 px-1.5 py-0.5 font-mono font-bold text-sky-700 dark:text-sky-300 transition"
            >
              {'{USERNAME}'}
            </button>
            <button
              type="button"
              onClick={() => copyVar('{DATA_LEFT}')}
              className="rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 border border-emerald-200/70 dark:border-emerald-500/30 px-1.5 py-0.5 font-mono font-bold text-emerald-700 dark:text-emerald-300 transition"
            >
              {'{DATA_LEFT}'}
            </button>
            <button
              type="button"
              onClick={() => copyVar('{DAYS_LEFT}')}
              className="rounded-lg bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 border border-amber-200/70 dark:border-amber-500/30 px-1.5 py-0.5 font-mono font-bold text-amber-700 dark:text-amber-300 transition"
            >
              {'{DAYS_LEFT}'}
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={refreshing}
              onClick={handleRefreshConfigs}
              className="inline-flex items-center gap-1 rounded-xl bg-sky-50 dark:bg-sky-500/15 hover:bg-sky-100 border border-sky-200/80 dark:border-sky-500/30 px-2.5 py-1 text-[10.5px] font-bold text-sky-700 dark:text-sky-300 transition active:scale-95 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? '...' : 'بروزرسانی'}</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 px-2.5 py-1 text-[10.5px] font-bold text-slate-600 dark:text-slate-300 transition active:scale-95"
            >
              <RotateCcw className="h-3 w-3" />
              <span>بازنشانی</span>
            </button>
          </div>
        </div>
      </div>

      {/* Pro Search + Status & Panel Filter + Group Pills */}
      <div className="soft-card mp-stagger rounded-[22px] p-2.5 space-y-2">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute right-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              placeholder="جستجوی کانفیگ یا پنل..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-200/80 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 py-1.5 pr-8 pl-7 text-xs focus:border-indigo-500 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute left-2 top-1.5 text-slate-400 hover:text-slate-600 p-0.5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="relative shrink-0">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'on' | 'off')}
              className="appearance-none h-8 rounded-xl border border-indigo-200/80 dark:border-slate-700 bg-indigo-50/70 dark:bg-slate-900 pr-2.5 pl-6 text-[11px] font-bold text-indigo-700 dark:text-slate-200 focus:border-indigo-500 focus:outline-none cursor-pointer"
            >
              <option value="all">همه</option>
              <option value="on">روشن</option>
              <option value="off">خاموش</option>
            </select>
            <ChevronDown className="pointer-events-none absolute left-1.5 top-2.5 h-3.5 w-3.5 text-indigo-500 dark:text-slate-400" />
          </div>
          <div className="relative shrink-0">
            <select
              value={panelFilter}
              onChange={(e) => setPanelFilter(e.target.value)}
              className="appearance-none h-8 max-w-[125px] rounded-xl border border-indigo-200/80 dark:border-slate-700 bg-indigo-50/70 dark:bg-slate-900 pr-2.5 pl-6 text-[11px] font-bold text-indigo-700 dark:text-slate-200 focus:border-indigo-500 focus:outline-none truncate cursor-pointer"
            >
              <option value="all">همه پنل‌ها</option>
              {panelNames.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute left-1.5 top-2.5 h-3.5 w-3.5 text-indigo-500 dark:text-slate-400" />
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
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
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-bold transition active:scale-95 ${
                  active
                    ? 'mp-btn-primary text-white shadow-xs'
                    : 'bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: active ? '#fff' : pg.color }} />
                <span>{pg.name}</span>
                <span className="opacity-75 tabular-nums">({toFaDigits(pg.panel_ids.length)})</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setSelectedGroupId('all');
              setPanelFilter('all');
            }}
            className={`shrink-0 rounded-xl px-2.5 py-1 text-[11px] font-bold transition active:scale-95 ${
              selectedGroupId === 'all'
                ? 'mp-btn-primary text-white shadow-xs'
                : 'bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
            }`}
          >
            همه ({toFaDigits(hosts.length)})
          </button>
        </div>
      </div>

      {/* Apple-Style Unified Compact Configs List */}
      {loading ? (
        <div className="soft-card rounded-2xl p-8 text-center text-xs text-slate-400">
          در حال دریافت لیست کانفیگ‌ها...
        </div>
      ) : filtered.length === 0 ? (
        <div className="soft-card space-y-3 rounded-2xl p-8 text-center text-xs text-slate-400">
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
        <div className="soft-card mp-stagger rounded-[24px] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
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
              className={`px-3 py-2.5 transition ${
                dragOverPos === fPos
                  ? 'bg-indigo-50/80 dark:bg-indigo-950/40 ring-1 ring-inset ring-indigo-500/40'
                  : h.is_enabled
                    ? 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                    : 'opacity-55 bg-slate-50/50 dark:bg-slate-950/40'
              } ${dragPos === fPos ? 'opacity-40 scale-[0.99]' : ''}`}
            >
              <div className="flex items-center gap-1.5">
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
                  className="flex-1 min-w-0 rounded-lg border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-indigo-500 bg-[#F8FAFC] dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-900 px-2.5 py-1 text-[11.5px] font-semibold text-slate-800 dark:text-slate-100 focus:outline-none transition"
                />
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={fPos === 0}
                    onClick={() => reorderFiltered(fPos, fPos - 1)}
                    title="انتقال به بالا"
                    className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-500/20 text-slate-500 dark:text-slate-300 hover:text-indigo-600 flex items-center justify-center disabled:opacity-30 transition"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={fPos === filtered.length - 1}
                    onClick={() => reorderFiltered(fPos, fPos + 1)}
                    title="انتقال به پایین"
                    className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-500/20 text-slate-500 dark:text-slate-300 hover:text-indigo-600 flex items-center justify-center disabled:opacity-30 transition"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 mt-1.5 pr-6">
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
  );
}
