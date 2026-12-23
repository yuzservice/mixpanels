import { useEffect, useMemo, useState } from 'react';
import {
  Search,
  RotateCcw,
  Save,
  GripVertical,
  Sparkles,
  RefreshCw,
  FolderKanban,
} from 'lucide-react';
import { api, PanelGroup, ResellerHostItem } from '../api/client';
import { SectionHeaderWithTutorial } from './SectionTutorialModal';

interface Props {
  panelGroups: PanelGroup[];
  onNotify: (type: 'ok' | 'err', msg: string) => void;
}

export default function MyHosts({ panelGroups, onNotify }: Props) {
  const [hosts, setHosts] = useState<ResellerHostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hosts
      .map((h, idx) => ({ ...h, _idx: idx }))
      .filter((h) => {
        if (activeGroup && !(activeGroup.panel_ids || []).includes(h.panel_id)) return false;
        if (panelFilter !== 'all' && h.panel_id !== panelFilter) return false;
        if (!q) return true;
        return (
          h.custom_remark.toLowerCase().includes(q) ||
          h.original_remark.toLowerCase().includes(q) ||
          h.panel_name.toLowerCase().includes(q) ||
          h.address.toLowerCase().includes(q)
        );
      });
  }, [hosts, activeGroup, search, panelFilter]);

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

  return (
    <div className="space-y-4">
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
            className="mp-btn-primary flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? '...' : 'ذخیره'}
          </button>
        }
      />

      {/* Sub Title Field */}
      <div className="soft-card mp-stagger rounded-2xl p-3.5 space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
            عنوان ساب (نام نمایشی در اپلیکیشن مشتری)
          </label>
          <span className="text-[10px] text-slate-400">Profile Title</span>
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
          placeholder="مثلاً: فروشگاه من • اشتراک اختصاصی"
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
        />
      </div>

      {/* Action Buttons + Variables */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
          <span className="flex items-center gap-1 text-indigo-300">
            <Sparkles className="h-3.5 w-3.5" /> متغیرها:
          </span>
          <code dir="ltr" className="rounded bg-slate-950 px-2 py-0.5 text-sky-300">{'{USERNAME}'}</code>
          <code dir="ltr" className="rounded bg-slate-950 px-2 py-0.5 text-emerald-300">{'{DATA_LEFT}'}</code>
          <code dir="ltr" className="rounded bg-slate-950 px-2 py-0.5 text-amber-300">{'{DAYS_LEFT}'}</code>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefreshConfigs}
            className="flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'در حال دریافت...' : 'بروزرسانی کانفیگ‌ها'}
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" /> بازنشانی پیش‌فرض
          </button>
        </div>
      </div>

      {/* Group Selector Pills */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 ml-1">
          <FolderKanban className="h-4 w-4 text-indigo-400" /> گروه تامین‌کننده:
        </span>
        {panelGroups.map((pg) => (
          <button
            key={pg.id}
            type="button"
            onClick={() => {
              setSelectedGroupId(pg.id);
              setPanelFilter('all');
            }}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
              selectedGroupId === pg.id
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: pg.color }} />
            <span>{pg.name}</span>
            <span className="opacity-75 tabular-nums">({pg.panel_ids.length})</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setSelectedGroupId('all');
            setPanelFilter('all');
          }}
          className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
            selectedGroupId === 'all'
              ? 'bg-indigo-600 text-white'
              : 'border border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
          }`}
        >
          همه پنل‌ها ({hosts.length})
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3.5">
        <div className="relative flex-1 min-w-[200px]">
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
          <option value="all">همه پنل‌های این گروه ({groupScopedHosts.length})</option>
          {panelNames.map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
      </div>

      {/* 2-Column Host Cards Grid */}
      {loading ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center text-xs text-slate-400">
          در حال دریافت لیست کانفیگ‌ها...
        </div>
      ) : filtered.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center text-xs text-slate-400">
          <p>هنوز کانفیگی برای پنل‌های این گروه کش نشده است.</p>
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefreshConfigs}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            دریافت فوری کانفیگ‌ها
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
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
              className={`space-y-3 rounded-2xl border p-4 transition ${
                dragOverPos === fPos
                  ? 'border-indigo-500 ring-2 ring-indigo-500/30 bg-indigo-950/20'
                  : h.is_enabled
                    ? 'border-slate-800 bg-slate-900/70'
                    : 'border-slate-800/50 bg-slate-950/50 opacity-60'
              } ${dragPos === fPos ? 'opacity-50 scale-[0.98]' : ''}`}
            >
              <div className="flex items-center gap-2">
                <span
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setDragPos(fPos);
                    setDragOverPos(fPos);
                  }}
                  title="بکشید و جابه‌جا کنید"
                  className="touch-none select-none cursor-grab active:cursor-grabbing rounded-lg border border-slate-700 bg-slate-950 p-1.5 text-slate-400 hover:text-indigo-400"
                >
                  <GripVertical className="h-4 w-4" />
                </span>
                <span className="shrink-0 rounded-lg bg-slate-800 px-2 py-1 text-[10px] font-bold text-slate-300 tabular-nums">
                  #{fPos + 1}
                </span>
                <input
                  dir="ltr"
                  value={h.custom_remark}
                  onChange={(e) => updateAt(h._idx, { custom_remark: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-medium text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateAt(h._idx, { is_enabled: !h.is_enabled })}
                    className="inline-flex items-center gap-2 cursor-pointer"
                    title={h.is_enabled ? 'روشن (نمایش در ساب)' : 'خاموش (مخفی)'}
                  >
                    <span className={`text-[10.5px] font-bold ${h.is_enabled ? 'text-emerald-400' : 'text-slate-500'}`}>
                      {h.is_enabled ? 'روشن' : 'خاموش'}
                    </span>
                    <span
                      dir="ltr"
                      className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition ${
                        h.is_enabled ? 'bg-emerald-500 justify-end' : 'bg-slate-700 justify-start'
                      }`}
                    >
                      <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
                    </span>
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

                <span className="text-[10px] text-slate-500">برای تغییر ترتیب بکشید</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
