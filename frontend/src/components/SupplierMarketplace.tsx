import { useMemo, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { api, Panel, PanelGroup, WalletAccount } from '../api/client';

interface Props {
  me: WalletAccount;
  panels: Panel[];
  panelGroups: PanelGroup[];
  onNotify: (type: 'ok' | 'err', msg: string) => void;
  onRefresh: () => void;
}

function toFaDigits(val: number | string): string {
  return String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

function faSlash(n: number): string {
  return toFaDigits(Math.round(n).toLocaleString('en-US')).replace(/,/g, '/');
}

function panelTypeLabel(t: string): string {
  switch (t) {
    case '3x-ui':
      return 'ثنایی (3x-ui)';
    case 'pasarguard':
      return 'پاسارگارد';
    case 'marzban':
      return 'مرزبان';
    default:
      return t;
  }
}

export default function SupplierMarketplace({ panels, panelGroups, onNotify, onRefresh }: Props) {
  const [subTab, setSubTab] = useState<'suppliers' | 'groups'>('suppliers');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | '3x-ui' | 'marzban' | 'pasarguard'>('all');
  const [sortBy, setSortBy] = useState<'quality' | 'price_asc' | 'ping_asc'>('quality');

  const [selectedForGroup, setSelectedForGroup] = useState<string[]>([]);
  const [newGroupName, setNewGroupName] = useState('');
  const [expandedConfigs, setExpandedConfigs] = useState<Record<string, boolean>>({});

  // Edit Group Bottom Sheet state
  const [editingGroup, setEditingGroup] = useState<PanelGroup | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupPanelIds, setEditGroupPanelIds] = useState<string[]>([]);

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
        return b.quality_score - a.quality_score;
      });
  }, [panels, search, typeFilter, sortBy]);

  const toggleSelect = (id: string) => {
    setSelectedForGroup((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim() || selectedForGroup.length === 0) {
      onNotify('err', 'نام گروه و حداقل یک تامین‌کننده را انتخاب کنید');
      return;
    }
    try {
      await api.createPanelGroup({
        name: newGroupName.trim(),
        color: '#4f46e5',
        panel_ids: selectedForGroup,
      });
      setNewGroupName('');
      setSelectedForGroup([]);
      onNotify('ok', 'گروه تامین‌کننده با موفقیت ساخته شد.');
      setSubTab('groups');
      onRefresh();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ساخت گروه');
    }
  };

  const openEditGroup = (pg: PanelGroup) => {
    setEditingGroup(pg);
    setEditGroupName(pg.name);
    setEditGroupPanelIds(pg.panel_ids || []);
  };

  const handleSaveEditGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup) return;
    if (!editGroupName.trim() || editGroupPanelIds.length === 0) {
      onNotify('err', 'نام گروه و حداقل یک تامین‌کننده الزامی است');
      return;
    }
    try {
      await api.updatePanelGroup(editingGroup.id, {
        name: editGroupName.trim(),
        color: editingGroup.color || '#4f46e5',
        panel_ids: editGroupPanelIds,
      });
      setEditingGroup(null);
      onNotify('ok', 'تغییرات گروه ذخیره شد.');
      onRefresh();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ویرایش گروه');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header matching Prototype */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-extrabold text-white">تامین‌کننده‌ها و گروه‌بندی</h2>
          <p className="text-[11px] text-slate-400">پینگ واقعی V2Ray از هسته Xray روی سرور ایران</p>
        </div>
      </div>

      {/* Segmented Sub-tabs: Suppliers vs Created Groups */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-900/90 border border-slate-800 p-1">
        <button
          type="button"
          onClick={() => setSubTab('suppliers')}
          className={`rounded-xl py-2 text-xs font-bold transition ${
            subTab === 'suppliers'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          لیست تامین‌کننده‌ها ({toFaDigits(panels.length)})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('groups')}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
            subTab === 'groups'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <span>گروه‌های من</span>
          <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] tabular-nums">
            {toFaDigits(panelGroups.length)}
          </span>
        </button>
      </div>

      {subTab === 'suppliers' ? (
        <div className="space-y-3.5">
          {/* Search & Filter Card */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
            <input
              type="text"
              placeholder="جستجوی برند، کشور یا کانفیگ..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | '3x-ui' | 'marzban' | 'pasarguard')}
                className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="all">همه پنل‌ها</option>
                <option value="3x-ui">ثنایی (3x-ui)</option>
                <option value="pasarguard">پاسارگارد</option>
                <option value="marzban">مرزبان</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'quality' | 'price_asc' | 'ping_asc')}
                className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-200"
              >
                <option value="quality">بهترین کیفیت</option>
                <option value="ping_asc">کمترین پینگ V2Ray</option>
                <option value="price_asc">ارزان‌ترین قیمت</option>
              </select>
            </div>
          </div>

          {/* Inline Group Builder (when 1+ suppliers selected) */}
          {selectedForGroup.length > 0 ? (
            <form onSubmit={handleCreateGroup} className="rounded-2xl border border-indigo-500/35 bg-indigo-500/10 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-indigo-200 tabular-nums">
                  ساخت گروه جدید ({toFaDigits(selectedForGroup.length)} تامین‌کننده انتخاب شده)
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedForGroup([])}
                  className="text-[11px] font-medium text-slate-400 hover:text-rose-400"
                >
                  لغو
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  required
                  type="text"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="نام گروه (مثلاً: پکیج VIP اروپا)"
                  className="flex-1 rounded-xl border border-indigo-500/30 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-400 focus:outline-none"
                />
                <button className="mp-btn-primary shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold text-white">
                  + ساخت گروه
                </button>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/50 px-3 py-2 text-[11px] text-slate-400">
              <span>برای ساخت گروه، تیک تامین‌کننده‌های دلخواه را بزنید</span>
              <span className="font-semibold text-indigo-400">انتخاب چندتایی</span>
            </div>
          )}

          {/* Suppliers Cards (Exact Prototype Style) */}
          <div className="space-y-3">
            {filteredPanels.map((p) => {
              const isSel = selectedForGroup.includes(p.id);
              const hiddenSet = new Set((p.panel_options?.hidden_configs || []).map((x) => x.trim()));
              const configs = (p.cached_configs || []).filter((c) => !hiddenSet.has((c.remark || '').trim()));
              const isExp = !!expandedConfigs[p.id];
              const previewCount = 4;
              const shown = isExp ? configs : configs.slice(0, previewCount);
              const extra = configs.length - previewCount;

              return (
                <div
                  key={p.id}
                  className={`rounded-2xl border bg-slate-900/75 p-4 space-y-3 transition ${
                    isSel ? 'border-indigo-500 ring-2 ring-indigo-500/25' : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isSel}
                        onChange={() => toggleSelect(p.id)}
                        className="mt-1 h-4 w-4 accent-indigo-600 rounded cursor-pointer"
                      />
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-white">{p.name}</span>
                          <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                            {panelTypeLabel(p.panel_type)}
                          </span>
                        </div>
                      </div>
                    </label>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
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

                  {/* 3 Clean Colored Metric Pills */}
                  <div className="grid grid-cols-3 gap-2 tabular-nums">
                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-2 text-center">
                      <div className="text-[10px] font-medium text-emerald-300/80">تعرفه هر گیگ</div>
                      <div className="mt-0.5 text-[11.5px] font-extrabold text-emerald-300">
                        {faSlash(p.price_per_gb)} ت
                      </div>
                    </div>
                    <div className="rounded-xl border border-sky-500/20 bg-sky-500/10 px-2.5 py-2 text-center">
                      <div className="text-[10px] font-medium text-sky-300/80">پینگ V2Ray</div>
                      <div className="mt-0.5 text-[11.5px] font-extrabold text-sky-300">
                        {p.latency_ms > 0 ? `${toFaDigits(p.latency_ms)} ms` : 'بدون پاسخ'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/10 px-2.5 py-2 text-center">
                      <div className="text-[10px] font-medium text-indigo-300/80">آپتایم</div>
                      <div className="mt-0.5 text-[11.5px] font-extrabold text-indigo-300">
                        {toFaDigits(p.uptime_pct.toFixed(1))}٪
                      </div>
                    </div>
                  </div>

                  {/* 2-Column Configs Grid + Show More Button */}
                  <div className="pt-2.5 border-t border-slate-800 space-y-2">
                    {configs.length > 0 ? (
                      <>
                        <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                          {shown.map((cfg, idx) => (
                            <div
                              key={idx}
                              dir="ltr"
                              className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5"
                            >
                              <span className="truncate font-medium text-slate-200">{cfg.remark}</span>
                              {cfg.latency_ms > 0 ? (
                                <span className="ml-1 shrink-0 font-bold text-emerald-400">{cfg.latency_ms}ms</span>
                              ) : (
                                <span className="ml-1 shrink-0 font-bold text-rose-400">قطع</span>
                              )}
                            </div>
                          ))}
                        </div>
                        {extra > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedConfigs((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                            className="flex w-full items-center justify-center gap-1 rounded-xl border border-slate-800 bg-slate-950 py-1.5 text-[11px] font-semibold text-indigo-400 hover:bg-slate-800/70 transition"
                          >
                            <span>
                              {isExp
                                ? 'بستن لیست کانفیگ‌ها'
                                : `نمایش ${toFaDigits(extra)} کانفیگ بیشتر (همه ${toFaDigits(configs.length)} مورد)`}
                            </span>
                            <span>{isExp ? '▲' : '▼'}</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <p className="text-[11px] text-slate-500">هنوز کانفیگی برای این پنل دریافت نشده است.</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* TAB 2: CREATED GROUPS + EDIT */
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-slate-400">هنگام ساخت کاربر جدید فقط این گروه‌ها نمایش داده می‌شوند</p>
            <button type="button" onClick={() => setSubTab('suppliers')} className="text-xs font-bold text-indigo-400">
              + گروه جدید
            </button>
          </div>

          {panelGroups.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center space-y-1.5">
              <div className="text-xs font-bold text-slate-200">هنوز گروهی نساخته‌اید</div>
              <p className="text-[11px] text-slate-400">از تب لیست تامین‌کننده‌ها چند پنل را انتخاب و گروه بسازید</p>
            </div>
          ) : (
            <div className="space-y-3">
              {panelGroups.map((pg) => {
                const members = (pg.panel_ids || []).map((id) => panelMap.get(id)).filter(Boolean) as Panel[];
                const totalCfg = members.reduce((sum, s) => sum + (s.cached_configs?.length || 0), 0);
                const avgPrice = members.length
                  ? Math.round(members.reduce((sum, s) => sum + (s.price_per_gb || 0), 0) / members.length)
                  : 0;

                return (
                  <div key={pg.id} className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white">{pg.name}</h3>
                        <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                          {toFaDigits(members.length)} تامین‌کننده • {toFaDigits(totalCfg)} کانفیگ • میانگین{' '}
                          {faSlash(avgPrice)} ت/گیگ
                        </p>
                      </div>
                      <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                        فعال
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {members.map((m) => (
                        <span
                          key={m.id}
                          className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-200"
                        >
                          {m.name}
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 border-t border-slate-800 pt-2.5">
                      <button
                        type="button"
                        onClick={() => openEditGroup(pg)}
                        className="flex-1 rounded-xl bg-indigo-500/15 py-2 text-xs font-bold text-indigo-300 hover:bg-indigo-500/25 transition"
                      >
                        ویرایش گروه
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          api.deletePanelGroup(pg.id).then(() => {
                            onNotify('ok', 'گروه حذف شد.');
                            onRefresh();
                          })
                        }
                        className="flex items-center gap-1 rounded-xl bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-400 hover:bg-rose-500/25 transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> حذف
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Edit Group Bottom Sheet */}
      {editingGroup && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEditGroup}
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] border border-slate-700 bg-slate-900 p-5 space-y-4 shadow-2xl max-h-[85vh] flex flex-col"
          >
            <div className="flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-white">ویرایش گروه تامین‌کننده</h3>
              <button type="button" onClick={() => setEditingGroup(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 overflow-y-auto flex-1">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">نام گروه</label>
                <input
                  required
                  value={editGroupName}
                  onChange={(e) => setEditGroupName(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-semibold text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold text-slate-400">تامین‌کننده‌های عضو گروه</label>
                <div className="space-y-2">
                  {panels.map((p) => {
                    const checked = editGroupPanelIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setEditGroupPanelIds((prev) =>
                                prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id],
                              )
                            }
                            className="h-4 w-4 accent-indigo-600 rounded"
                          />
                          <div>
                            <div className="text-xs font-bold text-slate-100">{p.name}</div>
                            <div className="text-[10.5px] text-slate-400 tabular-nums">
                              {panelTypeLabel(p.panel_type)} • {faSlash(p.price_per_gb)} ت / گیگ
                            </div>
                          </div>
                        </div>
                        <span className="rounded-lg bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-300 tabular-nums">
                          {toFaDigits(p.cached_configs?.length || 0)} کانفیگ
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1 shrink-0">
              <button className="mp-btn-primary flex-1 rounded-2xl py-3 text-xs font-bold text-white">ذخیره تغییرات</button>
              <button
                type="button"
                onClick={() => setEditingGroup(null)}
                className="rounded-2xl border border-slate-700 px-4 py-3 text-xs font-semibold text-slate-300"
              >
                انصراف
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
