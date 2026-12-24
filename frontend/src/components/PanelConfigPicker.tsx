import { useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { Panel } from '../api/client';

interface Props {
  panels: Panel[];
  selectedPanelIds: string[];
  configFilters: Record<string, string[]>;
  onChange: (nextPanelIds: string[], nextConfigFilters: Record<string, string[]>) => void;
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

export default function PanelConfigPicker({ panels, selectedPanelIds, configFilters, onChange }: Props) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | '3x-ui' | 'marzban' | 'pasarguard' | 'nodex'>('all');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return panels.filter((p) => {
      if (typeFilter !== 'all' && p.panel_type !== typeFilter) return false;
      if (!q) return true;
      const cfgNames = (p.cached_configs || [])
        .map((c) => `${c.remark || ''} ${c.protocol || ''}`)
        .join(' ')
        .toLowerCase();
      return p.name.toLowerCase().includes(q) || p.panel_type.toLowerCase().includes(q) || cfgNames.includes(q);
    });
  }, [panels, search, typeFilter]);

  const toggleWholePanel = (panelId: string) => {
    const isSelected = selectedPanelIds.includes(panelId);
    const hasPartial = (configFilters[panelId]?.length || 0) > 0;
    const nextFilters = { ...configFilters };

    if (isSelected && !hasPartial) {
      // Uncheck entire panel
      delete nextFilters[panelId];
      onChange(
        selectedPanelIds.filter((x) => x !== panelId),
        nextFilters,
      );
    } else {
      // Select entire panel (all configs)
      delete nextFilters[panelId];
      onChange(isSelected ? selectedPanelIds : [...selectedPanelIds, panelId], nextFilters);
    }
  };

  const toggleSingleConfig = (panel: Panel, remark: string, visibleRemarks: string[]) => {
    const cleanRemark = remark.trim();
    if (!cleanRemark) return;

    const isSelected = selectedPanelIds.includes(panel.id);
    const currentList = configFilters[panel.id];
    const nextFilters = { ...configFilters };

    let nextSet: Set<string>;
    if (!isSelected) {
      nextSet = new Set([cleanRemark]);
    } else if (!currentList || currentList.length === 0) {
      // Was "all configs" -> select everything except this one
      nextSet = new Set(visibleRemarks.filter((r) => r !== cleanRemark));
    } else {
      nextSet = new Set(currentList.map((r) => r.trim()).filter(Boolean));
      if (nextSet.has(cleanRemark)) {
        nextSet.delete(cleanRemark);
      } else {
        nextSet.add(cleanRemark);
      }
    }

    if (nextSet.size === 0) {
      delete nextFilters[panel.id];
      onChange(
        selectedPanelIds.filter((x) => x !== panel.id),
        nextFilters,
      );
      return;
    }

    const nextIds = isSelected ? selectedPanelIds : [...selectedPanelIds, panel.id];
    if (visibleRemarks.length > 0 && visibleRemarks.every((r) => nextSet.has(r))) {
      // All configs selected -> clear filter for full panel mode
      delete nextFilters[panel.id];
    } else {
      nextFilters[panel.id] = Array.from(nextSet);
    }
    onChange(nextIds, nextFilters);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجوی تامین‌کننده یا نام کانفیگ..."
            className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-8 pl-3 text-[11px] text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
          className="h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="all">همه پنل‌ها</option>
          <option value="pasarguard">پاسارگارد</option>
          <option value="3x-ui">ثنایی (3x-ui)</option>
          <option value="nodex">نودکس</option>
          <option value="marzban">مرزبان</option>
        </select>
      </div>

      <div className="space-y-2 max-h-[45vh] overflow-y-auto pr-0.5">
        {filtered.map((p) => {
          const visibleConfigs = (p.cached_configs || []).filter(
            (c) => !isConfigHidden(p.panel_options?.hidden_configs, c.remark || ''),
          );
          const visibleRemarks = Array.from(
            new Set(visibleConfigs.map((c) => (c.remark || '').trim()).filter(Boolean)),
          );
          const isPanelSelected = selectedPanelIds.includes(p.id);
          const partialList = configFilters[p.id] || [];
          const isPartial = isPanelSelected && partialList.length > 0;
          const isFull = isPanelSelected && !isPartial;
          const isExp = !!expanded[p.id];

          return (
            <div
              key={p.id}
              className={`rounded-2xl border overflow-hidden transition ${
                isPanelSelected
                  ? 'border-indigo-500/60 bg-indigo-50/40 dark:bg-indigo-500/10'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950'
              }`}
            >
              <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={isFull}
                    ref={(el) => {
                      if (el) el.indeterminate = isPartial;
                    }}
                    onChange={() => toggleWholePanel(p.id)}
                    className="h-4 w-4 accent-indigo-600 rounded shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                        {p.name}
                      </span>
                      <span className="rounded-md bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-600 dark:text-slate-300">
                        {panelTypeLabel(p.panel_type)}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      {faSlash(p.price_per_gb)} ت / گیگ •{' '}
                      {isFull
                        ? 'کل کانفیگ‌ها انتخاب‌شده'
                        : isPartial
                          ? `${toFaDigits(partialList.length)} از ${toFaDigits(visibleConfigs.length)} کانفیگ انتخاب‌شده`
                          : `${toFaDigits(visibleConfigs.length)} کانفیگ`}
                    </div>
                  </div>
                </label>

                {visibleConfigs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                    className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[10.5px] font-bold text-indigo-600 dark:text-indigo-300 hover:border-indigo-400 transition"
                  >
                    <span>انتخاب کانفیگ</span>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isExp ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </div>

              {isExp && visibleConfigs.length > 0 && (
                <div className="border-t border-slate-200/70 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 p-2.5 grid sm:grid-cols-2 gap-1.5">
                  {visibleConfigs.map((cfg, idx) => {
                    const rm = (cfg.remark || '').trim();
                    const cfgChecked =
                      isFull || (isPartial && partialList.some((x) => x.trim() === rm));
                    return (
                      <label
                        key={`${p.id}-${idx}`}
                        dir="ltr"
                        className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[10.5px] cursor-pointer transition ${
                          cfgChecked
                            ? 'border-indigo-400/70 bg-indigo-50/70 dark:bg-indigo-500/15'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={cfgChecked}
                            onChange={() => toggleSingleConfig(p, rm, visibleRemarks)}
                            className="h-3.5 w-3.5 accent-indigo-600 rounded shrink-0"
                          />
                          <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                            {rm || cfg.protocol}
                          </span>
                        </div>
                        {cfg.latency_ms > 0 ? (
                          <span className="shrink-0 font-bold text-emerald-600 tabular-nums">
                            {cfg.latency_ms}ms
                          </span>
                        ) : (
                          <span className="shrink-0 font-bold text-amber-500">Timeout</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (
          <div className="text-center text-xs text-slate-400 py-4">تامین‌کننده‌ای یافت نشد.</div>
        )}
      </div>
    </div>
  );
}
