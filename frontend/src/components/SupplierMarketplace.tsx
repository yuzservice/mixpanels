import { useEffect, useMemo, useState } from 'react';
import { Check, Trash2, X } from 'lucide-react';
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
  const [introText, setIntroText] = useState(
    'با تحلیل هوش مصنوعی، پنل‌ها و حتی لینک‌ها رو از بین تامین‌کننده‌ها گلچین کن و یه اشتراک اختصاصی تحویل کاربر بده.\n• کنترل لحظه‌ای: با هر لینک حال نکردی، یک‌کلیکه غیرفعالش کن\n• پایش ۲۴ ساعته با هوش مصنوعی: رتبه‌بندی خودکار قیمت، کیفیت و پینگ واقعی — تو فقط بهترین رو انتخاب کن!'
  );

  useEffect(() => {
    api.getUISettings()
      .then((s) => {
        if (s?.marketplace_intro?.trim()) setIntroText(s.marketplace_intro.trim());
      })
      .catch(() => {});
  }, []);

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
        <form onSubmit={handleCreateGroup} className="soft-card rounded-[24px] p-4 space-y-3.5">
          {/* Always-Visible Styled Intro Box (no admin badge, no accordion) */}
          <div className="rounded-2xl bg-gradient-to-l from-indigo-50 via-sky-50/70 to-indigo-50/40 border border-indigo-100 p-3.5 space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-white border border-indigo-100 flex items-center justify-center text-xs shrink-0">✨</span>
              <h3 className="text-xs font-extrabold text-indigo-900">انتخاب تامین‌کننده‌ها و ساخت گروه</h3>
            </div>
            {introText
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line, idx) => {
                const isBullet = line.startsWith('•') || line.startsWith('-');
                const clean = line.replace(/^[•\-]\s*/, '');
                if (!isBullet) {
                  return (
                    <p key={idx} className="text-[11px] font-medium text-indigo-900/90 leading-relaxed">
                      {clean}
                    </p>
                  );
                }
                const [head, ...rest] = clean.split(':');
                const icon = clean.includes('پایش') || clean.includes('هوش مصنوعی') ? '🤖' : '⚡';
                return (
                  <div
                    key={idx}
                    className="flex items-start gap-2 rounded-xl bg-white/85 border border-indigo-100/80 px-2.5 py-2"
                  >
                    <span className="text-xs leading-none mt-0.5 shrink-0">{icon}</span>
                    <p className="text-[10.5px] text-slate-700 leading-relaxed">
                      {rest.length > 0 ? (
                        <>
                          <strong className="text-indigo-800">{head}:</strong> {rest.join(':').trim()}
                        </>
                      ) : (
                        clean
                      )}
                    </p>
                  </div>
                );
              })}
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-slate-700">نام گروه / پکیج شما</label>
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="مثلاً: پکیج ضدقطعی من"
              className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* Compact Filter Row */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="جستجو..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-[11px] text-slate-900 focus:border-indigo-400 focus:outline-none"
            />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | '3x-ui' | 'marzban' | 'pasarguard')}
              className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-2 py-1.5 text-[11px] text-slate-700"
            >
              <option value="all">همه</option>
              <option value="3x-ui">3x-ui</option>
              <option value="pasarguard">پاسارگارد</option>
              <option value="marzban">مرزبان</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'quality' | 'price_asc' | 'ping_asc')}
              className="rounded-xl border border-slate-200 bg-[#F8FAFC] px-2 py-1.5 text-[11px] text-slate-700"
            >
              <option value="quality">کیفیت</option>
              <option value="ping_asc">پینگ</option>
              <option value="price_asc">قیمت</option>
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700">انتخاب پنل‌ها</span>
              <span className="text-[10.5px] font-bold text-indigo-600 tabular-nums">
                {selectedForGroup.length > 0
                  ? `${toFaDigits(selectedForGroup.length)} پنل • حداکثر ${faSlash(
                      Math.max(
                        0,
                        ...panels
                          .filter((p) => selectedForGroup.includes(p.id))
                          .map((p) => p.price_per_gb || 0)
                      )
                    )} ت/گیگ`
                  : 'حداقل ۱ پنل انتخاب کنید'}
              </span>
            </div>

            {/* Compact Quick-Start-Style Supplier Rows */}
            <div className="space-y-2">
              {filteredPanels.map((p) => {
                const isSel = selectedForGroup.includes(p.id);
                const hiddenSet = new Set((p.panel_options?.hidden_configs || []).map((x) => x.trim()));
                const configs = (p.cached_configs || []).filter((c) => !hiddenSet.has((c.remark || '').trim()));
                const activeCfgCount = configs.filter((c) => c.latency_ms > 0).length;
                const isExp = !!expandedConfigs[p.id];

                return (
                  <div
                    key={p.id}
                    className={`rounded-2xl border overflow-hidden transition ${
                      isSel
                        ? 'border-indigo-400 bg-indigo-50/70'
                        : 'border-slate-200 bg-[#F8FAFC] hover:border-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSelect(p.id)}
                      className="w-full flex items-center justify-between gap-2.5 p-3 text-right"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-lg flex items-center justify-center shrink-0 ${
                            isSel
                              ? 'bg-indigo-600 text-white'
                              : 'border border-slate-300 bg-white text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-extrabold text-slate-800 truncate">{p.name}</span>
                            <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-700">
                              {panelTypeLabel(p.panel_type)}
                            </span>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-bold ${
                                p.quality_status === 'healthy'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : p.quality_status === 'down'
                                    ? 'bg-rose-50 text-rose-700'
                                    : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {p.quality_status === 'healthy' ? 'سالم' : p.quality_status === 'down' ? 'قطع' : 'افت کیفیت'}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                            پینگ: {p.latency_ms > 0 ? `${toFaDigits(p.latency_ms)}ms` : '—'} • آپتایم: {toFaDigits(p.uptime_pct.toFixed(1))}٪ • {toFaDigits(activeCfgCount)} کانفیگ فعال
                          </div>
                        </div>
                      </div>
                      <div className="text-left shrink-0 tabular-nums">
                        <div className="text-[11px] font-extrabold text-indigo-700">{faSlash(p.price_per_gb)} ت</div>
                        <div className="text-[9.5px] text-slate-400">هر گیگ</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedConfigs((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                      className="w-full border-t border-slate-200/70 bg-white/70 hover:bg-white py-1.5 px-3 text-[10.5px] font-bold text-indigo-600 flex items-center justify-between transition"
                    >
                      <span>
                        {isExp
                          ? 'بستن مشخصات و کانفیگ‌ها'
                          : `مشاهده مشخصات و کانفیگ‌ها (${toFaDigits(configs.length)} مورد)`}
                      </span>
                      <span className="text-[9.5px]">{isExp ? '▲' : '▼'}</span>
                    </button>

                    {isExp && (
                      <div className="border-t border-slate-200/70 bg-white p-3 space-y-2.5">
                        <div className="grid grid-cols-3 gap-1.5 text-[10px] tabular-nums">
                          <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2 py-1.5 text-center">
                            <div className="text-slate-400">نوع پنل</div>
                            <div className="font-bold text-slate-700 mt-0.5">{p.panel_type}</div>
                          </div>
                          <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2 py-1.5 text-center">
                            <div className="text-slate-400">امتیاز کیفیت</div>
                            <div className="font-bold text-indigo-700 mt-0.5">{toFaDigits(Math.round(p.quality_score))}/۱۰۰</div>
                          </div>
                          <div className="rounded-lg bg-[#F8FAFC] border border-slate-100 px-2 py-1.5 text-center">
                            <div className="text-slate-400">سرورهای سالم</div>
                            <div className="font-bold text-emerald-700 mt-0.5">{toFaDigits(activeCfgCount)}/{toFaDigits(configs.length)}</div>
                          </div>
                        </div>

                        {configs.length > 0 ? (
                          <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                            {configs.map((cfg, idx) => (
                              <div
                                key={idx}
                                dir="ltr"
                                className="flex items-center justify-between rounded-lg border border-slate-100 bg-[#F8FAFC] px-2.5 py-1.5"
                              >
                                <span className="truncate font-medium text-slate-700">{cfg.remark}</span>
                                {cfg.latency_ms > 0 ? (
                                  <span className="ml-1 shrink-0 font-bold text-emerald-600">{cfg.latency_ms}ms</span>
                                ) : (
                                  <span className="ml-1 shrink-0 font-bold text-rose-500">قطع</span>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-400">هنوز کانفیگی برای این پنل دریافت نشده است.</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            className={`mp-btn-primary w-full rounded-2xl py-3 text-xs font-bold text-white transition ${
              selectedForGroup.length === 0 ? 'opacity-60' : ''
            }`}
          >
            ذخیره و ساخت گروه
          </button>
        </form>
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
        <div
          onClick={() => setEditingGroup(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4 backdrop-blur-xs"
        >
          <form
            onClick={(e) => e.stopPropagation()}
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
