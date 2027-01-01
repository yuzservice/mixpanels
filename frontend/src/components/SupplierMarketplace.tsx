import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Layers, Plus, RefreshCw, Server, Sparkles, Trash2, X } from 'lucide-react';
import { api, Panel, PanelGroup, WalletAccount } from '../api/client';
import { SectionHeaderWithTutorial } from './SectionTutorialModal';
import PanelConfigPicker from './PanelConfigPicker';
import ResellerServersView from './ResellerServersView';

interface Props {
  me: WalletAccount;
  panels: Panel[];
  panelGroups: PanelGroup[];
  onNotify: (type: 'ok' | 'err' | 'warn', msg: string) => void;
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
    case 'nodex':
      return 'نودکس';
    case 'marzban':
      return 'مرزبان';
    default:
      return t;
  }
}

const dynamicRemarkKey = (remark: string): string => {
  const r = remark.trim();
  if (!r) return '';
  if (r.startsWith('👤') && r.includes('·')) return 'info:user_header';
  if (r.includes('🗓') || (r.startsWith('☘') && r.includes('·'))) return 'info:traffic_days';
  return '';
};

const isConfigHidden = (hiddenList: string[] | undefined, remark: string): boolean => {
  if (!hiddenList || hiddenList.length === 0) return false;
  const r = remark.trim();
  if (!r) return false;
  const dk = dynamicRemarkKey(r);
  for (const h of hiddenList) {
    const t = h.trim();
    if (!t) continue;
    if (t === r) return true;
    if (dk && dynamicRemarkKey(t) === dk) return true;
  }
  return false;
};

export default function SupplierMarketplace(props: Props) {
  if (props.me.role === 'reseller') {
    return (
      <ResellerServersView
        panels={props.panels}
        panelGroups={props.panelGroups}
        onNotify={props.onNotify}
        onRefresh={props.onRefresh}
      />
    );
  }
  return <AdminSupplierMarketplace {...props} />;
}

function AdminSupplierMarketplace({ me, panels, panelGroups, onNotify, onRefresh }: Props) {
  const [subTab, setSubTab] = useState<'suppliers' | 'groups'>('suppliers');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | '3x-ui' | 'marzban' | 'pasarguard' | 'nodex'>('all');
  const [sortBy, setSortBy] = useState<'quality' | 'price_asc' | 'ping_asc'>('quality');

  const [selectedForGroup, setSelectedForGroup] = useState<string[]>([]);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupConfigFilters, setNewGroupConfigFilters] = useState<Record<string, string[]>>({});
  const [newGroupIsRecommended, setNewGroupIsRecommended] = useState(false);
  const [editGroupIsRecommended, setEditGroupIsRecommended] = useState(false);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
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
  const [syncingGroupId, setSyncingGroupId] = useState<string | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupPanelIds, setEditGroupPanelIds] = useState<string[]>([]);
  const [editGroupConfigFilters, setEditGroupConfigFilters] = useState<Record<string, string[]>>({});
  const [groupSyncCooldownUntil, setGroupSyncCooldownUntil] = useState<number>(0);

  const panelMap = useMemo(() => {
    const m = new Map<string, Panel>();
    for (const p of panels) m.set(p.id, p);
    return m;
  }, [panels]);

  const summaryStats = useMemo(() => {
    const healthyCount = panels.filter((p) => p.quality_status !== 'down').length;
    const minPrice = panels.length > 0 ? Math.min(...panels.map((p) => p.price_per_gb || 0)) : 0;
    const totalConfigs = panels.reduce((acc, p) => acc + (p.cached_configs?.length || 0), 0);
    return { healthyCount, minPrice, totalConfigs };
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
        config_filters: newGroupConfigFilters,
        is_recommended: me.role === 'superadmin' ? newGroupIsRecommended : false,
      });
      setNewGroupName('');
      setSelectedForGroup([]);
      setNewGroupConfigFilters({});
      setNewGroupIsRecommended(false);
      setShowCreateGroupModal(false);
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
    setEditGroupConfigFilters(pg.config_filters || {});
    setEditGroupIsRecommended(Boolean(pg.is_recommended));
  };

  const handleSaveEditGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGroup) return;
    if (Date.now() < groupSyncCooldownUntil) {
      const waitSec = Math.ceil((groupSyncCooldownUntil - Date.now()) / 1000);
      onNotify('warn', `همگام‌سازی قبلی گروه در حال انجام است؛ لطفاً ${toFaDigits(waitSec)} ثانیه صبر کنید.`);
      return;
    }
    if (!editGroupName.trim() || editGroupPanelIds.length === 0) {
      onNotify('err', 'نام گروه و حداقل یک تامین‌کننده الزامی است');
      return;
    }
    try {
      setGroupSyncCooldownUntil(Date.now() + 20000);
      await api.updatePanelGroup(editingGroup.id, {
        name: editGroupName.trim(),
        color: editingGroup.color || '#4f46e5',
        panel_ids: editGroupPanelIds,
        config_filters: editGroupConfigFilters,
        is_recommended: me.role === 'superadmin' ? editGroupIsRecommended : Boolean(editingGroup.is_recommended),
      });
      setEditingGroup(null);
      onNotify('ok', 'تغییرات گروه ذخیره شد و در پس‌زمینه روی کاربران اعمال می‌شود.');
      onRefresh();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ویرایش گروه');
    }
  };

  return (
    <div className="space-y-3.5">
      <SectionHeaderWithTutorial
        title="تامین‌کننده‌ها و گروه‌بندی"
        intro="انتخاب پنل‌های تامین‌کننده و ساخت گروه‌های اختصاصی برای فروش."
        sectionKey="marketplace"
      />

      {/* 3 Compact Summary KPI Cards */}
      <div className="grid grid-cols-3 gap-2.5 mp-stagger">
        <div className="rounded-2xl p-3 bg-gradient-to-br from-indigo-50/90 to-white dark:from-indigo-950/50 dark:to-slate-900 border border-indigo-100/90 dark:border-indigo-500/30 shadow-xs flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-indigo-100/80 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
              <Server className="h-4 w-4 mp-float" />
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-600 dark:text-emerald-300 tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {toFaDigits(summaryStats.healthyCount)} سالم
            </span>
          </div>
          <div>
            <div className="text-lg font-extrabold text-indigo-700 dark:text-indigo-300 leading-none tabular-nums">
              {toFaDigits(panels.length)}
            </div>
            <div className="text-[10px] font-semibold text-indigo-600/80 dark:text-indigo-300/80 mt-1">تامین‌کننده‌ها</div>
          </div>
        </div>

        <div className="rounded-2xl p-3 bg-gradient-to-br from-emerald-50/90 to-white dark:from-emerald-950/50 dark:to-slate-900 border border-emerald-100/90 dark:border-emerald-500/30 shadow-xs flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-emerald-100/80 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
              <Sparkles className="h-4 w-4 mp-float" />
            </div>
            <span className="text-[9px] font-bold text-emerald-600/75 dark:text-emerald-300/75">هر گیگ</span>
          </div>
          <div>
            <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-300 leading-none tabular-nums truncate">
              {panels.length > 0 ? `${faSlash(summaryStats.minPrice)} ت` : '۰ ت'}
            </div>
            <div className="text-[10px] font-semibold text-emerald-600/80 dark:text-emerald-300/80 mt-1">کمترین تعرفه</div>
          </div>
        </div>

        <div className="rounded-2xl p-3 bg-gradient-to-br from-slate-50 to-white dark:from-slate-800/80 dark:to-slate-900 border border-slate-200/80 dark:border-slate-700/70 shadow-xs flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition">
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-indigo-500/20 text-white dark:text-indigo-300 flex items-center justify-center">
              <Layers className="h-4 w-4 mp-float" />
            </div>
            <span className="text-[9px] font-bold text-slate-400 tabular-nums">
              {toFaDigits(panelGroups.length)} گروه
            </span>
          </div>
          <div>
            <div className="text-lg font-extrabold text-slate-800 dark:text-slate-100 leading-none tabular-nums">
              {toFaDigits(summaryStats.totalConfigs)}
            </div>
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-1">کل کانفیگ‌ها</div>
          </div>
        </div>
      </div>

      {/* Primary Action + Segmented Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => setShowCreateGroupModal(true)}
          className="mp-btn-primary inline-flex items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-extrabold text-white shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>ساخت گروه جدید</span>
        </button>

        <div className="flex-1 min-w-[240px] grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-900/90 border border-slate-800 p-1">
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
      </div>

      {subTab === 'suppliers' ? (
        <form onSubmit={handleCreateGroup} className="soft-card mp-stagger rounded-[24px] p-4 space-y-3.5">

          <div className="space-y-1">
            <label className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300">نام گروه / پکیج شما</label>
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="مثلاً: پکیج ضدقطعی من"
              className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11.5px] font-semibold text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* Compact Filter Row */}
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              placeholder="جستجو..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 min-w-0 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-[11px] text-slate-900 dark:text-white focus:border-indigo-400 focus:outline-none"
            />
            <div className="relative shrink-0">
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | '3x-ui' | 'marzban' | 'pasarguard' | 'nodex')}
                className="appearance-none h-8 rounded-xl border border-indigo-200/80 dark:border-slate-700 bg-indigo-50/70 dark:bg-slate-900 pr-2.5 pl-6 text-[11px] font-bold text-indigo-700 dark:text-slate-200 focus:border-indigo-500 focus:outline-none cursor-pointer"
              >
                <option value="all">همه</option>
                <option value="3x-ui">3x-ui</option>
                <option value="pasarguard">پاسارگارد</option>
                <option value="marzban">مرزبان</option>
                <option value="nodex">نودکس</option>
              </select>
              <ChevronDown className="pointer-events-none absolute left-1.5 top-2.5 h-3.5 w-3.5 text-indigo-500 dark:text-slate-400" />
            </div>
            <div className="relative shrink-0">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'quality' | 'price_asc' | 'ping_asc')}
                className="appearance-none h-8 rounded-xl border border-indigo-200/80 dark:border-slate-700 bg-indigo-50/70 dark:bg-slate-900 pr-2.5 pl-6 text-[11px] font-bold text-indigo-700 dark:text-slate-200 focus:border-indigo-500 focus:outline-none cursor-pointer"
              >
                <option value="quality">کیفیت</option>
                <option value="ping_asc">پینگ</option>
                <option value="price_asc">قیمت</option>
              </select>
              <ChevronDown className="pointer-events-none absolute left-1.5 top-2.5 h-3.5 w-3.5 text-indigo-500 dark:text-slate-400" />
            </div>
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
                const configs = (p.cached_configs || []).filter((c) => !isConfigHidden(p.panel_options?.hidden_configs, c.remark || ''));
                const measuredCount = configs.filter((c) => c.latency_ms > 0).length;
                const activeCfgCount = p.quality_status === 'down' ? 0 : measuredCount;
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
                                  <span className="ml-1 shrink-0 font-bold text-amber-500">Timeout</span>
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

                const canManageGroup = me.role === 'superadmin' || !pg.is_recommended;
                return (
                  <div key={pg.id} className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-bold text-white">{pg.name}</h3>
                          {pg.is_recommended && (
                            <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[9.5px] font-bold text-amber-300">
                              پیشنهادی
                            </span>
                          )}
                        </div>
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
                      {members.map((m) => {
                        const filteredCount = pg.config_filters?.[m.id]?.length || 0;
                        return (
                          <span
                            key={m.id}
                            className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px] font-medium text-slate-200"
                          >
                            {m.name}
                            {filteredCount > 0 && (
                              <span className="mr-1 text-[10px] text-indigo-300 tabular-nums">
                                ({toFaDigits(filteredCount)} کانفیگ)
                              </span>
                            )}
                          </span>
                        );
                      })}
                    </div>

                    {canManageGroup ? (
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-2.5">
                        <button
                          type="button"
                          onClick={() => openEditGroup(pg)}
                          className="flex-1 rounded-xl bg-indigo-500/15 py-2 text-xs font-bold text-indigo-300 hover:bg-indigo-500/25 transition"
                        >
                          ویرایش گروه
                        </button>
                        {me.role === 'superadmin' && (
                          <button
                            type="button"
                            disabled={syncingGroupId === pg.id}
                            onClick={() => {
                              setSyncingGroupId(pg.id);
                              api
                                .syncPanelGroup(pg.id)
                                .then(() => {
                                  onNotify('ok', `همگام‌سازی کاربران گروه «${pg.name}» روی پنل‌های فعال انجام شد.`);
                                  onRefresh();
                                })
                                .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا در همگام‌سازی'))
                                .finally(() => setSyncingGroupId(null));
                            }}
                            className="flex items-center gap-1 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-400 hover:bg-emerald-500/25 disabled:opacity-50 transition"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${syncingGroupId === pg.id ? 'animate-spin' : ''}`} />
                            {syncingGroupId === pg.id ? 'در حال همگام‌سازی...' : 'همگام‌سازی کاربران'}
                          </button>
                        )}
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
                    ) : (
                      <div className="border-t border-slate-800 pt-2 text-[10.5px] text-slate-400">
                        گروه پیشنهادی مدیریت (قابل استفاده در ساخت کاربر، غیرقابل ویرایش)
                      </div>
                    )}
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
                <label className="mb-1.5 block text-[11px] font-semibold text-slate-400">
                  تامین‌کننده‌ها و کانفیگ‌های عضو گروه
                </label>
                <PanelConfigPicker
                  panels={panels}
                  selectedPanelIds={editGroupPanelIds}
                  configFilters={editGroupConfigFilters}
                  onChange={(ids, filters) => {
                    setEditGroupPanelIds(ids);
                    setEditGroupConfigFilters(filters);
                  }}
                />
              </div>
              {me.role === 'superadmin' && (
                <label className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editGroupIsRecommended}
                    onChange={(e) => setEditGroupIsRecommended(e.target.checked)}
                    className="accent-amber-500"
                  />
                  نمایش به عنوان «گروه پیشنهادی MixPanels» برای همه همکاران
                </label>
              )}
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

      {/* Create Group Modal (just like Create User: pick whole supplier OR specific configs) */}
      {showCreateGroupModal && (
        <div
          onClick={() => setShowCreateGroupModal(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4 backdrop-blur-xs"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateGroup}
            className="w-full max-w-2xl rounded-t-[28px] sm:rounded-[28px] border border-slate-700 bg-slate-900 p-5 space-y-4 shadow-2xl max-h-[88vh] flex flex-col"
          >
            <div className="flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-extrabold text-white">ساخت گروه جدید تامین‌کننده</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  کل یک تامین‌کننده را تیک بزنید یا فقط چند کانفیگ دلخواه آن را انتخاب کنید.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateGroupModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 overflow-y-auto flex-1">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">نام گروه / پکیج شما</label>
                <input
                  required
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="مثلاً: پکیج ضداختلال VIP"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-semibold text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold text-slate-400">
                  انتخاب تامین‌کننده یا کانفیگ‌های دلخواه
                </label>
                <PanelConfigPicker
                  panels={panels}
                  selectedPanelIds={selectedForGroup}
                  configFilters={newGroupConfigFilters}
                  onChange={(ids, filters) => {
                    setSelectedForGroup(ids);
                    setNewGroupConfigFilters(filters);
                  }}
                />
              </div>
              {me.role === 'superadmin' && (
                <label className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newGroupIsRecommended}
                    onChange={(e) => setNewGroupIsRecommended(e.target.checked)}
                    className="accent-amber-500"
                  />
                  نمایش به عنوان «گروه پیشنهادی MixPanels» برای همه همکاران
                </label>
              )}
            </div>
            <div className="flex items-center gap-2 pt-1 shrink-0">
              <button className="mp-btn-primary flex-1 rounded-2xl py-3 text-xs font-bold text-white">
                ساخت گروه ({toFaDigits(selectedForGroup.length)} تامین‌کننده)
              </button>
              <button
                type="button"
                onClick={() => setShowCreateGroupModal(false)}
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
