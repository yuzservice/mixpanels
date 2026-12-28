import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Save,
  GripVertical,
  ChevronDown,
  X,
} from 'lucide-react';
import { api, Panel, PanelGroup, ResellerHostItem } from '../api/client';

interface Props {
  panels?: Panel[];
  panelGroups: PanelGroup[];
  isSuperAdmin?: boolean;
  onNotify: (type: 'ok' | 'err', msg: string) => void;
}

function toFaDigits(val: number | string): string {
  return String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

function faSlash(val: number): string {
  return toFaDigits(Math.round(val).toLocaleString('en-US')).replace(/,/g, '/');
}

export default function MyHosts({ panels = [], panelGroups, isSuperAdmin = false, onNotify }: Props) {
  const [hosts, setHosts] = useState<ResellerHostItem[]>([]);
  const [loading, setLoading] = useState(true);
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

  const loadHosts = async (groupIdOverride?: string) => {
    setLoading(true);
    try {
      const gid = groupIdOverride ?? selectedGroupId;
      const list = await api.listResellerHosts(gid !== 'all' ? gid : undefined);
      setHosts(list);
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در دریافت لیست هاست‌ها');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHosts(selectedGroupId);
  }, [selectedGroupId]);

  useEffect(() => {
    api.getResellerSettings()
      .then((rs) => {
        if (rs && typeof rs.sub_title === 'string' && rs.sub_title.trim()) {
          setSubTitle(rs.sub_title);
        }
      })
      .catch(() => {});
  }, []);

  const activeGroup = useMemo(
    () => panelGroups.find((g) => g.id === selectedGroupId) || null,
    [panelGroups, selectedGroupId],
  );
  const isReadOnlyRecommended = Boolean(activeGroup?.is_recommended) && !isSuperAdmin;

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

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      try {
        localStorage.setItem('mixpanels_sub_title', subTitle.trim());
        const cur = await api.getResellerSettings().catch(() => null);
        if (cur) {
          await api.saveResellerSettings({
            ...cur,
            sub_title: subTitle.trim(),
          }).catch(() => {});
        }
      } catch {
        // ignore
      }
      if (isReadOnlyRecommended) {
        onNotify('ok', 'عنوان ساب مشتریان ذخیره شد.');
        return;
      }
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

  const copyVar = (v: string) => {
    navigator.clipboard?.writeText(v).catch(() => {});
    onNotify('ok', `متغیر ${v} کپی شد`);
  };

  return (
    <div className="space-y-3 lg:space-y-4 pb-6 lg:max-w-none">
      {/* 1. Compact Sub Title + Variable Chips + Short Guide */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-3.5 space-y-2.5 shadow-2xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold text-slate-900 dark:text-white">عنوان ساب مشتریان</span>
          <span className="text-[10px] font-bold text-slate-400">نمایش در کلاینت</span>
        </div>
        <div className="flex items-center gap-2">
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
            className="flex-1 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-semibold text-slate-800 dark:text-white focus:border-[#0B1B36] focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
          />
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className="h-9 px-3.5 rounded-xl bg-[#0B1B36] hover:bg-[#132D58] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 transition active:scale-95 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? '...' : 'ذخیره'}</span>
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
          <div className="text-[10px] text-slate-400 font-semibold leading-relaxed">
            <div>برای نمایش اطلاعات حجم و زمان کاربر در ساب :</div>
            <div>این کارکتر هارو کلیک و Copy کنید و در یکی از کانفینگ ها Paste کنید :</div>
          </div>
          <div className="flex items-center gap-1 text-[10px]" dir="ltr">
            {['{USERNAME}', '{DATA_LEFT}', '{DAYS_LEFT}'].map((tk) => (
              <button
                key={tk}
                type="button"
                onClick={() => copyVar(tk)}
                className="rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-2 py-0.5 font-mono font-bold text-[#0B1B36] dark:text-slate-200 transition"
              >
                {tk}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 2. Integrated Filter Header + Prototype-Style Configs List */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-2xs">
        <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-wrap items-center gap-1.5">
          <div className="relative flex-1 min-w-[130px]">
            <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              placeholder="جستجو..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-8 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 py-1 pr-8 pl-7 text-xs focus:border-[#0B1B36] focus:outline-none"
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
              value={selectedGroupId}
              onChange={(e) => {
                setSelectedGroupId(e.target.value);
                setPanelFilter('all');
              }}
              className="appearance-none h-8 max-w-[135px] rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 pr-2.5 pl-6 text-[10.5px] font-bold text-[#0B1B36] dark:text-slate-200 focus:border-[#0B1B36] focus:outline-none truncate cursor-pointer"
            >
              {panelGroups.map((pg) => (
                <option key={pg.id} value={pg.id}>
                  گروه: {pg.name}
                </option>
              ))}
              <option value="all">همه گروه‌های سرور</option>
            </select>
            <ChevronDown className="pointer-events-none absolute left-1.5 top-2 h-3.5 w-3.5 text-slate-400" />
          </div>

          <div className="relative shrink-0">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'on' | 'off')}
              className="appearance-none h-8 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 pr-2.5 pl-6 text-[10.5px] font-bold text-slate-700 dark:text-slate-200 focus:border-[#0B1B36] focus:outline-none cursor-pointer"
            >
              <option value="all">همه</option>
              <option value="on">روشن</option>
              <option value="off">خاموش</option>
            </select>
            <ChevronDown className="pointer-events-none absolute left-1.5 top-2 h-3.5 w-3.5 text-slate-400" />
          </div>

          <div className="relative shrink-0">
            <select
              value={panelFilter}
              onChange={(e) => setPanelFilter(e.target.value)}
              className="appearance-none h-8 max-w-[115px] rounded-xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 pr-2.5 pl-6 text-[10.5px] font-bold text-slate-700 dark:text-slate-200 focus:border-[#0B1B36] focus:outline-none truncate cursor-pointer"
            >
              <option value="all">همه پنل‌ها</option>
              {panelNames.map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute left-1.5 top-2 h-3.5 w-3.5 text-slate-400" />
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">
            در حال دریافت لیست کانفیگ‌ها...
          </div>
        ) : filtered.length === 0 ? (
          <div className="space-y-3 p-8 text-center text-xs text-slate-400">
            <p>کانفیگی مطابق فیلتر یا گروه انتخابی یافت نشد.</p>
          <button
            type="button"
            onClick={() => loadHosts()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1B36] hover:bg-[#132D58] px-4 py-2 text-xs font-semibold text-white"
          >
            بارگذاری مجدد
          </button>
        </div>
      ) : (
        <>
          {isReadOnlyRecommended && (
            <div className="px-3 py-2 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200/80 dark:border-amber-500/30 text-[10.5px] font-bold text-amber-800 dark:text-amber-200">
              این گروه پیشنهادی مدیریت است و تنظیمات لینک‌های آن فقط توسط سوپرادمین ویرایش و همگام‌سازی می‌شود. برای شخصی‌سازی، یک گروه شخصی در بخش «سرورها» بسازید.
            </div>
          )}
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((h, fPos) => {
              const price = panels.find((p) => p.id === h.panel_id)?.price_per_gb ?? 0;
              return (
                <div
                  key={`${h.panel_id}|${h.original_remark}|${h._idx}`}
                  data-link-pos={fPos}
                  draggable={!isReadOnlyRecommended}
                  onDragStart={() => !isReadOnlyRecommended && setDragPos(fPos)}
                  onDragOver={(e) => {
                    if (isReadOnlyRecommended) return;
                    e.preventDefault();
                    if (dragOverPos !== fPos) setDragOverPos(fPos);
                  }}
                  onDragLeave={() => {
                    if (dragOverPos === fPos) setDragOverPos(null);
                  }}
                  onDrop={(e) => {
                    if (isReadOnlyRecommended) return;
                    e.preventDefault();
                    if (dragPos !== null) reorderFiltered(dragPos, fPos);
                    setDragPos(null);
                    setDragOverPos(null);
                  }}
                  onDragEnd={() => {
                    setDragPos(null);
                    setDragOverPos(null);
                  }}
                  className={`px-2.5 py-2 flex items-center justify-between gap-2 transition ${
                    dragOverPos === fPos
                      ? 'bg-[#0B1B36]/[0.06] dark:bg-indigo-950/40 ring-1 ring-inset ring-[#0B1B36]/30'
                      : h.is_enabled
                        ? 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                        : 'opacity-55 bg-slate-50/50 dark:bg-slate-950/40'
                  } ${dragPos === fPos ? 'opacity-40 scale-[0.99]' : ''}`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {!isReadOnlyRecommended && (
                      <span
                        onPointerDown={(e) => {
                          e.preventDefault();
                          setDragPos(fPos);
                          setDragOverPos(fPos);
                        }}
                        title="بکشید و جابه‌جا کنید"
                        className="touch-none select-none cursor-grab active:cursor-grabbing text-slate-300 dark:text-slate-600 hover:text-[#0B1B36] p-0.5 shrink-0"
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </span>
                    )}
                    <span className="text-[10px] font-bold text-slate-400 tabular-nums shrink-0">
                      #{toFaDigits(fPos + 1)}
                    </span>
                    <input
                      dir="ltr"
                      disabled={isReadOnlyRecommended}
                      value={h.custom_remark}
                      onChange={(e) => updateAt(h._idx, { custom_remark: e.target.value })}
                      className="flex-1 min-w-0 h-7 rounded-lg border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-[#0B1B36] bg-slate-50 dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-900 px-2 text-[11px] font-bold text-slate-800 dark:text-slate-100 focus:outline-none transition disabled:opacity-80 disabled:cursor-default"
                    />
                  </div>

                  {price > 0 && (
                    <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                      {faSlash(price)} ت/گیگ
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={isReadOnlyRecommended}
                    onClick={() => !isReadOnlyRecommended && updateAt(h._idx, { is_enabled: !h.is_enabled })}
                    className="inline-flex items-center cursor-pointer shrink-0 disabled:cursor-not-allowed disabled:opacity-70"
                    title={h.is_enabled ? 'روشن (نمایش در ساب)' : 'خاموش (مخفی)'}
                  >
                    <span
                      dir="ltr"
                      className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition ${
                        h.is_enabled ? 'bg-emerald-500 justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                      }`}
                    >
                      <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </>
        )}
      </div>

      {!isReadOnlyRecommended && (
        <button
          type="button"
          disabled={saving}
          onClick={handleSaveAll}
          className="w-full h-10 rounded-xl bg-[#0B1B36] hover:bg-[#132D58] text-white text-xs font-extrabold shadow-sm flex items-center justify-center gap-1.5 transition active:scale-[0.99] disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          <span>{saving ? 'در حال ذخیره...' : 'ذخیره ترتیب و نام‌ها'}</span>
        </button>
      )}
    </div>
  );
}
