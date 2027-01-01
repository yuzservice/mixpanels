import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Globe,
  LogIn,
  Megaphone,
  Minus,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { api, Panel, PanelGroup, ResellerGroup, SubDomain, WalletAccount } from '../api/client';
import AdminResellerGroupsCard from './AdminResellerGroupsCard';
import AdminAnnouncementsCard from './AdminAnnouncementsCard';
import AdminBackupCard from './AdminBackupCard';
import AdminSupportContactsCard from './AdminSupportContactsCard';
import AdminPaymentCardsCard from './AdminPaymentCardsCard';
import UsernameRuleCard from './UsernameRuleCard';

interface SyncErrItem {
  id: string;
  sub_user_id: string;
  username: string;
  panel_name: string;
  panel_type: string;
  sync_error: string;
  updated_at: string;
}

interface SyncQueueItem {
  id: string;
  sub_user_id: string;
  panel_id: string;
  panel_name: string;
  panel_type: string;
  username: string;
  action: string;
  status: string;
  attempts: number;
  last_error: string;
  next_retry_at: string;
  completed_at?: string;
  updated_at: string;
}

interface BulkJobItem {
  id: string;
  action: string;
  status: string;
  total_count: number;
  done_count: number;
  error_count: number;
  created_at: string;
}

interface Props {
  accounts: WalletAccount[];
  panels: Panel[];
  panelGroups?: PanelGroup[];
  usersCount: number;
  activeUsersCount: number;
  subDomains: SubDomain[];
  panelDomain: string;
  setPanelDomain: (v: string) => void;
  tgToken: string;
  setTgToken: (v: string) => void;
  tgApiBase: string;
  setTgApiBase: (v: string) => void;
  tgSupportUrl: string;
  setTgSupportUrl: (v: string) => void;
  tgMiniAppUrl: string;
  setTgMiniAppUrl: (v: string) => void;
  tgTokenMask: string;
  syncErrors: SyncErrItem[];
  bulkJobs: BulkJobItem[];
  syncQueue?: SyncQueueItem[];
  onRefreshSyncErrors: () => void;
  onNotify: (type: 'ok' | 'err' | 'warn', msg: string) => void;
  onRefreshAll: () => void;
  onNavigateTab: (tab: 'panels' | 'users' | 'wallet' | 'apikeys' | 'support') => void;
  onImpersonate?: (account: WalletAccount, token: string) => void;
  section?: 'overview' | 'members' | 'reseller_groups' | 'domains' | 'content' | 'system' | 'logs' | 'finance';
  onNavigateSection?: (sec: 'overview' | 'members' | 'reseller_groups' | 'domains' | 'content' | 'system' | 'logs' | 'finance') => void;
  financeSlot?: React.ReactNode;
}

const toFaDigits = (val: string | number) =>
  String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

const faSlash = (n: number) =>
  toFaDigits(Math.round(n).toLocaleString('en-US')).replace(/,/g, '/');

function formatBytes(b: number): string {
  if (!b) return '۰ بایت';
  const u = ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت', 'ترابایت'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  return `${toFaDigits((b / Math.pow(1024, i)).toFixed(2))} ${u[i]}`;
}

export default function SuperAdminView({
  accounts,
  panels,
  panelGroups = [],
  usersCount,
  activeUsersCount,
  subDomains,
  panelDomain,
  setPanelDomain,
  tgToken,
  setTgToken,
  tgApiBase,
  setTgApiBase,
  tgSupportUrl,
  setTgSupportUrl,
  tgMiniAppUrl,
  setTgMiniAppUrl,
  tgTokenMask,
  syncErrors,
  bulkJobs,
  syncQueue = [],
  onRefreshSyncErrors,
  onNotify,
  onRefreshAll,
  onNavigateTab,
  onImpersonate,
  section,
  onNavigateSection,
  financeSlot,
}: Props) {
  const [subTab, setSubTab] = useState<'overview' | 'resellers' | 'domains' | 'content' | 'system' | 'logs'>('overview');
  const activeSection = section || (subTab === 'resellers' ? 'members' : subTab);
  const goToSection = (sec: 'overview' | 'members' | 'reseller_groups' | 'domains' | 'content' | 'system' | 'logs' | 'finance') => {
    if (onNavigateSection) {
      onNavigateSection(sec);
    } else if (sec === 'members' || sec === 'reseller_groups') {
      setSubTab('resellers');
    } else if (sec !== 'finance') {
      setSubTab(sec);
    }
    if (sec === 'logs') onRefreshSyncErrors();
  };
  const [logFilter, setLogFilter] = useState<'all' | 'pending' | 'completed' | 'errors'>('all');
  const [sdDomain, setSdDomain] = useState('');
  const [sdMaxUsers, setSdMaxUsers] = useState('100');
  const [accSearch, setAccSearch] = useState('');
  const [accRoleFilter, setAccRoleFilter] = useState<'all' | 'reseller' | 'supplier' | 'superadmin' | 'pending'>('all');
  const [editingAcc, setEditingAcc] = useState<WalletAccount | null>(null);
  const [editTab, setEditTab] = useState<'info' | 'wallet'>('info');
  const [editForm, setEditForm] = useState({
    name: '',
    mobile: '',
    telegram_username: '',
    password: '',
    negative_grace_limit: '0',
    reseller_group_id: '',
    is_active: true,
    suspend_users: false,
    resume_users: false,
  });
  const [editSaving, setEditSaving] = useState(false);
  const [walletMode, setWalletMode] = useState<'add' | 'deduct'>('add');
  const [walletAmount, setWalletAmount] = useState('');
  const [walletDesc, setWalletDesc] = useState('');
  const [walletSaving, setWalletSaving] = useState(false);
  const [impersonatingId, setImpersonatingId] = useState<string | null>(null);
  const [grantingRole, setGrantingRole] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: '',
    mobile: '',
    telegram_username: '',
    password: '',
    role: 'reseller' as 'reseller' | 'supplier' | 'superadmin',
    negative_grace_limit: '0',
    reseller_group_id: '',
  });
  const [createSaving, setCreateSaving] = useState(false);
  const superAdminAcc = accounts.find((a) => a.role === 'superadmin');
  const [myNewName, setMyNewName] = useState('');
  const [myNewPass, setMyNewPass] = useState('');
  const [resellerGroups, setResellerGroups] = useState<ResellerGroup[]>([]);
  const [pendingGroupMap, setPendingGroupMap] = useState<Record<string, string>>({});

  const findSiblingAccount = (acc: WalletAccount): WalletAccount | undefined => {
    if (acc.role !== 'reseller' && acc.role !== 'supplier') return undefined;
    const targetRole = acc.role === 'reseller' ? 'supplier' : 'reseller';
    const baseName = acc.name.replace(/_(reseller|supplier)$/i, '');
    return accounts.find(
      (x) =>
        x.id !== acc.id &&
        x.role === targetRole &&
        ((acc.mobile && x.mobile === acc.mobile) ||
          (acc.telegram_username &&
            x.telegram_username &&
            x.telegram_username.toLowerCase() === acc.telegram_username.toLowerCase()) ||
          x.name === acc.name ||
          x.name === `${baseName}_${targetRole}` ||
          x.name === baseName),
    );
  };

  const openEditMember = (a: WalletAccount, initialTab: 'info' | 'wallet' = 'info') => {
    setEditingAcc(a);
    setEditTab(initialTab);
    setEditForm({
      name: a.name || '',
      mobile: a.mobile || '',
      telegram_username: a.telegram_username || '',
      password: '',
      negative_grace_limit: String(a.negative_grace_limit || 0),
      reseller_group_id: a.reseller_group_id || '',
      is_active: a.is_active,
      suspend_users: false,
      resume_users: false,
    });
    setWalletMode('add');
    setWalletAmount('');
    setWalletDesc('');
  };

  useEffect(() => {
    api.adminListResellerGroups().then(setResellerGroups).catch(() => {});
  }, [accounts.length]);

  useEffect(() => {
    if (activeSection === 'logs') {
      onRefreshSyncErrors();
    }
  }, [activeSection]);

  const pendingAccounts = accounts.filter((a) => !a.is_active && a.role !== 'superadmin');
  const resellers = accounts.filter((a) => a.role === 'reseller');
  const totalResellerBalance = resellers.reduce((s, a) => s + (a.wallet_balance || 0), 0);
  const totalConsumed = accounts.reduce((s, a) => s + (a.total_consumed_bytes || 0), 0);
  const healthyPanels = panels.filter((p) => p.quality_status !== 'down').length;
  const unhealthyPanels = panels.length - healthyPanels;
  const topResellers = [...resellers].sort((a, b) => (b.total_consumed_bytes || 0) - (a.total_consumed_bytes || 0)).slice(0, 4);
  const maxConsumed = topResellers[0]?.total_consumed_bytes || 1;

  return (
    <div className="mx-auto max-w-2xl lg:max-w-none space-y-4">
      {!section && (
        <div className="grid grid-cols-6 gap-1 rounded-2xl bg-slate-200/70 dark:bg-slate-900 p-1 text-[10px] sm:text-[10.5px]">
          {[
            { k: 'overview', l: 'داشبورد', Icon: Activity },
            { k: 'resellers', l: 'همکاران', Icon: Users },
            { k: 'domains', l: 'دامنه‌ها', Icon: Globe },
            { k: 'content', l: 'محتوا', Icon: Megaphone },
            { k: 'system', l: 'سیستم', Icon: Settings },
            { k: 'logs', l: 'لاگ‌ها', Icon: AlertTriangle },
          ].map(({ k, l, Icon }) => {
            const active = subTab === k;
            const hasAlert = k === 'logs' && (syncErrors.length > 0 || syncQueue.some((q) => q.status === 'pending'));
            return (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setSubTab(k as typeof subTab);
                  if (k === 'logs') onRefreshSyncErrors();
                }}
                className={`relative flex flex-col sm:flex-row items-center justify-center gap-1 rounded-xl py-1.5 px-1 transition ${
                  active
                    ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white font-extrabold shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 font-semibold hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{l}</span>
                {hasAlert && <span className="absolute top-1 left-1 w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />}
              </button>
            );
          })}
        </div>
      )}

      {/* ==================== SUBTAB 1: OVERVIEW ==================== */}
      {activeSection === 'overview' && (
        <div className="space-y-4 mp-stagger">
          {/* Desktop Split Row: Hero Wave Card + 3 Action KPI Cards */}
          <div className="grid lg:grid-cols-12 gap-4 items-stretch">
          {/* Hero Wave Card */}
          <div className="lg:col-span-6 mp-wave-card relative overflow-hidden rounded-[26px] p-5 text-white flex flex-col justify-between">
            <div className="mp-orb-float pointer-events-none absolute -top-10 -left-10 h-32 w-32 rounded-full bg-cyan-300/20 blur-2xl" />
            <svg className="pointer-events-none absolute inset-x-0 bottom-0 h-16 w-full opacity-25" viewBox="0 0 400 80" preserveAspectRatio="none">
              <path className="mp-wave-flow" d="M0 55 Q 80 20 160 48 T 320 38 T 400 50" fill="none" stroke="white" strokeWidth="2" />
              <path className="mp-wave-flow" d="M0 68 Q 100 35 200 60 T 400 45" fill="none" stroke="#a5f3fc" strokeWidth="1.5" style={{ animationDuration: '19s' }} />
            </svg>

            <div className="relative flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] text-sky-100/85 font-medium">مجموع تراز کیف پول همکاران</div>
                <div className="text-2xl font-black mt-1 tabular-nums">
                  {faSlash(totalResellerBalance)} <span className="text-xs font-bold text-sky-200">تومان</span>
                </div>
              </div>
              <span className="rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-bold backdrop-blur border border-white/15">
                مصرف کل: {formatBytes(totalConsumed)}
              </span>
            </div>

            <div className="relative grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-white/15 text-center tabular-nums">
              <div>
                <div className="text-base font-extrabold">{toFaDigits(activeUsersCount)} / {toFaDigits(usersCount)}</div>
                <div className="text-[10px] text-sky-100/80">کاربران فعال</div>
              </div>
              <div>
                <div className="text-base font-extrabold">{toFaDigits(resellers.length)}</div>
                <div className="text-[10px] text-sky-100/80">همکار فروش</div>
              </div>
              <div>
                <div className="text-base font-extrabold">{toFaDigits(healthyPanels)} / {toFaDigits(panels.length)}</div>
                <div className="text-[10px] text-sky-100/80">پنل‌های سالم</div>
              </div>
            </div>
          </div>

          {/* 3 Compact Action KPI Cards */}
          <div className="lg:col-span-6 grid grid-cols-3 gap-2.5 lg:gap-4">
            <button
              type="button"
              onClick={() => goToSection('members')}
              className="rounded-2xl p-3 bg-gradient-to-br from-amber-50/90 to-white dark:from-amber-950/40 dark:to-slate-900 border border-amber-100/90 dark:border-amber-500/30 shadow-xs text-right flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-xl bg-amber-100/80 dark:bg-amber-500/20 text-amber-600 dark:text-amber-300 flex items-center justify-center">
                  <UserCheck className="h-4 w-4 mp-float" />
                </div>
                {pendingAccounts.length > 0 && <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />}
              </div>
              <div>
                <div className="text-lg font-extrabold text-amber-700 dark:text-amber-300 leading-none tabular-nums">
                  {toFaDigits(pendingAccounts.length)}
                </div>
                <div className="text-[10px] font-semibold text-amber-600/85 mt-1">در انتظار تایید</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => goToSection('logs')}
              className="rounded-2xl p-3 bg-gradient-to-br from-rose-50/90 to-white dark:from-rose-950/40 dark:to-slate-900 border border-rose-100/90 dark:border-rose-500/30 shadow-xs text-right flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-xl bg-rose-100/80 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300 flex items-center justify-center">
                  <AlertTriangle className="h-4 w-4 mp-float" />
                </div>
                {(syncErrors.length > 0 || syncQueue.some((q) => q.status === 'pending')) && (
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                )}
              </div>
              <div>
                <div className="text-lg font-extrabold text-rose-700 dark:text-rose-300 leading-none tabular-nums">
                  {toFaDigits(syncErrors.length + syncQueue.filter((q) => q.status === 'pending').length)}
                </div>
                <div className="text-[10px] font-semibold text-rose-600/85 mt-1">صف و خطای سینک</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('panels')}
              className="rounded-2xl p-3 bg-gradient-to-br from-indigo-50/90 to-white dark:from-indigo-950/40 dark:to-slate-900 border border-indigo-100/90 dark:border-indigo-500/30 shadow-xs text-right flex flex-col justify-between space-y-2 hover:-translate-y-0.5 transition"
            >
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-xl bg-indigo-100/80 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                  <Server className="h-4 w-4 mp-float" />
                </div>
                <span className={`w-2 h-2 rounded-full ${unhealthyPanels > 0 ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'}`} />
              </div>
              <div>
                <div className="text-lg font-extrabold text-indigo-700 dark:text-indigo-300 leading-none tabular-nums">
                  {toFaDigits(unhealthyPanels)}
                </div>
                <div className="text-[10px] font-semibold text-indigo-600/85 mt-1">پنل قطع / کند</div>
              </div>
            </button>
          </div>
          </div>

          {/* Pending Account Approvals Quick Card */}
          {pendingAccounts.length > 0 && (
            <div className="soft-card rounded-[24px] overflow-hidden border border-amber-500/30">
              <div className="px-4 py-2.5 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/60 dark:border-amber-500/20 flex items-center justify-between">
                <span className="text-xs font-extrabold text-amber-800 dark:text-amber-200">
                  درخواست‌های نمایندگی در انتظار تایید ({toFaDigits(pendingAccounts.length)})
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {pendingAccounts.map((a) => {
                  const defaultGroupId =
                    resellerGroups.find((g) => g.is_default)?.id || resellerGroups[0]?.id || '';
                  const selectedGroupId =
                    pendingGroupMap[a.id] ?? a.reseller_group_id ?? defaultGroupId;
                  return (
                    <div key={a.id} className="px-4 py-3 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-extrabold text-slate-900 dark:text-white">{a.name}</span>
                            <span className="rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-400 px-2 py-0.5 text-[10px] font-bold">
                              {a.role === 'supplier' ? 'تامین‌کننده' : 'همکار فروش'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                            {a.telegram_username && (
                              <span dir="ltr" className="font-mono text-indigo-600 dark:text-indigo-400">
                                @{a.telegram_username}
                              </span>
                            )}
                            {a.mobile && (
                              <a href={`tel:${a.mobile}`} dir="ltr" className="font-mono hover:underline">
                                {a.mobile}
                              </a>
                            )}
                            {(a.active_market_users ?? 0) > 0 && (
                              <span>کاربر فعال بازار: {toFaDigits(a.active_market_users || 0)}</span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.adminUpdateAccount(a.id, {
                                negative_grace_limit: a.negative_grace_limit,
                                is_active: true,
                              });
                              if (a.role === 'reseller' && selectedGroupId) {
                                await api.adminAssignResellerGroup(a.id, selectedGroupId);
                              }
                              onNotify('ok', `اکانت ${a.name} تایید و فعال شد.`);
                              onRefreshAll();
                            } catch (err) {
                              onNotify('err', err instanceof Error ? err.message : 'خطا');
                            }
                          }}
                          className="shrink-0 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 text-[11px] font-bold"
                        >
                          تایید و فعال‌سازی
                        </button>
                      </div>
                      {a.role === 'reseller' && resellerGroups.length > 0 && (
                        <div className="flex items-center gap-2 pt-1">
                          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                            گروه همکاری:
                          </span>
                          <select
                            value={selectedGroupId}
                            onChange={(e) =>
                              setPendingGroupMap((prev) => ({ ...prev, [a.id]: e.target.value }))
                            }
                            className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-800 dark:text-slate-100 outline-none"
                          >
                            {resellerGroups.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name} (+{toFaDigits(Number((g.profit_rate * 100).toFixed(1)))}٪)
                                {g.welcome_credit > 0 ? ` • هدیه ${faSlash(g.welcome_credit)} ت` : ''}
                                {g.is_default ? ' • پیش‌فرض' : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!section && financeSlot}

          {/* Top Resellers Leaderboard */}
          {topResellers.length > 0 && (
            <div className="soft-card rounded-[24px] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold">برترین همکاران فروش</h3>
                <span className="text-[10px] text-indigo-500 font-bold">بر اساس حجم مصرف</span>
              </div>
              <div className="space-y-2 text-[11px] tabular-nums">
                {topResellers.map((r, idx) => {
                  const pct = Math.max(8, Math.round(((r.total_consumed_bytes || 0) / maxConsumed) * 100));
                  return (
                    <div key={r.id} className="space-y-1">
                      <div className="flex justify-between font-bold">
                        <span>{toFaDigits(idx + 1)}. {r.name}</span>
                        <span className="text-indigo-600 dark:text-indigo-300">{formatBytes(r.total_consumed_bytes || 0)}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-gradient-to-l from-indigo-600 to-sky-500 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sync Errors, Durable Queue & Bulk Jobs Monitor */}
          <div className="soft-card rounded-[24px] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-extrabold">صف همگام‌سازی و خطاهای API</h3>
                {syncQueue.filter((q) => q.status === 'pending').length > 0 && (
                  <span className="rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 px-2 py-0.5 text-[10px] font-extrabold tabular-nums">
                    {toFaDigits(syncQueue.filter((q) => q.status === 'pending').length)} در انتظار
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onRefreshSyncErrors}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[10.5px] font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className="h-3 w-3" /> بروزرسانی
              </button>
            </div>

            {syncQueue.length > 0 && (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {syncQueue.slice(0, 20).map((q) => {
                  const actionFa =
                    q.action === 'disable'
                      ? 'غیرفعال‌سازی'
                      : q.action === 'enable'
                        ? 'فعال‌سازی'
                        : q.action === 'update_limits'
                          ? 'بروزرسانی حجم/زمان'
                          : q.action === 'delete'
                            ? 'حذف از پنل'
                            : q.action;
                  const isPending = q.status === 'pending';
                  return (
                    <div
                      key={q.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                        isPending
                          ? 'border-amber-500/30 bg-amber-50/40 dark:bg-slate-950'
                          : 'border-emerald-500/20 bg-emerald-50/30 dark:bg-slate-950/60'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap font-bold">
                          <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ${isPending ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'}`}>
                            {actionFa}
                          </span>
                          <span dir="ltr" className="truncate">{q.username || '—'}</span>
                          <span className="text-slate-400">•</span>
                          <span className="text-sky-600 dark:text-sky-300 truncate">{q.panel_name}</span>
                          <span className="text-[9.5px] text-slate-400 tabular-nums">
                            ({isPending ? `تلاش ${toFaDigits(q.attempts)}` : 'تکمیل شد'})
                          </span>
                        </div>
                        {q.last_error && (
                          <div dir="ltr" className="text-[10px] text-rose-500 truncate text-right mt-0.5">
                            {q.last_error}
                          </div>
                        )}
                      </div>
                      {isPending && (
                        <button
                          type="button"
                          onClick={() =>
                            api.adminRetrySyncQueueItem(q.id)
                              .then(() => {
                                onNotify('ok', `عملیات ${actionFa} برای ${q.username} با موفقیت اجرا شد.`);
                                onRefreshSyncErrors();
                              })
                              .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا'))
                          }
                          className="rounded-lg bg-[#0B1B36] text-white px-2.5 py-1 text-[10px] font-bold shrink-0 hover:bg-[#132D58]"
                        >
                          اجرای فوری
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {syncErrors.length === 0 && syncQueue.length === 0 ? (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 py-1">
                <CheckCircle2 className="h-4 w-4" /> هیچ خطای سینک یا عملیات معلقی وجود ندارد.
              </div>
            ) : syncErrors.length > 0 ? (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {syncErrors.map((se) => (
                  <div key={se.id} className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/25 bg-rose-50/40 dark:bg-slate-950 px-3 py-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="font-bold truncate">
                        <span dir="ltr">{se.username}</span> • <span className="text-sky-600 dark:text-sky-300">{se.panel_name}</span>
                      </div>
                      <div dir="ltr" className="text-[10px] text-rose-500 truncate text-right">{se.sync_error}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        api.adminRetryUserSync(se.sub_user_id)
                          .then(() => {
                            onNotify('ok', `سینک مجدد ${se.username} انجام شد.`);
                            onRefreshSyncErrors();
                          })
                          .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا'))
                      }
                      className="rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 px-2 py-1 text-[10px] font-bold shrink-0"
                    >
                      تلاش مجدد
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            {bulkJobs.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1 text-[10.5px] tabular-nums">
                {bulkJobs.slice(0, 5).map((bj) => (
                  <div key={bj.id} className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>{bj.action}</span>
                    <span>
                      {toFaDigits(bj.done_count)}/{toFaDigits(bj.total_count)} • خطا: <strong className={bj.error_count > 0 ? 'text-rose-500' : 'text-emerald-500'}>{toFaDigits(bj.error_count)}</strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== SECTION: RESELLER GROUPS ==================== */}
      {activeSection === 'reseller_groups' && (
        <div className="space-y-3.5 mp-stagger">
          <AdminResellerGroupsCard accounts={accounts} panels={panels} panelGroups={panelGroups} onNotify={onNotify} onRefreshAccounts={onRefreshAll} />
        </div>
      )}

      {/* ==================== SECTION: FINANCE (PENDING TOPUPS / PAYOUTS / CARDS) ==================== */}
      {activeSection === 'finance' && (
        <div className="space-y-3.5 mp-stagger">
          {financeSlot}
        </div>
      )}

      {/* ==================== SUBTAB 2: RESELLERS & MEMBERS ==================== */}
      {activeSection === 'members' && (
        <div className="space-y-3.5 mp-stagger">
          {!section && (
            <AdminResellerGroupsCard accounts={accounts} panels={panels} panelGroups={panelGroups} onNotify={onNotify} onRefreshAccounts={onRefreshAll} />
          )}

          <div className="soft-card rounded-[24px] overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/60 dark:bg-slate-950/40">
              <div className="flex items-center gap-2.5">
                <div>
                  <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">
                    مدیریت کاربران و همکاران ({toFaDigits(accounts.length)})
                  </h3>
                  <p className="text-[10.5px] text-slate-400 mt-0.5">
                    لیست فشرده اعضا • مدیریت دسترسی، کیف پول، ورود سریع و تعلیق هوشمند
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={accSearch}
                    onChange={(e) => setAccSearch(e.target.value)}
                    placeholder="جستجوی نام، تلگرام یا موبایل..."
                    className="h-8 w-48 sm:w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pr-8 pl-3 text-[11px] focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="inline-flex flex-wrap rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 text-[10.5px] font-bold">
                  {[
                    { k: 'all', l: 'همه' },
                    { k: 'reseller', l: 'همکاران' },
                    { k: 'supplier', l: 'تامین‌کننده‌ها' },
                    { k: 'pending', l: `در انتظار (${toFaDigits(pendingAccounts.length)})` },
                    { k: 'superadmin', l: 'سوپرادمین' },
                  ].map((f) => (
                    <button
                      key={f.k}
                      type="button"
                      onClick={() => setAccRoleFilter(f.k as typeof accRoleFilter)}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        accRoleFilter === f.k
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {f.l}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCreateForm({
                      name: '',
                      mobile: '',
                      telegram_username: '',
                      password: '',
                      role: 'reseller',
                      negative_grace_limit: '0',
                      reseller_group_id: '',
                    });
                    setCreateOpen(true);
                  }}
                  className="mp-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3 h-8 text-[11px] font-extrabold text-white shadow-sm"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  عضو جدید
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {accounts
                .filter((a) => {
                  if (accRoleFilter === 'pending') {
                    if (a.is_active || a.role === 'superadmin') return false;
                  } else if (accRoleFilter !== 'all' && a.role !== accRoleFilter) {
                    return false;
                  }
                  const q = accSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    a.name.toLowerCase().includes(q) ||
                    (a.telegram_username || '').toLowerCase().includes(q) ||
                    (a.mobile || '').toLowerCase().includes(q) ||
                    (a.email || '').toLowerCase().includes(q)
                  );
                })
                .map((a) => (
                  <div
                    key={a.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-900/50 transition"
                  >
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                      <span
                        className={`mt-1 sm:mt-0 w-2.5 h-2.5 rounded-full shrink-0 ${
                          a.is_active ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'
                        }`}
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{a.name}</span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[9.5px] font-bold ${
                              a.role === 'superadmin'
                                ? 'bg-rose-50 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300'
                                : a.role === 'supplier'
                                  ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                  : 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300'
                            }`}
                          >
                            {a.role === 'superadmin' ? 'سوپرادمین' : a.role === 'supplier' ? 'تامین‌کننده' : 'همکار فروش'}
                          </span>
                          {findSiblingAccount(a) && (
                            <span
                              className={`rounded-md px-2 py-0.5 text-[9.5px] font-bold ${
                                a.role === 'reseller'
                                  ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                  : 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300'
                              }`}
                            >
                              {a.role === 'reseller' ? 'تامین‌کننده' : 'همکار فروش'}
                            </span>
                          )}
                          {!a.is_active && (
                            <span className="rounded-md bg-amber-100 dark:bg-amber-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700 dark:text-amber-300">
                              غیرفعال / در انتظار
                            </span>
                          )}
                          {a.reseller_group_name && (
                            <span className="rounded-md bg-emerald-50 dark:bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
                              {a.reseller_group_name}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-slate-400">
                          {a.mobile && (
                            <span dir="ltr" className="tabular-nums font-medium text-slate-500 dark:text-slate-400">
                              {a.mobile}
                            </span>
                          )}
                          {a.telegram_username && (
                            <span dir="ltr" className="font-mono text-sky-600 dark:text-sky-400">
                              @{a.telegram_username.replace(/^@/, '')}
                            </span>
                          )}
                          <span className="tabular-nums">مصرف: {formatBytes(a.total_consumed_bytes || 0)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
                      <div className="text-left sm:text-right pl-1">
                        <div className="text-xs font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {faSlash(a.wallet_balance)} ت
                        </div>
                        {a.negative_grace_limit > 0 && (
                          <div className="text-[9.5px] text-slate-400 tabular-nums">
                            اعتبار منفی: {faSlash(a.negative_grace_limit)} ت
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {!a.is_active && a.role !== 'superadmin' && (
                          <button
                            type="button"
                            onClick={() =>
                              api
                                .adminUpdateAccount(a.id, {
                                  negative_grace_limit: a.negative_grace_limit || 0,
                                  is_active: true,
                                })
                                .then(() => {
                                  onNotify('ok', `اکانت ${a.name} تایید و فعال شد.`);
                                  onRefreshAll();
                                })
                                .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا'))
                            }
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 h-8 text-[10.5px] font-bold transition"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            تایید فوری
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditMember(a, 'wallet')}
                          title="شارژ / کسر کیف پول"
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 dark:border-emerald-700/60 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 px-2.5 h-8 text-[10.5px] font-bold transition"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          کیف پول
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditMember(a, 'info')}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 px-3 h-8 text-[10.5px] font-bold transition"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          مدیریت
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          {/* ==================== MODAL: CREATE NEW MEMBER ==================== */}
          {createOpen &&
            createPortal(
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
              <div className="w-full max-w-md rounded-[24px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-indigo-600" />
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">افزودن عضو جدید</h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCreateOpen(false)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!createForm.mobile.trim() || createForm.password.length < 6) {
                      onNotify('err', 'شماره موبایل و رمز عبور (حداقل ۶ کاراکتر) الزامی است.');
                      return;
                    }
                    setCreateSaving(true);
                    api
                      .adminCreateAccount({
                        name: createForm.name.trim(),
                        mobile: createForm.mobile.trim(),
                        telegram_username: createForm.telegram_username.trim() || undefined,
                        password: createForm.password,
                        role: createForm.role,
                        negative_grace_limit: Number(createForm.negative_grace_limit) || 0,
                        reseller_group_id: createForm.role === 'reseller' ? createForm.reseller_group_id || undefined : undefined,
                      })
                      .then(() => {
                        onNotify('ok', 'عضو جدید با موفقیت ساخته و فعال شد.');
                        setCreateOpen(false);
                        onRefreshAll();
                      })
                      .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا در ساخت عضو'))
                      .finally(() => setCreateSaving(false));
                  }}
                  className="p-5 space-y-3"
                >
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-500 mb-1">نام نمایشی</label>
                      <input
                        value={createForm.name}
                        onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
                        placeholder="مثلاً: علی رضایی"
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-500 mb-1">نقش کاربری</label>
                      <select
                        value={createForm.role}
                        onChange={(e) => setCreateForm((p) => ({ ...p, role: e.target.value as 'reseller' | 'supplier' | 'superadmin' }))}
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs font-bold"
                      >
                        <option value="reseller">همکار فروش</option>
                        <option value="supplier">تامین‌کننده</option>
                        <option value="superadmin">سوپرادمین</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-500 mb-1">شماره موبایل *</label>
                      <input
                        dir="ltr"
                        required
                        value={createForm.mobile}
                        onChange={(e) => setCreateForm((p) => ({ ...p, mobile: e.target.value }))}
                        placeholder="0912..."
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-left tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-500 mb-1">آیدی تلگرام</label>
                      <input
                        dir="ltr"
                        value={createForm.telegram_username}
                        onChange={(e) => setCreateForm((p) => ({ ...p, telegram_username: e.target.value }))}
                        placeholder="@username"
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-left font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-500 mb-1">رمز عبور *</label>
                      <input
                        dir="ltr"
                        type="password"
                        required
                        minLength={6}
                        value={createForm.password}
                        onChange={(e) => setCreateForm((p) => ({ ...p, password: e.target.value }))}
                        placeholder="حداقل ۶ کاراکتر"
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-left"
                      />
                    </div>
                    {createForm.role !== 'superadmin' && (
                      <div>
                        <label className="block text-[10.5px] font-bold text-slate-500 mb-1">سقف اعتبار منفی (تومان)</label>
                        <input
                          dir="ltr"
                          type="number"
                          value={createForm.negative_grace_limit}
                          onChange={(e) => setCreateForm((p) => ({ ...p, negative_grace_limit: e.target.value }))}
                          className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-left tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                  {createForm.role === 'reseller' && resellerGroups.length > 0 && (
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-500 mb-1">گروه همکاری</label>
                      <select
                        value={createForm.reseller_group_id}
                        onChange={(e) => setCreateForm((p) => ({ ...p, reseller_group_id: e.target.value }))}
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs font-bold"
                      >
                        <option value="">پیش‌فرض</option>
                        {resellerGroups.map((rg) => (
                          <option key={rg.id} value={rg.id}>
                            {rg.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="pt-2 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setCreateOpen(false)}
                      className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                    >
                      انصراف
                    </button>
                    <button
                      type="submit"
                      disabled={createSaving}
                      className="mp-btn-primary h-9 px-5 rounded-xl text-xs font-extrabold text-white disabled:opacity-50"
                    >
                      {createSaving ? 'در حال ثبت...' : 'ساخت و فعال‌سازی'}
                    </button>
                  </div>
                </form>
              </div>
            </div>,
              document.body,
            )}

          {/* ==================== MODAL: EDIT MEMBER & WALLET (2 TABS) ==================== */}
          {editingAcc &&
            createPortal(
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
              <div className="w-full max-w-lg rounded-[24px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-950/40">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">{editingAcc.name}</h4>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          editingAcc.role === 'superadmin'
                            ? 'bg-rose-50 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300'
                            : editingAcc.role === 'supplier'
                              ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                              : 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300'
                        }`}
                      >
                        {editingAcc.role === 'superadmin' ? 'سوپرادمین' : editingAcc.role === 'supplier' ? 'تامین‌کننده' : 'همکار فروش'}
                      </span>
                      {findSiblingAccount(editingAcc) && (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            editingAcc.role === 'reseller'
                              ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                              : 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300'
                          }`}
                        >
                          {editingAcc.role === 'reseller' ? 'تامین‌کننده' : 'همکار فروش'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5">
                      {editingAcc.telegram_username && (
                        <a
                          href={`https://t.me/${editingAcc.telegram_username.replace(/^@/, '')}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-300 px-2 py-0.5 text-[10px] font-bold hover:bg-sky-100"
                        >
                          <Send className="w-3 h-3" />
                          تلگرام
                        </a>
                      )}
                      {editingAcc.mobile && (
                        <a
                          href={`tel:${editingAcc.mobile}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold hover:bg-emerald-100"
                        >
                          <Phone className="w-3 h-3" />
                          تماس
                        </a>
                      )}
                      {editingAcc.role !== 'superadmin' && onImpersonate && (
                        <button
                          type="button"
                          disabled={impersonatingId === editingAcc.id}
                          onClick={() => {
                            setImpersonatingId(editingAcc.id);
                            api
                              .adminImpersonateAccount(editingAcc.id)
                              .then((res) => {
                                setEditingAcc(null);
                                onImpersonate(res.account, res.token);
                              })
                              .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا در ورود با اکانت'))
                              .finally(() => setImpersonatingId(null));
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0B1B36] hover:bg-[#132D58] dark:bg-indigo-600 text-white px-2.5 py-1 text-[10.5px] font-bold shadow-xs transition disabled:opacity-50"
                        >
                          <LogIn className="w-3 h-3" />
                          {impersonatingId === editingAcc.id
                            ? 'در حال ورود...'
                            : editingAcc.role === 'supplier'
                              ? 'ورود با اکانت تامین‌کننده'
                              : 'ورود با اکانت همکار'}
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingAcc(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 self-start"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="px-5 pt-3 pb-0 border-b border-slate-100 dark:border-slate-800 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditTab('info')}
                    className={`pb-2.5 px-2 text-xs font-extrabold border-b-2 transition ${
                      editTab === 'info'
                        ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                        : 'border-transparent text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    اطلاعات و دسترسی
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditTab('wallet')}
                    className={`pb-2.5 px-2 text-xs font-extrabold border-b-2 transition ${
                      editTab === 'wallet'
                        ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400'
                        : 'border-transparent text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    شارژ / کسر کیف پول
                  </button>
                </div>

                <div className="p-5 overflow-y-auto">
                  {editTab === 'info' ? (
                    <div className="space-y-3.5">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[10.5px] font-bold text-slate-500 mb-1">نام کاربری</label>
                          <input
                            value={editForm.name}
                            onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                            className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-bold text-slate-500 mb-1">یوزرنیم تلگرام</label>
                          <input
                            dir="ltr"
                            value={editForm.telegram_username}
                            onChange={(e) => setEditForm((p) => ({ ...p, telegram_username: e.target.value }))}
                            placeholder="@username"
                            className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-left font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-bold text-slate-500 mb-1">شماره موبایل</label>
                          <input
                            dir="ltr"
                            value={editForm.mobile}
                            onChange={(e) => setEditForm((p) => ({ ...p, mobile: e.target.value }))}
                            placeholder="0912..."
                            className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-left tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-bold text-slate-500 mb-1">رمز جدید (اختیاری)</label>
                          <input
                            dir="ltr"
                            type="password"
                            autoComplete="new-password"
                            placeholder="••••••"
                            value={editForm.password}
                            onChange={(e) => setEditForm((p) => ({ ...p, password: e.target.value }))}
                            className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-left"
                          />
                        </div>
                        {editingAcc.role !== 'superadmin' && (
                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">سقف اعتبار منفی</label>
                            <input
                              dir="ltr"
                              type="number"
                              value={editForm.negative_grace_limit}
                              onChange={(e) => setEditForm((p) => ({ ...p, negative_grace_limit: e.target.value }))}
                              className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-left tabular-nums"
                            />
                          </div>
                        )}
                        {editingAcc.role === 'reseller' && resellerGroups.length > 0 && (
                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">گروه همکاری</label>
                            <select
                              value={editForm.reseller_group_id}
                              onChange={(e) => setEditForm((p) => ({ ...p, reseller_group_id: e.target.value }))}
                              className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs font-bold"
                            >
                              <option value="">پیش‌فرض</option>
                              {resellerGroups.map((rg) => (
                                <option key={rg.id} value={rg.id}>
                                  {rg.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      {editingAcc.role !== 'superadmin' && (
                        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3.5 space-y-2.5">
                          <label className="flex items-center justify-between cursor-pointer">
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                              وضعیت اکانت ({editForm.is_active ? 'فعال' : 'غیرفعال / مسدود'})
                            </span>
                            <input
                              type="checkbox"
                              checked={editForm.is_active}
                              onChange={(e) =>
                                setEditForm((p) => ({
                                  ...p,
                                  is_active: e.target.checked,
                                  suspend_users: e.target.checked ? false : p.suspend_users,
                                  resume_users: !e.target.checked ? false : p.resume_users,
                                }))
                              }
                              className="h-4 w-4 rounded accent-emerald-600"
                            />
                          </label>

                          {editingAcc.role === 'reseller' && !editForm.is_active && (
                            <label className="flex items-start gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editForm.suspend_users}
                                onChange={(e) => setEditForm((p) => ({ ...p, suspend_users: e.target.checked }))}
                                className="mt-0.5 h-4 w-4 rounded accent-rose-600"
                              />
                              <span className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold leading-relaxed">
                                تعلیق / قطع اشتراک تمام کاربران این همکار روی تمام پنل‌ها (اجرای آنی در صف پس‌زمینه)
                              </span>
                            </label>
                          )}

                          {editingAcc.role === 'reseller' && !editingAcc.is_active && editForm.is_active && (
                            <label className="flex items-start gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editForm.resume_users}
                                onChange={(e) => setEditForm((p) => ({ ...p, resume_users: e.target.checked }))}
                                className="mt-0.5 h-4 w-4 rounded accent-emerald-600"
                              />
                              <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold leading-relaxed">
                                فعال‌سازی مجدد کاربران این همکار روی تمام پنل‌ها
                              </span>
                            </label>
                          )}
                        </div>
                      )}

                      {(editingAcc.role === 'reseller' || editingAcc.role === 'supplier') && (() => {
                        const targetRole = editingAcc.role === 'reseller' ? 'supplier' : 'reseller';
                        const targetLabel = targetRole === 'supplier' ? 'تامین‌کننده' : 'همکار فروش';
                        const siblingAcc = findSiblingAccount(editingAcc);
                        return (
                          <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-950/20 p-3.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                                دسترسی دوم ({targetLabel})
                              </div>
                              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                                {siblingAcc
                                  ? `این کاربر هم‌اکنون دسترسی ${targetLabel} (${siblingAcc.name}) را نیز دارد و در پنل می‌تواند بین نقش‌ها جابه‌جا شود.`
                                  : `با یک کلیک اکانت ${targetLabel} با همین مشخصات و رمز برای این کاربر ساخته و فعال می‌شود.`}
                              </div>
                            </div>
                            {siblingAcc ? (
                              <button
                                type="button"
                                onClick={() => openEditMember(siblingAcc, 'info')}
                                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-3 h-8 text-[11px] font-bold transition shrink-0"
                              >
                                مدیریت اکانت {targetLabel}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={grantingRole}
                                onClick={() => {
                                  setGrantingRole(true);
                                  api
                                    .adminGrantRole(editingAcc.id, targetRole)
                                    .then(() => {
                                      onNotify('ok', `دسترسی ${targetLabel} برای ${editingAcc.name} فعال شد.`);
                                      onRefreshAll();
                                    })
                                    .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا در اعطای دسترسی'))
                                    .finally(() => setGrantingRole(false));
                                }}
                                className="rounded-xl bg-[#0B1B36] hover:bg-[#132D58] dark:bg-indigo-600 text-white px-3 h-8 text-[11px] font-bold transition shrink-0 disabled:opacity-50"
                              >
                                {grantingRole ? 'در حال فعال‌سازی...' : `+ اعطای دسترسی ${targetLabel}`}
                              </button>
                            )}
                          </div>
                        );
                      })()}

                      <div className="pt-2 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingAcc(null)}
                          className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                        >
                          بستن
                        </button>
                        <button
                          type="button"
                          disabled={editSaving}
                          onClick={async () => {
                            setEditSaving(true);
                            try {
                              await api.adminUpdateAccount(editingAcc.id, {
                                name: editForm.name.trim(),
                                telegram_username: editForm.telegram_username.trim(),
                                mobile: editForm.mobile.trim(),
                                password: editForm.password || undefined,
                                negative_grace_limit: Number(editForm.negative_grace_limit) || 0,
                                is_active: editForm.is_active,
                                suspend_users: editForm.suspend_users,
                                resume_users: editForm.resume_users,
                              });
                              if (
                                editingAcc.role === 'reseller' &&
                                editForm.reseller_group_id !== (editingAcc.reseller_group_id || '')
                              ) {
                                await api.adminAssignResellerGroup(editingAcc.id, editForm.reseller_group_id);
                              }
                              onNotify('ok', `تغییرات ${editForm.name.trim() || editingAcc.name} ذخیره شد.`);
                              setEditingAcc(null);
                              onRefreshAll();
                            } catch (err) {
                              onNotify('err', err instanceof Error ? err.message : 'خطا در ذخیره');
                            } finally {
                              setEditSaving(false);
                            }
                          }}
                          className="mp-btn-primary h-9 px-5 rounded-xl text-xs font-extrabold text-white disabled:opacity-50"
                        >
                          {editSaving ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500">موجودی فعلی کیف پول</span>
                        <span className="text-base font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {faSlash(editingAcc.wallet_balance)} تومان
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setWalletMode('add')}
                          className={`h-9 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 border transition ${
                            walletMode === 'add'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          افزایش موجودی
                        </button>
                        <button
                          type="button"
                          onClick={() => setWalletMode('deduct')}
                          className={`h-9 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 border transition ${
                            walletMode === 'deduct'
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <Minus className="w-3.5 h-3.5" />
                          کسر موجودی
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {[100000, 500000, 1000000, 5000000].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setWalletAmount(String(amt))}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-indigo-400 px-2.5 py-1 text-[11px] font-bold tabular-nums"
                          >
                            {faSlash(amt)} ت
                          </button>
                        ))}
                      </div>

                      <div>
                        <label className="block text-[10.5px] font-bold text-slate-500 mb-1">مبلغ (تومان)</label>
                        <input
                          dir="ltr"
                          type="number"
                          min={1}
                          value={walletAmount}
                          onChange={(e) => setWalletAmount(e.target.value)}
                          placeholder="مثلاً 500000"
                          className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs text-left font-bold tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block text-[10.5px] font-bold text-slate-500 mb-1">توضیحات / بابت</label>
                        <input
                          value={walletDesc}
                          onChange={(e) => setWalletDesc(e.target.value)}
                          placeholder={walletMode === 'add' ? 'شارژ دستی توسط مدیریت' : 'کسر دستی توسط مدیریت'}
                          className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs"
                        />
                      </div>

                      {(editingAcc.role === 'reseller' || editingAcc.role === 'supplier') && (() => {
                        const targetRole = editingAcc.role === 'reseller' ? 'supplier' : 'reseller';
                        const targetLabel = targetRole === 'supplier' ? 'تامین‌کننده' : 'همکار فروش';
                        const siblingAcc = findSiblingAccount(editingAcc);
                        return (
                          <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-950/20 p-3.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                                دسترسی دوم ({targetLabel})
                              </div>
                              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                                {siblingAcc
                                  ? `این کاربر هم‌اکنون دسترسی ${targetLabel} (${siblingAcc.name}) را نیز دارد و در پنل می‌تواند بین نقش‌ها جابه‌جا شود.`
                                  : `با یک کلیک اکانت ${targetLabel} با همین مشخصات و رمز برای این کاربر ساخته و فعال می‌شود.`}
                              </div>
                            </div>
                            {siblingAcc ? (
                              <button
                                type="button"
                                onClick={() => openEditMember(siblingAcc, 'info')}
                                className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-3 h-8 text-[11px] font-bold transition shrink-0"
                              >
                                مدیریت اکانت {targetLabel}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={grantingRole}
                                onClick={() => {
                                  setGrantingRole(true);
                                  api
                                    .adminGrantRole(editingAcc.id, targetRole)
                                    .then(() => {
                                      onNotify('ok', `دسترسی ${targetLabel} برای ${editingAcc.name} فعال شد.`);
                                      onRefreshAll();
                                    })
                                    .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا در اعطای دسترسی'))
                                    .finally(() => setGrantingRole(false));
                                }}
                                className="rounded-xl bg-[#0B1B36] hover:bg-[#132D58] dark:bg-indigo-600 text-white px-3 h-8 text-[11px] font-bold transition shrink-0 disabled:opacity-50"
                              >
                                {grantingRole ? 'در حال فعال‌سازی...' : `+ اعطای دسترسی ${targetLabel}`}
                              </button>
                            )}
                          </div>
                        );
                      })()}

                      <div className="pt-2 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingAcc(null)}
                          className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                        >
                          بستن
                        </button>
                        <button
                          type="button"
                          disabled={walletSaving}
                          onClick={async () => {
                            const raw = Number(walletAmount);
                            if (!raw || raw <= 0) {
                              onNotify('err', 'مبلغ معتبر وارد کنید.');
                              return;
                            }
                            const signed = walletMode === 'add' ? raw : -raw;
                            const desc =
                              walletDesc.trim() ||
                              (walletMode === 'add' ? 'شارژ دستی کیف پول توسط سوپرادمین' : 'کسر دستی کیف پول توسط سوپرادمین');
                            setWalletSaving(true);
                            try {
                              const res = await api.topupWallet(editingAcc.id, signed, desc);
                              setEditingAcc((prev) => (prev ? { ...prev, wallet_balance: res.wallet_balance } : null));
                              setWalletAmount('');
                              setWalletDesc('');
                              onNotify(
                                'ok',
                                `کیف پول ${editingAcc.name} ${walletMode === 'add' ? 'شارژ' : 'کسر'} شد. موجودی جدید: ${faSlash(res.wallet_balance)} ت`,
                              );
                              onRefreshAll();
                            } catch (err) {
                              onNotify('err', err instanceof Error ? err.message : 'خطا در بروزرسانی کیف پول');
                            } finally {
                              setWalletSaving(false);
                            }
                          }}
                          className={`h-9 px-5 rounded-xl text-xs font-extrabold text-white disabled:opacity-50 ${
                            walletMode === 'add' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'
                          }`}
                        >
                          {walletSaving
                            ? 'در حال ثبت...'
                            : walletMode === 'add'
                              ? 'ثبت افزایش موجودی'
                              : 'ثبت کسر موجودی'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>,
              document.body,
            )}
        </div>
      )}

      {/* ==================== SUBTAB 3: DOMAINS & SSL ==================== */}
      {activeSection === 'domains' && (
        <div className="space-y-3.5 mp-stagger">
          <div className="soft-card rounded-[24px] p-4 space-y-2.5">
            <h3 className="text-xs font-extrabold">دامنه اصلی پنل (Auto-SSL)</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                api.adminSetPanelDomain(panelDomain)
                  .then((r) => {
                    setPanelDomain(r.panel_domain);
                    onNotify('ok', 'دامنه پنل ذخیره و در Caddy برای SSL خودکار ثبت شد.');
                  })
                  .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا'));
              }}
              className="flex gap-1.5"
            >
              <input
                dir="ltr"
                placeholder="https://panel.yourdomain.com"
                value={panelDomain}
                onChange={(e) => setPanelDomain(e.target.value)}
                className="flex-1 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-[11px] text-left"
              />
              <button className="mp-btn-primary rounded-xl px-3 h-8 text-[10.5px] font-bold text-white shrink-0">ذخیره SSL</button>
            </form>
          </div>

          <div className="soft-card rounded-[24px] p-4 space-y-3">
            <h3 className="text-xs font-extrabold">استخر ساب‌دامنه‌های اشتراک (ضد فیلتر + چرخش خودکار)</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                api.adminCreateSubDomain({ domain: sdDomain, max_users: Number(sdMaxUsers) || 100 })
                  .then(() => {
                    setSdDomain('');
                    onNotify('ok', 'ساب‌دامنه به لیست چرخش اضافه شد.');
                    onRefreshAll();
                  })
                  .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا'));
              }}
              className="flex gap-1.5"
            >
              <input
                required
                dir="ltr"
                placeholder="https://sub1.yourdomain.com"
                value={sdDomain}
                onChange={(e) => setSdDomain(e.target.value)}
                className="flex-1 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-[11px] text-left"
              />
              <input
                dir="ltr"
                type="number"
                min="1"
                value={sdMaxUsers}
                onChange={(e) => setSdMaxUsers(e.target.value)}
                className="w-16 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2 text-[11px] text-center tabular-nums"
              />
              <button className="mp-btn-primary rounded-xl px-3 h-8 text-[10.5px] font-bold text-white shrink-0">+ افزودن</button>
            </form>

            <div className="space-y-2">
              {subDomains.map((sd) => {
                const pct = sd.max_users > 0 ? Math.min(100, (sd.assigned_users / sd.max_users) * 100) : 0;
                return (
                  <div key={sd.id} className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 p-2.5 space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span dir="ltr" className="font-mono font-bold truncate">{sd.domain}</span>
                      <span className={`text-[10px] font-bold ${sd.is_active ? 'text-emerald-600' : 'text-rose-500'}`}>
                        {toFaDigits(sd.assigned_users)}/{toFaDigits(sd.max_users)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-indigo-600" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => api.adminToggleSubDomain(sd.id, { is_active: !sd.is_active }).then(() => onRefreshAll())}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[10px] font-bold"
                      >
                        {sd.is_active ? 'غیرفعال' : 'فعال'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          api.adminRotateSubDomain(sd.id)
                            .then((r) => {
                              onNotify('ok', `${r.moved_users} کاربر به ${r.new_domain} منتقل شدند.`);
                              onRefreshAll();
                            })
                            .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا'))
                        }
                        className="rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-1 text-[10px] font-bold"
                      >
                        فیلتر شد ← انتقال کاربران
                      </button>
                      <button
                        type="button"
                        onClick={() => api.adminDeleteSubDomain(sd.id).then(() => onRefreshAll())}
                        className="rounded-lg text-rose-500 p-1 hover:bg-rose-500/10 mr-auto"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUBTAB 4: ANNOUNCEMENTS & TUTORIALS ==================== */}
      {activeSection === 'content' && (
        <div className="space-y-3.5 mp-stagger">
          <AdminAnnouncementsCard onNotify={onNotify} />
        </div>
      )}

      {/* ==================== SUBTAB 5: SYSTEM & TELEGRAM ==================== */}
      {activeSection === 'system' && (
        <div className="space-y-3.5 mp-stagger">
          {/* SuperAdmin Login Credentials */}
          <div className="soft-card rounded-[24px] p-4 space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                <UserCheck className="h-4 w-4 mp-float" />
              </div>
              <div>
                <h3 className="text-xs font-extrabold">نام کاربری و رمز عبور سوپرادمین</h3>
                <p className="text-[10px] text-slate-400">برای ورود بعدی با نام کاربری و رمز عبور در مرورگر یا مینی‌اپ</p>
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                api.updateMe({ name: (myNewName || superAdminAcc?.name || '').trim(), password: myNewPass || undefined })
                  .then(() => {
                    setMyNewPass('');
                    onNotify('ok', 'نام کاربری و رمز عبور سوپرادمین ذخیره شد.');
                    onRefreshAll();
                  })
                  .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا'));
              }}
              className="space-y-2"
            >
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder={superAdminAcc?.name || 'نام کاربری سوپرادمین'}
                  value={myNewName || superAdminAcc?.name || ''}
                  onChange={(e) => setMyNewName(e.target.value)}
                  className="h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] font-bold"
                />
                <input
                  dir="ltr"
                  type="password"
                  placeholder="رمز عبور جدید (حداقل ۶ کاراکتر)"
                  value={myNewPass}
                  onChange={(e) => setMyNewPass(e.target.value)}
                  className="h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] text-left"
                />
              </div>
              <button className="mp-btn-primary w-full h-9 rounded-xl text-[11.5px] font-bold text-white">
                ذخیره نام کاربری و رمز سوپرادمین
              </button>
            </form>
          </div>

          <div className="soft-card rounded-[24px] p-4 space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-500/20 text-sky-600 dark:text-sky-300 flex items-center justify-center">
                <ShieldCheck className="h-4 w-4 mp-float" />
              </div>
              <div>
                <h3 className="text-xs font-extrabold">تنظیمات ربات و مینی‌اپ تلگرام</h3>
                <p className="text-[10px] text-slate-400">توکن ربات، آدرس ورکر کلودفلر، لینک مینی‌اپ و پشتیبانی</p>
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                api.adminSaveTelegramSettings({
                  bot_token: tgToken,
                  api_base: tgApiBase,
                  support_url: tgSupportUrl,
                  miniapp_url: tgMiniAppUrl,
                })
                  .then(() => {
                    setTgToken('');
                    onNotify('ok', 'تنظیمات ربات تلگرام ذخیره و فعال شد.');
                    onRefreshAll();
                  })
                  .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا'));
              }}
              className="space-y-2"
            >
              <input
                dir="ltr"
                type="password"
                placeholder={tgTokenMask ? `Token (${tgTokenMask})` : 'Telegram Bot Token'}
                value={tgToken}
                onChange={(e) => setTgToken(e.target.value)}
                className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] text-left"
              />
              <input
                dir="ltr"
                placeholder="API Base (e.g. https://tg.worker.dev)"
                value={tgApiBase}
                onChange={(e) => setTgApiBase(e.target.value)}
                className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] text-left"
              />
              <input
                dir="ltr"
                placeholder="MiniApp URL (e.g. https://mini.site.ir)"
                value={tgMiniAppUrl}
                onChange={(e) => setTgMiniAppUrl(e.target.value)}
                className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] text-left"
              />
              <input
                dir="ltr"
                placeholder="Support URL (e.g. https://t.me/your_id)"
                value={tgSupportUrl}
                onChange={(e) => setTgSupportUrl(e.target.value)}
                className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-[11px] text-left"
              />
              <button className="mp-btn-primary w-full h-9 rounded-xl text-[11.5px] font-bold text-white">
                ذخیره تنظیمات تلگرام
              </button>
            </form>
          </div>

          <AdminBackupCard onNotify={onNotify} />
          <AdminSupportContactsCard onNotify={onNotify} />
          <AdminPaymentCardsCard onNotify={onNotify} />

          <UsernameRuleCard
            scope="global"
            title="قالب پیش‌فرض نام کاربری (عمومی)"
            subtitle="پیشوند و پسوند پیش‌فرض برای کاربرانی که فروشنده تنظیم اختصاصی نداشته باشد."
            onNotify={onNotify}
          />

          <div className="soft-card rounded-[24px] p-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-500" />
              <span className="text-xs font-bold">مدیریت کلیدهای API سیستم</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('apikeys')}
              className="rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 px-3 py-1.5 text-[11px] font-bold"
            >
              باز کردن
            </button>
          </div>
        </div>
      )}

      {/* ==================== SUBTAB 6: SYNC QUEUE & API LOGS ==================== */}
      {activeSection === 'logs' && (
        <div className="space-y-3.5 mp-page-in">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="soft-card rounded-2xl p-3">
              <div className="text-[10px] text-slate-400 font-semibold">در صف انتظار</div>
              <div className="text-base font-black text-amber-600 dark:text-amber-300 tabular-nums mt-0.5">
                {toFaDigits(syncQueue.filter((q) => q.status === 'pending').length)}
              </div>
            </div>
            <div className="soft-card rounded-2xl p-3">
              <div className="text-[10px] text-slate-400 font-semibold">تکمیل‌شده اخیر</div>
              <div className="text-base font-black text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                {toFaDigits(syncQueue.filter((q) => q.status === 'completed').length)}
              </div>
            </div>
            <div className="soft-card rounded-2xl p-3">
              <div className="text-[10px] text-slate-400 font-semibold">خطای اکانت پنل</div>
              <div className="text-base font-black text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                {toFaDigits(syncErrors.length)}
              </div>
            </div>
          </div>

          <div className="soft-card rounded-[24px] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10.5px] font-bold">
                {[
                  { id: 'all', label: 'همه' },
                  { id: 'pending', label: `در انتظار (${toFaDigits(syncQueue.filter((q) => q.status === 'pending').length)})` },
                  { id: 'completed', label: 'تکمیل‌شده' },
                  { id: 'errors', label: `خطای اکانت (${toFaDigits(syncErrors.length)})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setLogFilter(f.id as typeof logFilter)}
                    className={`rounded-xl px-2.5 py-1 transition ${
                      logFilter === f.id
                        ? 'bg-[#0B1B36] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onRefreshSyncErrors}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[10.5px] font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className="h-3 w-3" /> بروزرسانی
              </button>
            </div>

            {logFilter !== 'errors' && (
              <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
                {syncQueue
                  .filter((q) => (logFilter === 'all' ? true : q.status === logFilter))
                  .map((q) => {
                    const actionFa =
                      q.action === 'disable'
                        ? 'غیرفعال‌سازی'
                        : q.action === 'enable'
                          ? 'فعال‌سازی'
                          : q.action === 'update_limits'
                            ? 'بروزرسانی حجم/زمان'
                            : q.action === 'delete'
                              ? 'حذف از پنل'
                              : q.action;
                    const isPending = q.status === 'pending';
                    return (
                      <div
                        key={q.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-[11px] ${
                          isPending
                            ? 'border-amber-500/30 bg-amber-50/40 dark:bg-slate-950'
                            : 'border-emerald-500/20 bg-emerald-50/25 dark:bg-slate-950/60'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap font-bold">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ${
                                isPending
                                  ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {actionFa}
                            </span>
                            <span dir="ltr" className="truncate">{q.username || '—'}</span>
                            <span className="text-slate-400">•</span>
                            <span className="text-sky-600 dark:text-sky-300 truncate">{q.panel_name}</span>
                            <span className="text-[9.5px] text-slate-400 tabular-nums">
                              ({isPending ? `تلاش ${toFaDigits(q.attempts)}` : 'تکمیل شد'})
                            </span>
                          </div>
                          {q.last_error && (
                            <div dir="ltr" className="text-[10px] text-rose-500 break-all text-right">
                              {q.last_error}
                            </div>
                          )}
                          <div className="text-[9.5px] text-slate-400 tabular-nums">
                            {new Date(q.updated_at).toLocaleString('fa-IR')}
                          </div>
                        </div>
                        {isPending && (
                          <button
                            type="button"
                            onClick={() =>
                              api.adminRetrySyncQueueItem(q.id)
                                .then(() => {
                                  onNotify('ok', `عملیات ${actionFa} برای ${q.username} اجرا شد.`);
                                  onRefreshSyncErrors();
                                })
                                .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا'))
                            }
                            className="rounded-lg bg-[#0B1B36] text-white px-2.5 py-1.5 text-[10px] font-bold shrink-0 hover:bg-[#132D58]"
                          >
                            اجرای فوری
                          </button>
                        )}
                      </div>
                    );
                  })}
                {syncQueue.filter((q) => (logFilter === 'all' ? true : q.status === logFilter)).length === 0 && (
                  <div className="text-center text-xs text-slate-400 py-6">
                    موردی در صف همگام‌سازی ثبت نشده است.
                  </div>
                )}
              </div>
            )}

            {(logFilter === 'all' || logFilter === 'errors') && syncErrors.length > 0 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] font-extrabold text-rose-600 dark:text-rose-400">خطاهای ساخت/سینک روی پنل</div>
                {syncErrors.map((se) => (
                  <div key={se.id} className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/25 bg-rose-50/40 dark:bg-slate-950 px-3 py-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="font-bold truncate">
                        <span dir="ltr">{se.username}</span> • <span className="text-sky-600 dark:text-sky-300">{se.panel_name}</span>
                      </div>
                      <div dir="ltr" className="text-[10px] text-rose-500 break-all text-right">{se.sync_error}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        api.adminRetryUserSync(se.sub_user_id)
                          .then(() => {
                            onNotify('ok', `سینک مجدد ${se.username} انجام شد.`);
                            onRefreshSyncErrors();
                          })
                          .catch((err) => onNotify('err', err instanceof Error ? err.message : 'خطا'))
                      }
                      className="rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 px-2 py-1 text-[10px] font-bold shrink-0"
                    >
                      تلاش مجدد
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
