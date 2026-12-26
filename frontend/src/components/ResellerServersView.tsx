import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Plus,
  Search,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { api, Panel, PanelGroup } from '../api/client';

interface Props {
  panels: Panel[];
  panelGroups: PanelGroup[];
  onNotify: (type: 'ok' | 'err' | 'warn', msg: string) => void;
  onRefresh: () => void;
}

interface ServerItem {
  key: string;
  panelId: string;
  panelName: string;
  supplierCode: string;
  remark: string;
  ping: number;
  uptime: number;
  price: number;
  country: string;
  flag: string;
}

const toFaDigits = (val: number | string) =>
  String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

const faSlash = (n: number) =>
  toFaDigits(Math.round(n).toLocaleString('en-US')).replace(/,/g, '٬');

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

const COUNTRY_RULES: { flag: string; country: string; tokens: string[] }[] = [
  { flag: '🇩🇪', country: 'آلمان', tokens: ['🇩🇪', 'آلمان', 'المان', 'germany', 'frankfurt', 'hetzner', 'de'] },
  { flag: '🇳🇱', country: 'هلند', tokens: ['🇳🇱', 'هلند', 'netherlands', 'holland', 'amsterdam', 'nl'] },
  { flag: '🇫🇮', country: 'فنلاند', tokens: ['🇫🇮', 'فنلاند', 'finland', 'helsinki', 'fi'] },
  { flag: '🇹🇷', country: 'ترکیه', tokens: ['🇹🇷', 'ترکیه', 'turkey', 'istanbul', 'tr'] },
  { flag: '🇺🇸', country: 'آمریکا', tokens: ['🇺🇸', 'آمریکا', 'امریکا', 'usa', 'united states', 'america', 'us'] },
  { flag: '🇬🇧', country: 'انگلیس', tokens: ['🇬🇧', 'انگلیس', 'لندن', 'uk', 'london', 'britain', 'gb'] },
  { flag: '🇫🇷', country: 'فرانسه', tokens: ['🇫🇷', 'فرانسه', 'france', 'paris', 'fr'] },
  { flag: '🇸🇪', country: 'سوئد', tokens: ['🇸🇪', 'سوئد', 'sweden', 'stockholm', 'se'] },
  { flag: '🇨🇭', country: 'سوئیس', tokens: ['🇨🇭', 'سوئیس', 'switzerland', 'zurich', 'ch'] },
  { flag: '🇦🇹', country: 'اتریش', tokens: ['🇦🇹', 'اتریش', 'austria', 'vienna', 'at'] },
  { flag: '🇦🇪', country: 'امارات', tokens: ['🇦🇪', 'امارات', 'دبی', 'uae', 'dubai', 'ae'] },
  { flag: '🇨🇦', country: 'کانادا', tokens: ['🇨🇦', 'کانادا', 'canada', 'ca'] },
  { flag: '🇵🇱', country: 'لهستان', tokens: ['🇵🇱', 'لهستان', 'poland', 'warsaw', 'pl'] },
  { flag: '🇷🇺', country: 'روسیه', tokens: ['🇷🇺', 'روسیه', 'russia', 'moscow', 'ru'] },
  { flag: '🇸🇬', country: 'سنگاپور', tokens: ['🇸🇬', 'سنگاپور', 'singapore', 'sg'] },
  { flag: '🇯🇵', country: 'ژاپن', tokens: ['🇯🇵', 'ژاپن', 'japan', 'tokyo', 'jp'] },
  { flag: '🇮🇹', country: 'ایتالیا', tokens: ['🇮🇹', 'ایتالیا', 'italy', 'milan', 'it'] },
  { flag: '🇪🇸', country: 'اسپانیا', tokens: ['🇪🇸', 'اسپانیا', 'spain', 'madrid', 'es'] },
];

function extractCountry(remark: string): { country: string; flag: string } {
  const lower = remark.toLowerCase();
  for (const rule of COUNTRY_RULES) {
    if (rule.tokens.some((tk) => (tk.length <= 2 ? new RegExp(`\\b${tk}\\b`, 'i').test(remark) : lower.includes(tk)))) {
      return { country: rule.country, flag: rule.flag };
    }
  }
  return { country: 'سایر', flag: '🌐' };
}

function matchesFilterRemark(list: string[], remark: string): boolean {
  const r = remark.trim();
  if (list.some((x) => x.trim() === r)) return true;
  const dash = r.lastIndexOf('-');
  if (dash > 0 && !/\s/.test(r.slice(dash + 1))) {
    const pref = r.slice(0, dash + 1);
    if (list.some((x) => x.trim().startsWith(pref))) return true;
  }
  return false;
}

export default function ResellerServersView({ panels, panelGroups, onNotify, onRefresh }: Props) {
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'ping' | 'price' | 'uptime'>('ping');
  const [onlySelected, setOnlySelected] = useState(false);

  const personalGroups = useMemo(() => panelGroups.filter((g) => !g.is_recommended), [panelGroups]);

  const [targetGroupId, setTargetGroupId] = useState<string>(() => {
    const firstPersonal = panelGroups.find((g) => !g.is_recommended);
    return firstPersonal?.id || panelGroups[0]?.id || 'new';
  });
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);

  // Flatten all visible servers from active panels
  const allServers = useMemo<ServerItem[]>(() => {
    const items: ServerItem[] = [];
    for (const p of panels) {
      if (!p.is_active) continue;
      const sCode = String((p.panel_options as { supplier_code?: string } | undefined)?.supplier_code || '').trim();
      const cfgs = p.cached_configs || [];
      for (const cfg of cfgs) {
        const rm = (cfg.remark || '').trim();
        if (!rm || isConfigHidden(p.panel_options?.hidden_configs, rm)) continue;
        const { country, flag } = extractCountry(rm);
        const ping = cfg.latency_ms > 0 ? cfg.latency_ms : p.latency_ms > 0 ? p.latency_ms : -1;
        items.push({
          key: `${p.id}|${rm}`,
          panelId: p.id,
          panelName: p.name,
          supplierCode: sCode,
          remark: rm,
          ping,
          uptime: p.uptime_pct || 0,
          price: p.price_per_gb || 0,
          country,
          flag,
        });
      }
    }
    return items;
  }, [panels]);

  const activeTargetGroup = useMemo(
    () => (targetGroupId === 'new' ? null : panelGroups.find((g) => g.id === targetGroupId) || null),
    [panelGroups, targetGroupId],
  );

  // Compute saved keys for the currently selected target group
  const savedKeys = useMemo(() => {
    const s = new Set<string>();
    if (!activeTargetGroup) return s;
    const allowedPanels = new Set(activeTargetGroup.panel_ids || []);
    const filters = activeTargetGroup.config_filters || {};
    for (const srv of allServers) {
      if (!allowedPanels.has(srv.panelId)) continue;
      const list = filters[srv.panelId];
      if (!list || list.length === 0 || matchesFilterRemark(list, srv.remark)) {
        s.add(srv.key);
      }
    }
    return s;
  }, [activeTargetGroup, allServers]);

  // Sync checked state when switching target group
  useEffect(() => {
    if (targetGroupId === 'new') {
      setGroupNameDraft('');
      setSelectedKeys(new Set());
      return;
    }
    if (activeTargetGroup) {
      setGroupNameDraft(activeTargetGroup.name);
      setSelectedKeys(new Set(savedKeys));
    }
  }, [targetGroupId, activeTargetGroup?.id]);

  // Keep targetGroupId valid if groups reload
  useEffect(() => {
    if (targetGroupId !== 'new' && !panelGroups.some((g) => g.id === targetGroupId)) {
      const firstPersonal = panelGroups.find((g) => !g.is_recommended);
      setTargetGroupId(firstPersonal?.id || panelGroups[0]?.id || 'new');
    }
  }, [panelGroups, targetGroupId]);

  const countryStats = useMemo(() => {
    const map = new Map<string, { flag: string; count: number }>();
    for (const srv of allServers) {
      const cur = map.get(srv.country);
      if (cur) cur.count++;
      else map.set(srv.country, { flag: srv.flag, count: 1 });
    }
    return Array.from(map.entries()).sort((a, b) => b[1].count - a[1].count);
  }, [allServers]);

  const groupServerCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const pg of panelGroups) {
      const allowedPanels = new Set(pg.panel_ids || []);
      const filters = pg.config_filters || {};
      let count = 0;
      for (const srv of allServers) {
        if (!allowedPanels.has(srv.panelId)) continue;
        const list = filters[srv.panelId];
        if (!list || list.length === 0 || matchesFilterRemark(list, srv.remark)) {
          count++;
        }
      }
      map.set(pg.id, count);
    }
    return map;
  }, [panelGroups, allServers]);

  const filteredServers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allServers.filter((srv) => {
      if (countryFilter !== 'all' && srv.country !== countryFilter) return false;
      if (onlySelected && !selectedKeys.has(srv.key)) return false;
      if (q) {
        const hay = `${srv.remark} ${srv.country} ${srv.panelName} ${srv.supplierCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sortBy === 'ping') {
        const pa = a.ping > 0 ? a.ping : 999999;
        const pb = b.ping > 0 ? b.ping : 999999;
        return pa - pb;
      }
      if (sortBy === 'price') return a.price - b.price;
      return b.uptime - a.uptime;
    });
    return list;
  }, [allServers, countryFilter, onlySelected, selectedKeys, search, sortBy]);

  const allVisibleSelected = useMemo(
    () => filteredServers.length > 0 && filteredServers.every((srv) => selectedKeys.has(srv.key)),
    [filteredServers, selectedKeys],
  );

  const toggleSelectAllVisible = () => {
    if (isReadOnlyRecommended) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const srv of filteredServers) next.delete(srv.key);
      } else {
        for (const srv of filteredServers) next.add(srv.key);
      }
      return next;
    });
  };

  const toggleServer = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const buildPayloadFromSelection = () => {
    const byPanel = new Map<string, string[]>();
    const totalByPanel = new Map<string, number>();
    for (const srv of allServers) {
      totalByPanel.set(srv.panelId, (totalByPanel.get(srv.panelId) || 0) + 1);
      if (selectedKeys.has(srv.key)) {
        const arr = byPanel.get(srv.panelId) || [];
        arr.push(srv.remark);
        byPanel.set(srv.panelId, arr);
      }
    }
    const panel_ids = Array.from(byPanel.keys());
    const config_filters: Record<string, string[]> = {};
    for (const [pid, remarks] of byPanel.entries()) {
      const total = totalByPanel.get(pid) || 0;
      if (total > 0 && remarks.length < total) {
        config_filters[pid] = remarks;
      }
    }
    return { panel_ids, config_filters };
  };

  const isReadOnlyRecommended = Boolean(activeTargetGroup?.is_recommended);

  const handleSave = async () => {
    if (selectedKeys.size === 0) {
      onNotify('err', 'حداقل یک سرور را انتخاب کنید');
      return;
    }
    if (isReadOnlyRecommended) {
      onNotify('warn', 'پکیج پیشنهادی مدیریت قابل ویرایش مستقیم نیست؛ گزینه «کپی به پکیج جدید» را بزنید.');
      return;
    }
    const cleanName = groupNameDraft.trim();
    if (!cleanName) {
      onNotify('err', 'لطفاً نام پکیج را وارد کنید');
      return;
    }
    const { panel_ids, config_filters } = buildPayloadFromSelection();
    if (panel_ids.length === 0) {
      onNotify('err', 'حداقل یک سرور را انتخاب کنید');
      return;
    }

    setSaving(true);
    try {
      if (targetGroupId === 'new') {
        const res = (await api.createPanelGroup({
          name: cleanName,
          color: '#4f46e5',
          panel_ids,
          config_filters,
        })) as { id?: string };
        onNotify('ok', `پکیج «${cleanName}» با ${toFaDigits(selectedKeys.size)} سرور ساخته شد و به منوی ساب اضافه شد.`);
        if (res?.id) setTargetGroupId(res.id);
        onRefresh();
      } else if (activeTargetGroup) {
        if (Date.now() < cooldownUntil) {
          const waitSec = Math.ceil((cooldownUntil - Date.now()) / 1000);
          onNotify('warn', `همگام‌سازی قبلی در حال انجام است؛ لطفاً ${toFaDigits(waitSec)} ثانیه صبر کنید.`);
          return;
        }
        setCooldownUntil(Date.now() + 15000);
        await api.updatePanelGroup(activeTargetGroup.id, {
          name: cleanName,
          color: activeTargetGroup.color || '#4f46e5',
          panel_ids,
          config_filters,
        });
        onNotify('ok', `تغییرات پکیج «${cleanName}» ذخیره شد و در منوی ساب اعمال گردید.`);
        onRefresh();
      }
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره سرورها');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!activeTargetGroup || activeTargetGroup.is_recommended) return;
    try {
      await api.deletePanelGroup(activeTargetGroup.id);
      onNotify('ok', `پکیج «${activeTargetGroup.name}» حذف شد.`);
      setTargetGroupId(personalGroups.find((g) => g.id !== activeTargetGroup.id)?.id || 'new');
      onRefresh();
    } catch (err: unknown) {
      onNotify('err', err instanceof Error ? err.message : 'خطا در حذف پکیج');
    }
  };

  return (
    <div className="space-y-3 pb-24 lg:pb-6">
      {/* 1. Crystal-Clear Group Tabs Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 p-3 space-y-2.5 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400">گروه‌های ساب شما:</span>
          <button
            type="button"
            onClick={() => {
              setTargetGroupId('new');
              setGroupNameDraft('');
              setSelectedKeys(new Set());
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0B1B36] hover:bg-[#132D58] px-2.5 py-1 text-[10.5px] font-bold text-white transition active:scale-95 shrink-0"
          >
            <Plus className="h-3 w-3" />
            <span>ساخت گروه جدید</span>
          </button>
        </div>

        {/* Horizontal Group Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {panelGroups.map((pg) => {
            const active = targetGroupId === pg.id;
            const count = active ? selectedKeys.size : groupServerCounts.get(pg.id) || 0;
            return (
              <button
                key={pg.id}
                type="button"
                onClick={() => setTargetGroupId(pg.id)}
                className={`shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-bold flex items-center gap-1.5 transition border ${
                  active
                    ? 'bg-[#0B1B36] border-[#0B1B36] text-white shadow-2xs'
                    : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                }`}
              >
                <span>
                  {pg.is_recommended ? '★ ' : ''}
                  {pg.name}
                </span>
                <span
                  className={`text-[10px] px-1.5 rounded-full tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {toFaDigits(count)}
                </span>
              </button>
            );
          })}

          {targetGroupId === 'new' && (
            <div className="shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-bold bg-emerald-600 text-white flex items-center gap-1.5">
              <span>گروه جدید</span>
              <span className="text-[10px] bg-white/20 px-1.5 rounded-full tabular-nums">
                {toFaDigits(selectedKeys.size)}
              </span>
            </div>
          )}
        </div>

        {/* Contextual Active Group Edit Bar */}
        {!isReadOnlyRecommended ? (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <input
              type="text"
              value={groupNameDraft}
              onChange={(e) => setGroupNameDraft(e.target.value)}
              placeholder={targetGroupId === 'new' ? 'نام گروه جدید را وارد کنید...' : 'نام گروه'}
              className="flex-1 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs font-bold text-slate-800 dark:text-white focus:border-[#0B1B36] focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
            />
            {activeTargetGroup && (
              <button
                type="button"
                onClick={handleDeleteGroup}
                title="حذف این گروه"
                className="h-8 w-8 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 hover:bg-rose-100 transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10.5px] font-bold text-amber-700 dark:text-amber-400 flex items-center justify-between gap-2">
            <span>گروه پیش‌فرض مدیریت (فقط خواندنی)</span>
            <button
              type="button"
              onClick={() => {
                setTargetGroupId('new');
                setGroupNameDraft('');
                setSelectedKeys(new Set());
              }}
              className="text-[#0B1B36] dark:text-white underline"
            >
              ساخت گروه شخصی
            </button>
          </div>
        )}
      </div>

      {/* 2. Compact Search + Selected Toggle + Country Pills + Sort */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجوی سرور، کشور یا کد..."
              className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pr-8 pl-7 text-xs font-medium text-slate-800 dark:text-white placeholder:text-slate-400 focus:border-[#0B1B36] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute left-2 top-2.5 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setOnlySelected((v) => !v)}
            className={`h-9 px-2.5 rounded-xl border text-[10.5px] font-bold flex items-center gap-1.5 shrink-0 transition ${
              onlySelected
                ? 'border-[#0B1B36] bg-[#0B1B36] text-white'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${onlySelected ? 'bg-emerald-400' : 'bg-slate-300 dark:bg-slate-600'}`} />
            <span className="tabular-nums">منتخب‌ها ({toFaDigits(selectedKeys.size)})</span>
          </button>
        </div>

        {/* Country Pills */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setCountryFilter('all')}
            className={`shrink-0 rounded-full px-2.5 py-1 text-[10.5px] font-bold transition ${
              countryFilter === 'all'
                ? 'bg-[#0B1B36] text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            همه ({toFaDigits(allServers.length)})
          </button>
          {countryStats.map(([country, info]) => (
            <button
              key={country}
              type="button"
              onClick={() => setCountryFilter(country)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[10.5px] font-bold transition ${
                countryFilter === country
                  ? 'bg-[#0B1B36] text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {info.flag} {country} ({toFaDigits(info.count)})
            </button>
          ))}
        </div>

        {/* Sort + Select All */}
        <div className="flex items-center justify-between gap-2 px-0.5 text-[10.5px]">
          <div className="flex items-center gap-1 font-bold">
            {[
              { id: 'ping', label: 'کمترین پینگ' },
              { id: 'price', label: 'ارزان‌ترین' },
              { id: 'uptime', label: 'آپتایم' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortBy(s.id as typeof sortBy)}
                className={`px-2 py-0.5 rounded-md transition ${
                  sortBy === s.id
                    ? 'bg-[#0B1B36] text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {!isReadOnlyRecommended && filteredServers.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              className="font-extrabold text-[#0B1B36] dark:text-indigo-400 hover:underline tabular-nums"
            >
              {allVisibleSelected
                ? `لغو انتخاب (${toFaDigits(filteredServers.length)})`
                : `انتخاب همه (${toFaDigits(filteredServers.length)})`}
            </button>
          )}
        </div>
      </div>

      {/* 3. Ultra-Compact Server List */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-2xs">
        {filteredServers.length === 0 ? (
          <div className="p-8 text-center text-xs font-bold text-slate-400 space-y-2">
            <Server className="h-6 w-6 mx-auto text-slate-300" />
            <p>سروری مطابق فیلتر انتخابی یافت نشد.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-x lg:divide-x-reverse divide-slate-100 dark:divide-slate-800">
            {filteredServers.map((srv) => {
              const isChecked = selectedKeys.has(srv.key);
              const isSaved = savedKeys.has(srv.key);
              return (
                <div
                  key={srv.key}
                  onClick={() => {
                    if (isReadOnlyRecommended) {
                      onNotify('warn', 'پکیج پیشنهادی مدیریت قابل ویرایش مستقیم نیست؛ روی «ساخت گروه شخصی» بزنید.');
                      return;
                    }
                    toggleServer(srv.key);
                  }}
                  className={`px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition select-none ${
                    isChecked
                      ? 'bg-[#0B1B36]/[0.035] dark:bg-indigo-950/30'
                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                  }`}
                >
                  {/* Right: Checkbox + Name + Micro Supplier Line */}
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div
                      className={`w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 transition ${
                        isChecked
                          ? 'bg-[#0B1B36] border-[#0B1B36] text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                      }`}
                    >
                      {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] font-bold text-slate-800 dark:text-slate-100 truncate leading-tight">
                        {srv.remark}
                      </div>
                      <div className="flex items-center gap-1 mt-0.5 text-[9.5px] text-slate-400 font-semibold leading-tight truncate">
                        {srv.supplierCode && (
                          <span dir="ltr" className="font-mono font-bold text-[#0B1B36]/80 dark:text-indigo-400 shrink-0">
                            [{srv.supplierCode}]
                          </span>
                        )}
                        <span className="truncate">{srv.panelName}</span>
                        {isSaved && (
                          <span title="ذخیره‌شده در این گروه" className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 mr-0.5" />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Left: Ping + Price */}
                  <div className="flex items-center gap-2.5 shrink-0 text-[10.5px] tabular-nums">
                    <span
                      dir="ltr"
                      className={`inline-flex items-center gap-1 font-bold ${
                        srv.ping > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${srv.ping > 0 ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                      {srv.ping > 0 ? `${srv.ping}ms` : 'TO'}
                    </span>
                    <span className="font-extrabold text-slate-700 dark:text-slate-200 w-14 text-left">
                      {faSlash(srv.price)} <span className="text-[9px] text-slate-400 font-normal">ت</span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Save Button */}
      {!isReadOnlyRecommended && (
        <div className="hidden lg:flex justify-end pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="h-10 px-6 rounded-xl bg-[#0B1B36] hover:bg-[#132D58] text-white text-xs font-extrabold shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 transition active:scale-[0.99]"
          >
            <Check className="h-4 w-4" />
            <span>
              {saving
                ? 'در حال ذخیره...'
                : targetGroupId === 'new'
                  ? `ساخت «${groupNameDraft.trim() || 'گروه جدید'}» با ${toFaDigits(selectedKeys.size)} سرور`
                  : `ذخیره ${toFaDigits(selectedKeys.size)} سرور در «${groupNameDraft.trim() || 'گروه'}»`}
            </span>
          </button>
        </div>
      )}

      {/* Mobile Sticky Save Bar */}
      {!isReadOnlyRecommended && (
        <div className="lg:hidden fixed bottom-[66px] inset-x-3 z-30">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="w-full h-10.5 py-2.5 rounded-2xl bg-[#0B1B36] hover:bg-[#132D58] text-white text-xs font-extrabold shadow-lg shadow-[#0B1B36]/20 flex items-center justify-center gap-2 disabled:opacity-50 transition active:scale-[0.99]"
          >
            <Check className="h-4 w-4" />
            <span>
              {saving
                ? 'در حال ذخیره...'
                : targetGroupId === 'new'
                  ? `ساخت «${groupNameDraft.trim() || 'گروه جدید'}» (${toFaDigits(selectedKeys.size)} سرور)`
                  : `ذخیره ${toFaDigits(selectedKeys.size)} سرور در «${groupNameDraft.trim() || 'گروه'}»`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
