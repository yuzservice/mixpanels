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
  Clock,
  Wallet,
} from 'lucide-react';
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

function faNum(n: number): string {
  return n.toLocaleString('fa-IR');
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

function pingBadgeClass(ms: number): string {
  if (ms <= 0) return 'border-rose-500/30 bg-rose-500/10 text-rose-400';
  if (ms < 350) return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400';
  if (ms < 750) return 'border-amber-500/30 bg-amber-500/10 text-amber-400';
  return 'border-rose-500/30 bg-rose-500/10 text-rose-400';
}

export default function SupplierMarketplace({ me, panels, panelGroups, onNotify, onRefresh }: Props) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | '3x-ui' | 'marzban' | 'pasarguard'>('all');
  const [onlyHealthy, setOnlyHealthy] = useState(false);
  const [sortBy, setSortBy] = useState<'quality' | 'price_asc' | 'ping_asc' | 'uptime_desc'>('quality');

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [selectedForGroup, setSelectedForGroup] = useState<string[]>([]);
  const [groupName, setGroupName] = useState('');
  const [groupColor, setGroupColor] = useState('#4f46e5');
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
    setGroupColor('#4f46e5');
    setSelectedForGroup([]);
  };

  const startEditGroup = (pg: PanelGroup) => {
    setEditingGroupId(pg.id);
    setGroupName(pg.name);
    setGroupColor(pg.color || '#4f46e5');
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
      {/* Blue Wave Header */}
      <div className="mp-wave-card relative overflow-hidden rounded-[26px] p-5">
        <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-15" viewBox="0 0 400 140" preserveAspectRatio="none">
          <path d="M-20,90 C80,30 160,130 260,60 C330,15 370,85 430,50" fill="none" stroke="white" strokeWidth="1.5" />
          <path d="M-20,110 C90,50 170,150 270,80 C340,35 380,105 430,70" fill="none" stroke="white" strokeWidth="1.1" />
        </svg>
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold">تامین‌کننده‌ها ({faNum(filteredPanels.length)})</h2>
            <p className="mt-0.5 text-xs font-light text-sky-100">
              کیفیت، قیمت هر گیگابایت، پینگ واقعی و کانفیگ‌های هر تامین‌کننده را مقایسه و گروه‌بندی کنید.
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[11px] font-medium backdrop-blur">
            <Wifi className="h-3.5 w-3.5" />
            <span>پینگ واقعی از طریق هسته Xray</span>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {/* Search & Filters */}
          <div className="space-y-3 rounded-[24px] border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Filter className="h-4 w-4 text-indigo-400" /> فیلتر و مرتب‌سازی ({faNum(filteredPanels.length)})
              </h3>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-300">
                <input type="checkbox" checked={onlyHealthy} onChange={(e) => setOnlyHealthy(e.target.checked)} />
                فقط سرورهای سالم
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  placeholder="جستجوی برند، کشور یا کانفیگ..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pr-9 pl-3 text-xs"
                />
              </div>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | '3x-ui' | 'marzban' | 'pasarguard')}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium"
              >
                <option value="all">همه نوع پنل‌ها</option>
                <option value="3x-ui">ثنایی (3x-ui)</option>
                <option value="marzban">مرزبان</option>
                <option value="pasarguard">پاسارگارد</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'quality' | 'price_asc' | 'ping_asc' | 'uptime_desc')}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium"
              >
                <option value="quality">مرتب‌سازی: بهترین کیفیت</option>
                <option value="price_asc">مرتب‌سازی: ارزان‌ترین قیمت</option>
                <option value="ping_asc">مرتب‌سازی: کمترین پینگ</option>
                <option value="uptime_desc">مرتب‌سازی: بالاترین آپتایم</option>
              </select>
            </div>
          </div>

          {/* Supplier Cards */}
          <div className="space-y-3.5">
            {filteredPanels.map((p) => {
              const checked = selectedForGroup.includes(p.id);
              const configs = p.cached_configs || [];
              const supplierDisplay =
                !p.supplier_name || p.supplier_name === 'Default Supplier' ? 'تامین‌کننده رسمی' : p.supplier_name;

              return (
                <div
                  key={p.id}
                  onClick={() =>
                    setSelectedForGroup((prev) =>
                      prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id],
                    )
                  }
                  className={`cursor-pointer rounded-[24px] border p-4 sm:p-5 transition ${
                    checked
                      ? 'border-indigo-500 ring-2 ring-indigo-500/20 bg-indigo-950/20'
                      : 'border-slate-800 bg-slate-900/70 hover:border-slate-700'
                  }`}
                >
                  {/* Card Top Row */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <input type="checkbox" readOnly checked={checked} className="mt-1 h-4 w-4 accent-indigo-600" />
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-extrabold text-slate-100">{p.name}</span>
                          <span className="rounded-lg bg-sky-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-sky-300">
                            {supplierDisplay}
                          </span>
                          <span className="rounded-lg bg-slate-800 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-300">
                            {panelTypeLabel(p.panel_type)}
                          </span>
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

                  {/* 4 Clean Metric Pills (Prototype Style) */}
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 text-[11px]">
                    <div className="rounded-xl bg-slate-950/90 border border-slate-800/80 px-2.5 py-2">
                      <span className="flex items-center gap-1 text-[10px] text-slate-400">
                        <Wallet className="h-3 w-3 text-emerald-400" /> تعرفه هر گیگ
                      </span>
                      <p className="mt-0.5 font-bold text-emerald-400 tabular-nums">
                        {faNum(p.price_per_gb)} تومان
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-950/90 border border-slate-800/80 px-2.5 py-2">
                      <span className="flex items-center gap-1 text-[10px] text-slate-400">
                        <Wifi className="h-3 w-3 text-sky-400" /> میانگین پینگ
                      </span>
                      <p className="mt-0.5 font-bold text-sky-300 tabular-nums">
                        {p.latency_ms > 0 ? `${faNum(p.latency_ms)} میلی‌ثانیه` : 'در انتظار تست'}
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-950/90 border border-slate-800/80 px-2.5 py-2">
                      <span className="flex items-center gap-1 text-[10px] text-slate-400">
                        <Clock className="h-3 w-3 text-indigo-400" /> پایداری (آپتایم)
                      </span>
                      <p className="mt-0.5 font-bold text-slate-200 tabular-nums">
                        {toFaDigits(p.uptime_pct.toFixed(1))}٪
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-950/90 border border-slate-800/80 px-2.5 py-2">
                      <span className="flex items-center gap-1 text-[10px] text-slate-400">
                        <Gauge className="h-3 w-3 text-amber-400" /> امتیاز کیفیت
                      </span>
                      <p className="mt-0.5 font-bold text-slate-200 tabular-nums">
                        {faNum(p.quality_score)} از ۱۰۰
                      </p>
                    </div>
                  </div>

                  {/* Configs Preview + Expandable */}
                  <div className="mt-3 border-t border-slate-800/80 pt-3">
                    <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5 text-indigo-400" />
                        کانفیگ‌های فعال ({faNum(configs.length)}):
                      </span>
                      {configs.length > 4 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedConfigs((prev) => ({ ...prev, [p.id]: !prev[p.id] }));
                          }}
                          className="rounded-lg bg-indigo-500/15 px-2.5 py-1 text-[10.5px] font-semibold text-indigo-300 hover:bg-indigo-500/25"
                        >
                          {expandedConfigs[p.id] ? 'نمایش خلاصه' : `مشاهده همه (${faNum(configs.length)})`}
                        </button>
                      )}
                    </div>
                    {configs.length > 0 ? (
                      <div
                        className={`grid gap-1.5 sm:grid-cols-2 ${
                          expandedConfigs[p.id] ? 'max-h-64 overflow-y-auto pl-1' : ''
                        }`}
                      >
                        {(expandedConfigs[p.id] ? configs : configs.slice(0, 4)).map((cfg, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/90 px-2.5 py-2 text-[11px]"
                          >
                            <div dir="ltr" className="min-w-0 truncate text-left">
                              <span className="font-medium text-slate-100">{cfg.remark}</span>
                              <span className="ml-1.5 text-[10px] uppercase text-slate-500">{cfg.protocol}</span>
                            </div>
                            <span className={`shrink-0 rounded-lg border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${pingBadgeClass(cfg.latency_ms)}`}>
                              {cfg.latency_ms > 0 ? `${faNum(cfg.latency_ms)} ms` : 'بدون پاسخ'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] font-light text-slate-500">
                        هنوز کانفیگی برای این پنل دریافت نشده است.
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
          <form onSubmit={handleSaveGroup} className="space-y-3 rounded-[24px] border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <FolderKanban className="h-4 w-4 text-sky-400" />
                {editingGroupId ? 'ویرایش گروه تامین‌کننده' : 'ساخت گروه تامین‌کننده'}
              </h3>
              {editingGroupId && (
                <button
                  type="button"
                  onClick={resetGroupForm}
                  className="flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
                >
                  <X className="h-3 w-3" /> انصراف
                </button>
              )}
            </div>
            <p className="text-xs font-light text-slate-400">
              تامین‌کننده‌های دلخواه را از لیست تیک بزنید ({faNum(selectedForGroup.length)} انتخاب‌شده) و ذخیره کنید.
            </p>
            <div className="flex gap-2">
              <input
                required
                placeholder="نام گروه (مثلاً پکیج VIP اروپا)"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
              />
              <input
                type="color"
                value={groupColor}
                onChange={(e) => setGroupColor(e.target.value)}
                className="h-9 w-11 rounded-xl border border-slate-700 bg-slate-950 p-1"
              />
            </div>
            <button className="mp-btn-primary w-full rounded-2xl py-2.5 text-xs font-bold text-white">
              {editingGroupId ? `ذخیره تغییرات (${faNum(selectedForGroup.length)} پنل)` : `ذخیره گروه (${faNum(selectedForGroup.length)} پنل)`}
            </button>
          </form>

          <div className="space-y-3 rounded-[24px] border border-slate-800 bg-slate-900/70 p-5">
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
                    className={`space-y-2 rounded-2xl border p-3.5 text-xs ${
                      isEditingThis ? 'border-indigo-500 bg-indigo-950/20' : 'border-slate-800 bg-slate-950'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: pg.color }} />
                        <span className="font-bold text-slate-100">{pg.name}</span>
                        {pg.is_recommended && (
                          <span className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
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
                            className="rounded-lg bg-slate-800 p-1.5 text-sky-300 hover:bg-slate-700"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => api.deletePanelGroup(pg.id).then(onRefresh)}
                            title="حذف گروه"
                            className="rounded-lg bg-slate-800 p-1.5 text-rose-400 hover:bg-slate-700"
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
                          <span key={pid} className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300">
                            {pnl ? `${pnl.name} (${faNum(pnl.price_per_gb)} ت)` : pid.slice(0, 6)}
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
