import { useMemo, useState } from 'react';
import {
  Search,
  Filter,
  FolderKanban,
  Trash2,
  Sparkles,
  Gauge,
  Layers,
  Pencil,
  X,
  Wifi,
} from 'lucide-react';
import { api, Panel, PanelGroup, WalletAccount } from '../api/client';

interface Props {
  me: WalletAccount;
  panels: Panel[];
  panelGroups: PanelGroup[];
  onNotify: (type: 'ok' | 'err', msg: string) => void;
  onRefresh: () => void;
}

function pingBadgeClass(ms: number): string {
  if (ms <= 0) return 'border-rose-500/30 bg-rose-500/10 text-rose-300';
  if (ms < 150) return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
  if (ms < 400) return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
  return 'border-rose-500/30 bg-rose-500/10 text-rose-300';
}

export default function SupplierMarketplace({ me, panels, panelGroups, onNotify, onRefresh }: Props) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | '3x-ui' | 'marzban' | 'pasarguard'>('all');
  const [onlyHealthy, setOnlyHealthy] = useState(false);
  const [sortBy, setSortBy] = useState<'quality' | 'price_asc' | 'ping_asc' | 'uptime_desc'>('quality');

  // Group Builder & Editor
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [selectedForGroup, setSelectedForGroup] = useState<string[]>([]);
  const [groupName, setGroupName] = useState('');
  const [groupColor, setGroupColor] = useState('#6366f1');
  const [expandedConfigs, setExpandedConfigs] = useState<Record<string, boolean>>({});

  const panelMap = useMemo(() => {
    const m = new Map<string, Panel>();
    for (const p of panels) m.set(p.id, p);
    return m;
  }, [panels]);

  const filteredPanels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return panels
      .filter((p) => {
        if (typeFilter !== 'all' && p.panel_type !== typeFilter) return false;
        if (onlyHealthy && p.quality_status !== 'healthy') return false;
        if (!q) return true;
        const cfgNames = (p.cached_configs || [])
          .map((c) => `${c.remark || ''} ${c.protocol || ''} ${c.address || ''}`)
          .join(' ')
          .toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          (p.supplier_name || '').toLowerCase().includes(q) ||
          p.panel_type.toLowerCase().includes(q) ||
          cfgNames.includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'price_asc') return a.price_per_gb - b.price_per_gb;
        if (sortBy === 'ping_asc') return (a.latency_ms || 9999) - (b.latency_ms || 9999);
        if (sortBy === 'uptime_desc') return b.uptime_pct - a.uptime_pct;
        return b.quality_score - a.quality_score;
      });
  }, [panels, search, typeFilter, onlyHealthy, sortBy]);

  const resetGroupForm = () => {
    setEditingGroupId(null);
    setGroupName('');
    setGroupColor('#6366f1');
    setSelectedForGroup([]);
  };

  const startEditGroup = (pg: PanelGroup) => {
    setEditingGroupId(pg.id);
    setGroupName(pg.name);
    setGroupColor(pg.color || '#6366f1');
    setSelectedForGroup(pg.panel_ids || []);
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedForGroup.length === 0) {
      onNotify('err', 'ابتدا حداقل یک تامین‌کننده را از لیست انتخاب کنید');
      return;
    }
    try {
      if (editingGroupId) {
        await api.updatePanelGroup(editingGroupId, {
          name: groupName,
          color: groupColor,
          panel_ids: selectedForGroup,
        });
        onNotify('ok', 'تغییرات گروه تامین‌کننده با موفقیت ذخیره شد.');
      } else {
        await api.createPanelGroup({
          name: groupName,
          color: groupColor,
          panel_ids: selectedForGroup,
        });
        onNotify('ok', 'گروه تامین‌کننده ساخته شد و در فرم ساخت کاربر قابل انتخاب است.');
      }
      resetGroupForm();
      onRefresh();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره گروه');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/20 bg-gradient-to-l from-indigo-950/30 to-slate-900/70 p-4">
        <div>
          <h2 className="text-lg font-bold text-white">ویترین تامین‌کنندگان</h2>
          <p className="mt-0.5 text-xs font-light text-slate-400">
            تمامی کانفیگ‌های واقعی هر تامین‌کننده، پینگ مستقیم سرور به کانفیگ، آپتایم و قیمت را بررسی و گروه‌بندی کنید.
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg bg-slate-950/80 px-3 py-1.5 text-[11px] text-emerald-300">
          <Wifi className="h-3.5 w-3.5" />
          <span>پینگ واقعی V2Ray (تست 204 از طریق Xray) روی تک‌تک کانفیگ‌ها</span>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <Filter className="h-4 w-4 text-indigo-400" /> فیلتر و جستجو ({filteredPanels.length})
              </h3>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <input type="checkbox" checked={onlyHealthy} onChange={(e) => setOnlyHealthy(e.target.checked)} />
                فقط سرورهای سالم
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  placeholder="جستجوی برند، کشور یا نام کانفیگ..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pr-8 pl-3 text-xs"
                />
              </div>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | '3x-ui' | 'marzban' | 'pasarguard')}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium"
              >
                <option value="all">همه نوع پنل‌ها</option>
                <option value="3x-ui">3x-ui (ثنایی)</option>
                <option value="marzban">Marzban (مرزبان)</option>
                <option value="pasarguard">PasarGuard (پاسارگارد)</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'quality' | 'price_asc' | 'ping_asc' | 'uptime_desc')}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium"
              >
                <option value="quality">مرتب‌سازی: بهترین کیفیت</option>
                <option value="price_asc">مرتب‌سازی: ارزان‌ترین قیمت</option>
                <option value="ping_asc">مرتب‌سازی: کمترین پینگ کانفیگ (ms)</option>
                <option value="uptime_desc">مرتب‌سازی: بالاترین آپتایم (%)</option>
              </select>
            </div>
          </div>

          <div className="space-y-3">
            {filteredPanels.map((p) => {
              const checked = selectedForGroup.includes(p.id);
              const configs = p.cached_configs || [];
              return (
                <div
                  key={p.id}
                  onClick={() =>
                    setSelectedForGroup((prev) =>
                      prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id],
                    )
                  }
                  className={`cursor-pointer rounded-2xl border p-4 transition ${
                    checked
                      ? 'border-indigo-500 bg-indigo-950/25'
                      : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <input type="checkbox" readOnly checked={checked} className="mt-1" />
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-100">{p.name}</span>
                          <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-300">
                            برند: {p.supplier_name || 'تامین‌کننده'}
                          </span>
                          <span dir="ltr" className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-medium uppercase text-indigo-300">
                            {p.panel_type}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-400 tabular-nums">
                          <span className="font-semibold text-emerald-400">{p.price_per_gb.toLocaleString()} تومان / GB</span>
                          <span className="flex items-center gap-1">
                            <Gauge className="h-3.5 w-3.5 text-indigo-400" /> امتیاز: {p.quality_score}/100
                          </span>
                          <span>میانگین پینگ کانفیگ‌ها: {p.latency_ms > 0 ? `${p.latency_ms} ms` : 'در انتظار تست'}</span>
                          <span>آپتایم: {p.uptime_pct.toFixed(1)}٪</span>
                        </div>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        p.quality_status === 'healthy'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : p.quality_status === 'down'
                            ? 'bg-rose-500/15 text-rose-300'
                            : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {p.quality_status === 'healthy' ? 'سالم' : p.quality_status === 'down' ? 'قطع' : 'افت کیفیت'}
                    </span>
                  </div>

                  {/* Exact VPN Configs List (Compact Preview + Expandable) */}
                  <div className="mt-3 border-t border-slate-800/80 pt-3">
                    <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5 text-indigo-400" />
                        کانفیگ‌های واقعی ({configs.length}):
                      </span>
                      {configs.length > 4 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedConfigs((prev) => ({ ...prev, [p.id]: !prev[p.id] }));
                          }}
                          className="rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-300 hover:bg-indigo-500/25"
                        >
                          {expandedConfigs[p.id] ? 'نمایش خلاصه' : `مشاهده همه (${configs.length})`}
                        </button>
                      )}
                    </div>
                    {configs.length > 0 ? (
                      <div
                        className={`grid gap-1.5 sm:grid-cols-2 ${
                          expandedConfigs[p.id] ? 'max-h-60 overflow-y-auto pl-1' : ''
                        }`}
                      >
                        {(expandedConfigs[p.id] ? configs : configs.slice(0, 4)).map((cfg, idx) => (
                          <div
                            key={idx}
                            dir="ltr"
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/90 px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-medium text-slate-100">{cfg.remark}</span>
                              <span className="ml-1.5 text-[10px] uppercase text-slate-500">
                                {cfg.protocol}
                              </span>
                            </div>
                            <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${pingBadgeClass(cfg.latency_ms)}`}>
                              {cfg.latency_ms > 0 ? `${cfg.latency_ms} ms` : 'Timeout'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] font-light text-slate-500">
                        هنوز کانفیگی برای این پنل استخراج نشده است.
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Panel Group Builder + Edit + List */}
        <div className="space-y-4">
          <form onSubmit={handleSaveGroup} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <FolderKanban className="h-4 w-4 text-sky-400" />
                {editingGroupId ? 'ویرایش گروه تامین‌کننده' : 'ساخت گروه تامین‌کننده'}
              </h3>
              {editingGroupId && (
                <button
                  type="button"
                  onClick={resetGroupForm}
                  className="flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
                >
                  <X className="h-3 w-3" /> انصراف
                </button>
              )}
            </div>
            <p className="text-xs font-light text-slate-400">
              تامین‌کننده‌های دلخواه را از لیست سمت راست تیک بزنید ({selectedForGroup.length} انتخاب‌شده) و ذخیره کنید.
            </p>
            <div className="flex gap-2">
              <input
                required
                placeholder="نام گروه (مثلاً پکیج VIP اروپا)"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="color"
                value={groupColor}
                onChange={(e) => setGroupColor(e.target.value)}
                className="h-9 w-11 rounded border border-slate-700 bg-slate-950 p-1"
              />
            </div>
            <button className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-500">
              {editingGroupId ? `ذخیره تغییرات (${selectedForGroup.length} پنل)` : `ذخیره گروه (${selectedForGroup.length} پنل)`}
            </button>
          </form>

          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <h3 className="text-sm font-bold">گروه‌های ساخته‌شده و پیشنهادی</h3>
            {panelGroups.length === 0 ? (
              <p className="text-xs font-light text-slate-400">هنوز گروهی وجود ندارد.</p>
            ) : (
              panelGroups.map((pg) => {
                const canEdit = !pg.is_recommended && pg.owner_id === me.id;
                const isEditingThis = editingGroupId === pg.id;
                return (
                  <div
                    key={pg.id}
                    className={`space-y-2 rounded-xl border p-3 text-xs ${
                      isEditingThis ? 'border-indigo-500 bg-indigo-950/20' : 'border-slate-800 bg-slate-950'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: pg.color }} />
                        <span className="font-bold text-slate-100">{pg.name}</span>
                        {pg.is_recommended && (
                          <span className="flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                            <Sparkles className="h-3 w-3" /> پیشنهادی
                          </span>
                        )}
                      </div>
                      {canEdit && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditGroup(pg)}
                            title="ویرایش گروه"
                            className="rounded bg-slate-800 p-1.5 text-sky-300 hover:bg-slate-700"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => api.deletePanelGroup(pg.id).then(onRefresh)}
                            title="حذف گروه"
                            className="rounded bg-slate-800 p-1.5 text-rose-400 hover:bg-slate-700"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(pg.panel_ids || []).map((pid) => {
                        const pnl = panelMap.get(pid);
                        return (
                          <span key={pid} className="rounded bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 border border-slate-800">
                            {pnl ? `${pnl.name} (${pnl.price_per_gb.toLocaleString()} ت)` : pid.slice(0, 6)}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
