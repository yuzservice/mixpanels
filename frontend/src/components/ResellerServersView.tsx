import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Globe,
  Layers,
  Plus,
  Search,
  Server,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { api, Panel, PanelGroup } from '../api/client';
import { SectionHeaderWithTutorial } from './SectionTutorialModal';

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

  const bestSummary = useMemo(() => {
    const pings = allServers.map((s) => s.ping).filter((x) => x > 0);
    const prices = allServers.map((s) => s.price).filter((x) => x > 0);
    return {
      minPing: pings.length > 0 ? Math.min(...pings) : 0,
      minPrice: prices.length > 0 ? Math.min(...prices) : 0,
    };
  }, [allServers]);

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

  const handleCloneRecommended = () => {
    const baseName = activeTargetGroup?.name || 'پکیج اختصاصی من';
    setTargetGroupId('new');
    setGroupNameDraft(`${baseName} (شخصی)`);
    onNotify('ok', 'سرورهای انتخاب‌شده کپی شدند؛ نام پکیج را تنظیم و دکمه ذخیره را بزنید.');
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
    <div className="space-y-4 pb-20 lg:pb-4">
      <SectionHeaderWithTutorial
        title="سرورها"
        intro="سرورهای دلخواه خود را بر اساس کشور، پینگ واقعی، آپتایم و تعرفه تیک بزنید و در پکیج‌های خود ذخیره کنید تا به منوی ساب اضافه شوند."
        sectionKey="marketplace"
      />

      {/* TOP 3 KPI CARDS */}
      <div className="grid grid-cols-3 gap-2.5 lg:gap-4 mp-stagger">
        <div className="soft-card rounded-[22px] p-3 lg:p-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] lg:text-[11px] font-semibold text-slate-400">کل سرورها</div>
            <div className="text-base lg:text-xl font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
              {toFaDigits(allServers.length)}
            </div>
          </div>
          <div className="w-8 h-8 lg:w-10 lg:h-10 rounded-xl lg:rounded-2xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
            <Globe className="h-4 w-4 lg:h-5 lg:w-5" />
          </div>
        </div>

        <div className="soft-card rounded-[22px] p-3 lg:p-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] lg:text-[11px] font-semibold text-slate-400">سرورهای منتخب</div>
            <div className="text-base lg:text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
              {toFaDigits(selectedKeys.size)} سرور
            </div>
          </div>
          <div className="w-8 h-8 lg:w-10 lg:h-10 rounded-xl lg:rounded-2xl bg-emerald-50 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <Check className="h-4 w-4 lg:h-5 lg:w-5" />
          </div>
        </div>

        <div className="soft-card rounded-[22px] p-3 lg:p-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] lg:text-[11px] font-semibold text-slate-400">بهترین پینگ / تعرفه</div>
            <div className="text-xs lg:text-sm font-black text-sky-600 dark:text-sky-400 tabular-nums truncate mt-0.5">
              {bestSummary.minPing > 0 ? `${toFaDigits(bestSummary.minPing)} ms` : '—'} • {bestSummary.minPrice > 0 ? `${faSlash(bestSummary.minPrice)} ت` : '—'}
            </div>
          </div>
          <div className="w-8 h-8 lg:w-10 lg:h-10 rounded-xl lg:rounded-2xl bg-sky-50 dark:bg-sky-500/20 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0">
            <Zap className="h-4 w-4 lg:h-5 lg:w-5" />
          </div>
        </div>
      </div>

      {/* MAIN 2-COLUMN WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
        {/* RIGHT COLUMN (4 cols, sticky): Package Target + Save + Country Filter */}
        <div className="lg:col-span-4 space-y-3.5 lg:sticky lg:top-20">
          {/* Package Target & Save Card */}
          <div className="soft-card rounded-[24px] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-indigo-500" />
                <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">پکیج مقصد (ارسال به ساب)</h3>
              </div>
              <span className="rounded-lg bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {toFaDigits(selectedKeys.size)} انتخاب‌شده
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <select
                value={targetGroupId}
                onChange={(e) => setTargetGroupId(e.target.value)}
                className="flex-1 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs font-bold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
              >
                {panelGroups.map((pg) => (
                  <option key={pg.id} value={pg.id}>
                    {pg.name} {pg.is_recommended ? '★ (پیشنهادی مدیریت)' : ''}
                  </option>
                ))}
                <option value="new">+ ساخت پکیج جدید</option>
              </select>
              {activeTargetGroup && !activeTargetGroup.is_recommended && (
                <button
                  type="button"
                  onClick={handleDeleteGroup}
                  title="حذف این پکیج"
                  className="h-9 w-9 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 hover:bg-rose-100 transition"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>

            {isReadOnlyRecommended ? (
              <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-3 space-y-2">
                <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  این پکیج پیشنهادی مدیریت است و برای ویرایش سرورها می‌توانید یک نسخه شخصی از آن بسازید.
                </p>
                <button
                  type="button"
                  onClick={handleCloneRecommended}
                  className="w-full h-9 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
                >
                  <Copy className="h-3.5 w-3.5" />
                  کپی به پکیج جدید قابل ویرایش
                </button>
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {targetGroupId === 'new' ? 'نام پکیج جدید' : 'نام پکیج'}
                  </label>
                  <input
                    type="text"
                    value={groupNameDraft}
                    onChange={(e) => setGroupNameDraft(e.target.value)}
                    placeholder="مثلاً: پکیج گیمینگ VIP"
                    className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="hidden lg:flex mp-btn-primary w-full h-10 rounded-xl text-xs font-extrabold text-white items-center justify-center gap-1.5 disabled:opacity-50 transition active:scale-[0.99]"
                >
                  {targetGroupId === 'new' ? <Plus className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                  <span>{saving ? 'در حال ذخیره...' : targetGroupId === 'new' ? 'ساخت پکیج و ارسال به ساب' : 'ذخیره سرورهای منتخب'}</span>
                </button>
              </>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOnlySelected((v) => !v)}
                className={`rounded-xl border py-2 text-[11px] font-bold transition ${
                  onlySelected
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-200'
                    : 'border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-slate-600 dark:text-slate-300'
                }`}
              >
                فقط انتخاب‌شده‌ها ({toFaDigits(selectedKeys.size)})
              </button>
              <button
                type="button"
                disabled={isReadOnlyRecommended}
                onClick={() => setSelectedKeys(new Set())}
                className="rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 py-2 text-[11px] font-bold text-rose-600 dark:text-rose-300 disabled:opacity-40 transition"
              >
                حذف همه تیک‌ها
              </button>
            </div>
          </div>

          {/* Country Filter Card */}
          <div className="soft-card rounded-[24px] p-3.5 lg:p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">فیلتر کشور</h3>
              {countryFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setCountryFilter('all')}
                  className="text-[10.5px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  نمایش همه
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:flex-wrap lg:overflow-visible lg:pb-0">
              <button
                type="button"
                onClick={() => setCountryFilter('all')}
                className={`shrink-0 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                  countryFilter === 'all'
                    ? 'mp-btn-primary text-white'
                    : 'bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                همه ({toFaDigits(allServers.length)})
              </button>
              {countryStats.map(([country, info]) => (
                <button
                  key={country}
                  type="button"
                  onClick={() => setCountryFilter(country)}
                  className={`shrink-0 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                    countryFilter === country
                      ? 'mp-btn-primary text-white'
                      : 'bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-indigo-300'
                  }`}
                >
                  {info.flag} {country} ({toFaDigits(info.count)})
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* LEFT COLUMN (8 cols): Search + Sort + Flat Servers List */}
        <div className="lg:col-span-8 soft-card rounded-[24px] overflow-hidden">
          <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جستجوی نام سرور، کشور یا کد تامین‌کننده..."
                className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pr-8 pl-7 text-xs focus:border-indigo-500 focus:outline-none"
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

            <div className="flex items-center gap-1.5 text-[10.5px] lg:text-[11px] font-bold">
              <span className="hidden sm:inline text-slate-400 ml-1">مرتب‌سازی:</span>
              {[
                { id: 'ping', label: 'پینگ (کمترین)' },
                { id: 'price', label: 'قیمت (ارزان‌ترین)' },
                { id: 'uptime', label: 'آپتایم (بیشترین)' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortBy(s.id as typeof sortBy)}
                  className={`rounded-xl px-2.5 lg:px-3 py-1.5 transition ${
                    sortBy === s.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Desktop Column Subheader */}
          <div className="hidden sm:flex px-4 py-2 bg-slate-50/40 dark:bg-slate-950/20 border-b border-slate-100 dark:border-slate-800 items-center justify-between text-[10.5px] font-bold text-slate-400">
            <span>انتخاب و نام سرور</span>
            <div className="flex items-center gap-6 pl-2">
              <span>تامین‌کننده / کد</span>
              <span>پینگ</span>
              <span>آپتایم</span>
              <span>تعرفه هر گیگ</span>
            </div>
          </div>

          {filteredServers.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400 space-y-2">
              <Server className="h-7 w-7 mx-auto text-slate-300" />
              <p>سروری مطابق فیلتر انتخابی یافت نشد.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredServers.map((srv) => {
                const isChecked = selectedKeys.has(srv.key);
                const isSaved = savedKeys.has(srv.key);
                return (
                  <label
                    key={srv.key}
                    className={`px-3.5 lg:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer transition ${
                      isChecked
                        ? 'bg-indigo-50/45 dark:bg-indigo-950/25 hover:bg-indigo-50/70'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isReadOnlyRecommended}
                        onChange={() => toggleServer(srv.key)}
                        className="w-4 h-4 accent-indigo-600 rounded shrink-0"
                      />
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{srv.remark}</span>
                        {isSaved && (
                          <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/80 dark:border-emerald-500/30 px-1.5 py-0.5 text-[9.5px] font-extrabold text-emerald-700 dark:text-emerald-300 shrink-0">
                            ذخیره‌شده
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-5 pr-6 sm:pr-0 shrink-0 tabular-nums text-[10.5px] lg:text-[11px]">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-200">
                        {srv.supplierCode && (
                          <span dir="ltr" className="font-mono text-indigo-600 dark:text-indigo-400">
                            [{srv.supplierCode}]
                          </span>
                        )}
                        <span>{srv.panelName}</span>
                      </span>
                      <span
                        dir="ltr"
                        className={`w-16 text-left inline-flex items-center justify-end gap-1 font-bold ${
                          srv.ping > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${srv.ping > 0 ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                        {srv.ping > 0 ? `${srv.ping} ms` : 'Timeout'}
                      </span>
                      <span className="w-12 text-center font-bold text-slate-600 dark:text-slate-300 inline-flex items-center justify-center gap-0.5">
                        <Activity className="h-3 w-3 text-slate-400 sm:hidden" />
                        {toFaDigits(srv.uptime.toFixed(0))}٪
                      </span>
                      <span className="w-20 text-left font-extrabold text-indigo-700 dark:text-indigo-300">
                        {faSlash(srv.price)} ت
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Sticky Save Bar */}
      {!isReadOnlyRecommended && (
        <div className="lg:hidden fixed bottom-[66px] inset-x-3 z-30">
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="mp-btn-primary w-full h-11 rounded-2xl text-xs font-extrabold text-white shadow-xl flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            <span>
              {saving
                ? 'در حال ذخیره...'
                : `ذخیره ${toFaDigits(selectedKeys.size)} سرور منتخب در منوی ساب`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
