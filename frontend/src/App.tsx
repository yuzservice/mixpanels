import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Server,
  Users,
  Wallet,
  Plus,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Activity,
  Layers,
  Pencil,
  FolderKanban,
  CheckSquare,
  RotateCcw,
  CalendarPlus,
  KeyRound,
  ShieldCheck,
  LogOut,
  LayoutDashboard,
  Sparkles,
  Store,
  Sliders,
  Search,
  Eye,
  X,
  Sun,
  Moon,
  QrCode,
  Headphones,
  Home,
  Settings,
  ChevronDown,
  ChevronUp,
  Lock,
  Phone,
  Send,
  ShoppingBag,
  UserCheck,
  Gift,
  Wifi,
  Link2,
  Globe,
  Megaphone,
  Menu,
} from 'lucide-react';
import { SectionHeaderWithTutorial } from './components/SectionTutorialModal';
import { loadPresetPackages, PresetPackage } from './lib/presets';
import PanelConfigPicker from './components/PanelConfigPicker';
import PwaInstallPrompt from './components/PwaInstallPrompt';
const SupplierDashboard = lazy(() => import('./components/SupplierDashboard'));
const ResellerDashboard = lazy(() => import('./components/ResellerDashboard'));
const SupplierMarketplace = lazy(() => import('./components/SupplierMarketplace'));
const MyHosts = lazy(() => import('./components/MyHosts'));
import MixPanelsLogo from './components/MixPanelsLogo';
const SupportView = lazy(() => import('./components/SupportView'));
const AccountView = lazy(() => import('./components/AccountView'));
const QuickStartWizard = lazy(() => import('./components/QuickStartWizard'));
const SuperAdminView = lazy(() => import('./components/SuperAdminView'));
const WalletView = lazy(() => import('./components/WalletView'));
import {
  api,
  APIKeyInfo,
  Campaign,
  CommissionTier,
  getStoredToken,
  InboundInfo,
  Panel,
  PanelGroup,
  PayoutRequest,
  setStoredToken,
  SubUser,
  TopupRequest,
  SubDomain,
  UserGroup,
  WalletAccount,
  WalletLedgerEntry,
} from './api/client';

const DEFAULT_RESELLER_ID = '22222222-2222-2222-2222-222222222222';

function toFaDigits(v: string | number): string {
  return String(v).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

function faSlashMoney(n: number): string {
  return toFaDigits(Math.round(n).toLocaleString('en-US')).replace(/,/g, '/');
}

function formatBytes(bytes: number): string {
  if (!bytes) return '۰ بایت';
  const units = ['بایت', 'کیلوبایت', 'مگابایت', 'گیگ', 'ترابایت'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${toFaDigits(v.toFixed(2))} ${units[i]}`;
}

function formatShortBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const num = v >= 100 || i <= 1 ? Math.round(v).toString() : Number(v.toFixed(1)).toString();
  return `${num} ${units[i]}`;
}

function roleLabel(role: string): string {
  if (role === 'superadmin') return 'سوپرادمین';
  if (role === 'supplier') return 'تامین‌کننده';
  return 'همکار فروش';
}

function statusLabel(status: string): string {
  switch (status) {
    case 'active':
      return 'فعال';
    case 'disabled':
      return 'غیرفعال';
    case 'limited':
      return 'اتمام حجم';
    case 'expired':
      return 'منقضی';
    case 'healthy':
      return 'سالم';
    case 'degraded':
      return 'افت کیفیت';
    case 'down':
      return 'قطع';
    case 'synced':
      return 'سینک‌شده';
    case 'pending':
      return 'در انتظار';
    case 'archived':
      return 'آرشیوشده';
    case 'error':
      return 'خطا';
    default:
      return status;
  }
}

export default function App() {
  const [me, setMe] = useState<WalletAccount | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authMobile, setAuthMobile] = useState('');
  const [authTelegram, setAuthTelegram] = useState('');
  const [authIdentifier, setAuthIdentifier] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authPassConfirm, setAuthPassConfirm] = useState('');
  const [linkedAccounts, setLinkedAccounts] = useState<WalletAccount[]>([]);
  const [desktopProfileOpen, setDesktopProfileOpen] = useState(false);

  useEffect(() => {
    try {
      const tgUser = (window as unknown as { Telegram?: { WebApp?: { initDataUnsafe?: { user?: { username?: string } } } } }).Telegram?.WebApp?.initDataUnsafe?.user;
      if (tgUser?.username) {
        setAuthTelegram(`@${tgUser.username}`);
      }
    } catch {
      // ignore
    }
  }, []);
  const [authRole, setAuthRole] = useState<'reseller' | 'supplier'>('reseller');
  const [tgChooserAccounts, setTgChooserAccounts] = useState<WalletAccount[] | null>(null);
  const [tgChooserMode, setTgChooserMode] = useState<'telegram' | 'password'>('telegram');

  type AppTab =
    | 'supplier_home'
    | 'reseller_home'
    | 'marketplace'
    | 'hosts'
    | 'panels'
    | 'users'
    | 'wallet'
    | 'apikeys'
    | 'support'
    | 'account'
    | 'admin'
    | 'admin_overview'
    | 'admin_members'
    | 'admin_reseller_groups'
    | 'admin_domains'
    | 'admin_content'
    | 'admin_system'
    | 'admin_logs'
    | 'quickstart';
  const defaultTabForRole = (role: string): AppTab =>
    role === 'supplier' ? 'supplier_home' : role === 'reseller' ? 'reseller_home' : 'admin_overview';
  const resolveSavedTab = (role: string): AppTab => {
    const rawSaved = localStorage.getItem('mixpanels_tab');
    const saved = (rawSaved === 'admin' ? 'admin_overview' : rawSaved) as AppTab | null;
    if (!saved) return defaultTabForRole(role);
    const allowedByRole: Record<string, AppTab[]> = {
      reseller: ['reseller_home', 'marketplace', 'hosts', 'users', 'wallet', 'apikeys', 'support', 'account', 'quickstart'],
      supplier: ['supplier_home', 'panels', 'wallet', 'support', 'account'],
      superadmin: [
        'panels',
        'users',
        'wallet',
        'apikeys',
        'support',
        'account',
        'marketplace',
        'hosts',
        'admin_overview',
        'admin_members',
        'admin_reseller_groups',
        'admin_domains',
        'admin_content',
        'admin_system',
        'admin_logs',
      ],
    };
    const allowed = allowedByRole[role] || [];
    return allowed.includes(saved) ? saved : defaultTabForRole(role);
  };
  const [tab, setTabState] = useState<AppTab>(() => (localStorage.getItem('mixpanels_tab') as AppTab) || 'panels');
  const [adminOpenGroups, setAdminOpenGroups] = useState<Record<string, boolean>>({
    members: true,
    infra: true,
    finance: true,
    system: false,
  });
  const [mobileAdminDrawerOpen, setMobileAdminDrawerOpen] = useState(false);
  const setTab = (next: AppTab) => {
    setTabState(next);
    try {
      localStorage.setItem('mixpanels_tab', next);
    } catch {
      // ignore storage errors
    }
  };
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'disabled' | 'limited' | 'expired'>('all');
  const [userSort, setUserSort] = useState<'newest' | 'low_gb' | 'low_days' | 'name'>('newest');
  const [refreshingUsers, setRefreshingUsers] = useState(false);
  const [showCreateUserModal, setShowCreateUserModal] = useState(false);
  const [subPreviewSearch, setSubPreviewSearch] = useState('');
  const [visibleUsersLimit, setVisibleUsersLimit] = useState(30);
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSplashDone(true), 2000);
    return () => clearTimeout(t);
  }, []);
  const [presetPackages, setPresetPackages] = useState<PresetPackage[]>(() => loadPresetPackages());
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [userMenuOpen]);
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('mixpanels_theme') === 'light' ? 'light' : 'dark',
  );

  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('mixpanels_theme', theme);
  }, [theme]);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [panelGroups, setPanelGroups] = useState<PanelGroup[]>([]);
  const [users, setUsers] = useState<SubUser[]>([]);
  const [groups, setGroups] = useState<UserGroup[]>([]);
  const [wallet, setWallet] = useState<{ account: WalletAccount; ledger: WalletLedgerEntry[] } | null>(null);
  const [apiKeys, setApiKeys] = useState<APIKeyInfo[]>([]);
  const [newRawKey, setNewRawKey] = useState('');
  const [keyName, setKeyName] = useState('yuz-bot');
  const [tiers, setTiers] = useState<CommissionTier[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [adminAccounts, setAdminAccounts] = useState<WalletAccount[]>([]);
  const [adminPayouts, setAdminPayouts] = useState<PayoutRequest[]>([]);
  const [adminTopups, setAdminTopups] = useState<TopupRequest[]>([]);
  const [subDomains, setSubDomains] = useState<SubDomain[]>([]);
  const [panelDomain, setPanelDomain] = useState('');
  const [tgToken, setTgToken] = useState('');
  const [tgApiBase, setTgApiBase] = useState('https://api.telegram.org');
  const [tgSupportUrl, setTgSupportUrl] = useState('');
  const [tgMiniAppUrl, setTgMiniAppUrl] = useState('');
  const [tgTokenMask, setTgTokenMask] = useState('');
  const [showManualPanels, setShowManualPanels] = useState(false);
  const [showEditManualPanels, setShowEditManualPanels] = useState(false);
  const [pgIsRecommended, setPgIsRecommended] = useState(false);
  const [editingPgId, setEditingPgId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err' | 'warn'; msg: string } | null>(null);
  const [adminSyncErrors, setAdminSyncErrors] = useState<Array<{ id: string; sub_user_id: string; username: string; panel_name: string; panel_type: string; sync_error: string; updated_at: string }>>([]);
  const [adminBulkJobs, setAdminBulkJobs] = useState<Array<{ id: string; action: string; status: string; total_count: number; done_count: number; error_count: number; created_at: string }>>([]);
  const [adminSyncQueue, setAdminSyncQueue] = useState<Array<{ id: string; sub_user_id: string; panel_id: string; panel_name: string; panel_type: string; username: string; action: string; status: string; attempts: number; last_error: string; next_retry_at: string; completed_at?: string; updated_at: string }>>([]);

  // Admin forms
  const [tRole, setTRole] = useState<'reseller' | 'supplier'>('reseller');
  const [tMinGB, setTMinGB] = useState('1000');
  const [tRate, setTRate] = useState('0.05');
  const [cName, setCName] = useState('');
  const [cDisc, setCDisc] = useState('0.20');
  const [cDays] = useState('7');

  // Panel form
  const [pName, setPName] = useState('');
  const [pType, setPType] = useState<'3x-ui' | 'marzban' | 'pasarguard' | 'nodex'>('3x-ui');
  const [pURL, setPURL] = useState('');
  const [pAuthType, setPAuthType] = useState<'password' | 'token'>('password');
  const [pUser, setPUser] = useState('');
  const [pPass, setPPass] = useState('');
  const [pToken, setPToken] = useState('');
  const [pPrice, setPPrice] = useState('15000');
  const [pCode, setPCode] = useState('');
  const [pInsecureTLS, setPInsecureTLS] = useState(true);
  const [inboundsMap, setInboundsMap] = useState<Record<string, InboundInfo[]>>({});
  const [testingPanelId, setTestingPanelId] = useState<string | null>(null);

  // User form
  const [uName, setUName] = useState('');
  const [uGroupId, setUGroupId] = useState('');
  const [uLimitGB, setULimitGB] = useState('50');
  const [uDays, setUDays] = useState('30');
  const [uOnHold, setUOnHold] = useState(true);
  const [uNote, setUNote] = useState('');
  const [showCreatePriceDetails, setShowCreatePriceDetails] = useState(false);
  const [selectedPanelIds, setSelectedPanelIds] = useState<string[]>([]);
  const [inboundOverrides, setInboundOverrides] = useState<Record<string, number>>({});

  // Groups & Filters
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState('#6366f1');

  // Edit User modal
  const [editingUser, setEditingUser] = useState<SubUser | null>(null);
  const [editLimitGB, setEditLimitGB] = useState('0');
  const [editDays, setEditDays] = useState('0');
  const [editDaysTouched, setEditDaysTouched] = useState(false);
  const [editStatus, setEditStatus] = useState('active');
  const [editGroupId, setEditGroupId] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editPanelIds, setEditPanelIds] = useState<string[]>([]);
  const [editInboundOverrides, setEditInboundOverrides] = useState<Record<string, number>>({});

  // Bulk selection & action
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [bulkAction, setBulkAction] = useState('add_panel');
  const [bulkPanelId, setBulkPanelId] = useState('');
  const [bulkInboundId, setBulkInboundId] = useState('0');
  const [bulkGroupId, setBulkGroupId] = useState('');
  const [bulkDays, setBulkDays] = useState('30');
  const [bulkGB, setBulkGB] = useState('10');
  const [bulkCooldownUntil, setBulkCooldownUntil] = useState<number>(0);

  // Sub preview & QR modals
  const [subPreview, setSubPreview] = useState<{ username: string; url: string; raw: string; links: string[] } | null>(null);
  const [subQrModal, setSubQrModal] = useState<{ username: string; url: string } | null>(null);
  const [configQrPopup, setConfigQrPopup] = useState<{ label: string; link: string } | null>(null);
  const [hideCfgPanel, setHideCfgPanel] = useState<Panel | null>(null);
  const [hideCfgDraft, setHideCfgDraft] = useState<string[]>([]);

  // Edit Panel & Panel Groups modals
  const [editingPanel, setEditingPanel] = useState<Panel | null>(null);
  const [savingEditPanel, setSavingEditPanel] = useState(false);
  const [epName, setEpName] = useState('');
  const [epURL, setEpURL] = useState('');
  const [epAuthType, setEpAuthType] = useState<'password' | 'token'>('password');
  const [epUser, setEpUser] = useState('');
  const [epPass, setEpPass] = useState('');
  const [epToken, setEpToken] = useState('');
  const [epPrice, setEpPrice] = useState('0');
  const [epCode, setEpCode] = useState('');
  const [epActive, setEpActive] = useState(true);
  const [epInsecureTLS, setEpInsecureTLS] = useState(true);
  const [epKeepOffline, setEpKeepOffline] = useState(false);
  const [epOfflineSubURL, setEpOfflineSubURL] = useState('');
  const [epOfflineFallbackLinks, setEpOfflineFallbackLinks] = useState('');
  const [togglingOfflinePanelId, setTogglingOfflinePanelId] = useState<string | null>(null);

  const [showPanelGroupModal, setShowPanelGroupModal] = useState(false);
  const [pgName, setPgName] = useState('');
  const [pgColor, setPgColor] = useState('#0ea5e9');
  const [pgPanelIds, setPgPanelIds] = useState<string[]>([]);
  const [pgConfigFilters, setPgConfigFilters] = useState<Record<string, string[]>>({});

  // Renew modal
  const [renewUser, setRenewUser] = useState<SubUser | null>(null);
  const [renewDays, setRenewDays] = useState('30');
  const [renewResetTraffic, setRenewResetTraffic] = useState(true);
  const [renewAddGB, setRenewAddGB] = useState('0');
  const [renewOnHold, setRenewOnHold] = useState(false);
  const [renewReserve, setRenewReserve] = useState(false);
  const [deletingUser, setDeletingUser] = useState<SubUser | null>(null);

  const notify = (type: 'ok' | 'err' | 'warn', msg: string) => {
    setBanner({ type, msg });
    setTimeout(() => setBanner(null), 5000);
  };

  const refreshUsersAndWallet = async () => {
    if (!me) return;
    api.listUsers().then(setUsers).catch(() => {});
    api.getWallet(me.id).then(setWallet).catch(() => {});
  };

  const loadAll = async (currentAcc?: WalletAccount) => {
    const activeAcc = currentAcc || me;
    if (!activeAcc) return;
    const onErr = (e: unknown) => notify('err', e instanceof Error ? e.message : 'خطا در دریافت اطلاعات');

    // Progressive parallel fetch: each slice renders immediately as soon as it arrives
    api.listPanels().then(setPanels).catch(onErr);
    api.listPanelGroups().then(setPanelGroups).catch(() => {});
    api.getWallet(activeAcc.id).then(setWallet).catch(() => {});
    if (activeAcc.role !== 'supplier') {
      api.listUsers().then(setUsers).catch(() => {});
      api.listGroups().then(setGroups).catch(() => {});
    }
    // Secondary metadata loaded in background without blocking initial paint
    setTimeout(() => {
      api.listMyAccounts().then(setLinkedAccounts).catch(() => {});
      api.listAPIKeys().then(setApiKeys).catch(() => {});
      api.listTiers().then(setTiers).catch(() => {});
      api.listCampaigns().then(setCampaigns).catch(() => {});
      if (activeAcc.role === 'reseller') {
        api.getResellerSettings().then((rs) => {
          if (rs?.preset_packages?.length) {
            setPresetPackages(rs.preset_packages);
          }
          if (rs?.default_gb > 0) setULimitGB(String(rs.default_gb));
          if (rs?.default_days > 0) setUDays(String(rs.default_days));
        }).catch(() => {});
      }
      if (activeAcc.role === 'superadmin') {
        api.adminListAccounts().then(setAdminAccounts).catch(() => {});
        api.adminListPayouts().then(setAdminPayouts).catch(() => {});
        api.adminListTopups().then(setAdminTopups).catch(() => {});
        api.adminListSubDomains().then(setSubDomains).catch(() => {});
        api.adminGetPanelDomain().then((pdom) => setPanelDomain(pdom?.panel_domain || '')).catch(() => {});
        api.adminGetTelegramSettings().then((tgSet) => {
          setTgApiBase(tgSet?.api_base || 'https://api.telegram.org');
          setTgSupportUrl(tgSet?.support_url || '');
          setTgMiniAppUrl(tgSet?.miniapp_url || '');
          setTgTokenMask(tgSet?.token_mask || '');
        }).catch(() => {});
        api.adminListSyncErrors().then((se) => {
          setAdminSyncErrors(se?.sync_errors || []);
          setAdminBulkJobs(se?.bulk_jobs || []);
          setAdminSyncQueue(se?.sync_queue || []);
        }).catch(() => {});
      }
    }, 50);
  };

  useEffect(() => {
    const tg = (window as unknown as { Telegram?: { WebApp?: { initData?: string; colorScheme?: string; ready?: () => void; expand?: () => void } } }).Telegram?.WebApp;
    if (tg) {
      tg.ready?.();
      tg.expand?.();
      if (!localStorage.getItem('mixpanels_theme') && tg.colorScheme === 'light') {
        setTheme('light');
      }
      if (tg.initData) {
        api
          .telegramAuth(tg.initData)
          .then((res) => {
            if (res.choose_account && res.accounts?.length) {
              setTgChooserAccounts(res.accounts);
              return;
            }
            if (res.token && res.account) {
              setStoredToken(res.token);
              setMe(res.account);
              setTab(resolveSavedTab(res.account.role));
              loadAll(res.account);
            }
          })
          .catch(() => setStoredToken(''))
          .finally(() => setAuthChecked(true));
        return;
      }
    }

    const tok = getStoredToken();
    if (!tok) {
      setAuthChecked(true);
      return;
    }
    api
      .me()
      .then((acc) => {
        setMe(acc);
        setTab(resolveSavedTab(acc.role));
        loadAll(acc);
      })
      .catch(() => setStoredToken(''))
      .finally(() => setAuthChecked(true));
  }, []);

  const handleSwitchAccount = async (accountId: string) => {
    if (!accountId || accountId === me?.id) return;
    try {
      const res = await api.switchAccount(accountId);
      setStoredToken(res.token);
      setMe(res.account);
      setDesktopProfileOpen(false);
      setUserMenuOpen(false);
      setTab(defaultTabForRole(res.account.role));
      loadAll(res.account);
      notify('ok', `حساب به ${roleLabel(res.account.role)} تغییر یافت.`);
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'خطا در تغییر نقش');
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authMode === 'register') {
      if (!/^09\d{9}$/.test(authMobile.trim())) {
        notify('err', 'وارد کردن شماره موبایل معتبر اجباری است (مثلاً 09123456789)');
        return;
      }
      if (!authTelegram.trim().replace(/^@/, '')) {
        notify('err', 'وارد کردن آیدی تلگرام اجباری است');
        return;
      }
      if (authPass.length < 6) {
        notify('err', 'رمز عبور باید حداقل ۶ کاراکتر باشد');
        return;
      }
      if (authPass !== authPassConfirm) {
        notify('err', 'رمز عبور و تکرار رمز عبور یکسان نیستند');
        return;
      }
    }
    try {
      const tgInitData = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData || '';
      const res: { token?: string; pending?: boolean; message?: string; account?: WalletAccount; choose_account?: boolean; accounts?: WalletAccount[] } =
        authMode === 'login'
          ? await api.login(authIdentifier, authPass, tgInitData || undefined)
          : await api.register(
              authMobile.trim(),
              authTelegram.trim(),
              authPass,
              authRole,
              tgInitData || undefined,
            );
      if (res.choose_account && res.accounts?.length) {
        setTgChooserMode('password');
        setTgChooserAccounts(res.accounts);
        return;
      }
      if (authMode === 'register' && authMobile.trim() && res.account) {
        try {
          localStorage.setItem(
            `mixpanels_profile_${res.account.id}`,
            JSON.stringify({ name: res.account.name, mobile: authMobile.trim() }),
          );
        } catch {
          // ignore
        }
      }
      if (res.pending || !res.token || !res.account) {
        setAuthMode('login');
        setAuthPass('');
        notify('ok', res.message || 'درخواست نمایندگی شما ثبت شد و پس از تایید مدیریت فعال می‌شود.');
        return;
      }
      setStoredToken(res.token);
      setMe(res.account);
      setTab(res.account.role === 'supplier' ? 'supplier_home' : res.account.role === 'reseller' ? 'reseller_home' : 'panels');
      loadAll(res.account);
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'خطا در ورود به سیستم');
    }
  };

  const handleLogout = () => {
    setStoredToken('');
    localStorage.removeItem('mixpanels_tab');
    setMe(null);
  };

  const handleAddPanel = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createPanel({
        name: pName,
        panel_type: pType,
        base_url: pURL,
        auth_type: pAuthType,
        credentials:
          pAuthType === 'password'
            ? { username: pUser, password: pPass }
            : { token: pToken },
        price_per_gb: Number(pPrice) || 0,
        panel_options: { insecure_tls: pInsecureTLS, supplier_code: pCode.trim() },
      });
      setPName('');
      setPURL('');
      setPUser('');
      setPPass('');
      setPToken('');
      setPCode('');
      notify('ok', 'پنل با موفقیت ذخیره شد! دکمه «تست و دریافت ورودی‌ها» را بزنید.');
      loadAll();
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'خطا در ثبت پنل');
    }
  };

  const handleTestPanel = async (id: string) => {
    setTestingPanelId(id);
    try {
      await api.testPanel(id);
      const inb = await api.listInbounds(id).catch(() => []);
      setInboundsMap((prev) => ({ ...prev, [id]: inb }));
      notify('ok', `اتصال برقرار است! ${inb.length} ورودی/گروه یافت شد.`);
      loadAll();
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'اتصال به پنل برقرار نشد');
      loadAll();
    } finally {
      setTestingPanelId(null);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedPanelIds.length === 0) {
      notify('err', 'حداقل یک پنل تامین‌کننده انتخاب کنید');
      return;
    }
    try {
      const daysNum = Number(uDays) || 0;
      const expireAt =
        !uOnHold && daysNum > 0
          ? new Date(Date.now() + daysNum * 86400 * 1000).toISOString()
          : null;
      const matchedGroup = panelGroups.find(
        (pg) =>
          pg.panel_ids.length > 0 &&
          pg.panel_ids.length === selectedPanelIds.length &&
          pg.panel_ids.every((id) => selectedPanelIds.includes(id)),
      );
      await api.createUser({
        reseller_id: me?.id || DEFAULT_RESELLER_ID,
        group_id: uGroupId || null,
        panel_group_id: matchedGroup?.id || null,
        username: uName,
        data_limit_bytes: Math.round(Number(uLimitGB) * 1024 * 1024 * 1024),
        expire_at: expireAt,
        on_hold_days: uOnHold && daysNum > 0 ? daysNum : 0,
        ip_limit: 0,
        note: uNote,
        panel_ids: selectedPanelIds,
        inbound_overrides: inboundOverrides,
      });
      if (matchedGroup) {
        try {
          const raw = localStorage.getItem('mixpanels_pg_usage');
          const counts: Record<string, number> = raw ? JSON.parse(raw) : {};
          counts[matchedGroup.id] = (counts[matchedGroup.id] || 0) + 1;
          localStorage.setItem('mixpanels_pg_usage', JSON.stringify(counts));
        } catch {
          // ignore
        }
      }
      setUName('');
      setUNote('');
      setUOnHold(true);
      setShowCreateUserModal(false);
      notify('ok', 'کاربر ساخته شد و هم‌زمان روی پنل‌های انتخابی سینک گردید.');
      refreshUsersAndWallet();
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'خطا در ساخت کاربر');
    }
  };

  const togglePanelSelect = (id: string) => {
    setSelectedPanelIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  useEffect(() => {
    if (!showCreateUserModal || selectedPanelIds.length > 0) return;
    const valid = panelGroups.filter((pg) => pg.panel_ids && pg.panel_ids.length > 0);
    if (valid.length === 0) return;
    if (valid.length === 1) {
      setSelectedPanelIds(valid[0].panel_ids);
      return;
    }
    let counts: Record<string, number> = {};
    try {
      const raw = localStorage.getItem('mixpanels_pg_usage');
      if (raw) counts = JSON.parse(raw);
    } catch {
      counts = {};
    }
    let best = valid[0];
    let bestScore = -1;
    for (const pg of valid) {
      const dbUsersCount = users.filter((u) => u.panel_group_id === pg.id).length;
      const score = (counts[pg.id] || 0) * 10 + dbUsersCount;
      if (score > bestScore) {
        bestScore = score;
        best = pg;
      }
    }
    setSelectedPanelIds(best.panel_ids);
  }, [showCreateUserModal, panelGroups, selectedPanelIds.length, users]);

  const openEditUser = (u: SubUser) => {
    setEditingUser(u);
    setEditLimitGB(u.data_limit_bytes ? String(Math.round(u.data_limit_bytes / (1024 * 1024 * 1024))) : '0');
    if (u.expire_at) {
      const rem = Math.max(0, Math.ceil((new Date(u.expire_at).getTime() - Date.now()) / 86400000));
      setEditDays(String(rem));
    } else if (u.on_hold_days && u.on_hold_days > 0) {
      setEditDays(String(u.on_hold_days));
    } else {
      setEditDays('0');
    }
    setEditDaysTouched(false);
    setEditStatus(u.status || 'active');
    setEditGroupId(u.group_id || '');
    setEditNote(u.note || '');
    setEditPanelIds(u.panel_accounts?.filter((pa) => pa.is_active).map((pa) => pa.panel_id) || []);
    setEditInboundOverrides({});
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    if (editPanelIds.length === 0) {
      notify('err', 'کاربر باید حداقل به یک پنل متصل باشد');
      return;
    }
    const matchedEditPg = panelGroups.find(
      (pg) => pg.panel_ids.length > 0 && pg.panel_ids.length === editPanelIds.length && pg.panel_ids.every((id) => editPanelIds.includes(id))
    );
    let nextExpireAt: string | null = editingUser.expire_at || null;
    if (editDaysTouched) {
      const dNum = Number(editDays);
      nextExpireAt = dNum > 0 ? new Date(Date.now() + dNum * 86400 * 1000).toISOString() : null;
    }
    try {
      await api.updateUser(editingUser.id, {
        group_id: editGroupId || null,
        panel_group_id: matchedEditPg?.id || null,
        data_limit_bytes: Math.round(Number(editLimitGB) * 1024 * 1024 * 1024),
        expire_at: nextExpireAt,
        ip_limit: editingUser.ip_limit || 0,
        status: editStatus,
        note: editNote,
        sync_panels: true,
        panel_ids: editPanelIds,
        inbound_overrides: editInboundOverrides,
      });
      setEditingUser(null);
      notify('ok', 'تغییرات کاربر و دسترسی پنل‌ها ذخیره و سینک شد.');
      refreshUsersAndWallet();
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'خطا در ویرایش کاربر');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createGroup({ reseller_id: me?.id || DEFAULT_RESELLER_ID, name: newGroupName, color: newGroupColor });
      setNewGroupName('');
      notify('ok', 'گروه کاربری ایجاد شد.');
      loadAll();
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'خطا در ایجاد گروه');
    }
  };

  const handleBulkRun = async () => {
    if (selectedUserIds.length === 0) return;
    if (Date.now() < bulkCooldownUntil) {
      const waitSec = Math.ceil((bulkCooldownUntil - Date.now()) / 1000);
      notify('warn', `عملیات دسته‌جمعی قبلی در حال پردازش است؛ لطفاً ${toFaDigits(waitSec)} ثانیه صبر کنید.`);
      return;
    }
    try {
      setBulkCooldownUntil(Date.now() + 20000);
      const res = await api.bulkUsers({
        user_ids: selectedUserIds,
        action: bulkAction,
        panel_id: bulkPanelId || undefined,
        inbound_id: Number(bulkInboundId) || 0,
        group_id: bulkGroupId || null,
        days: Number(bulkDays) || 30,
        traffic_gb: Number(bulkGB) || 10,
      });
      notify('ok', `عملیات دسته‌جمعی روی ${res.processed} کاربر انجام شد.`);
      setSelectedUserIds([]);
      refreshUsersAndWallet();
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'خطا در عملیات دسته‌جمعی');
    }
  };

  const filteredUsers = users
    .filter((u) => {
      if (groupFilter === 'ungrouped' && u.group_id) return false;
      if (groupFilter !== 'all' && groupFilter !== 'ungrouped' && u.group_id !== groupFilter) return false;
      if (userStatusFilter !== 'all' && u.status !== userStatusFilter) return false;
      const q = userSearch.trim().toLowerCase();
      if (q && !u.username.toLowerCase().includes(q) && !(u.note || '').toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => {
      if (userSort === 'low_gb') {
        const remA = a.data_limit_bytes > 0 ? a.data_limit_bytes - a.used_bytes : Number.MAX_SAFE_INTEGER;
        const remB = b.data_limit_bytes > 0 ? b.data_limit_bytes - b.used_bytes : Number.MAX_SAFE_INTEGER;
        return remA - remB;
      }
      if (userSort === 'low_days') {
        const expA = a.expire_at ? new Date(a.expire_at).getTime() : Number.MAX_SAFE_INTEGER;
        const expB = b.expire_at ? new Date(b.expire_at).getTime() : Number.MAX_SAFE_INTEGER;
        return expA - expB;
      }
      if (userSort === 'name') return a.username.localeCompare(b.username);
      return 0;
    });

  const openEditPanel = (p: Panel) => {
    setEditingPanel(p);
    setEpName(p.name);
    setEpURL(p.base_url);
    setEpAuthType(p.auth_type);
    setEpUser('');
    setEpPass('');
    setEpToken('');
    setEpPrice(String(p.price_per_gb || 0));
    setEpCode(String((p.panel_options as { supplier_code?: string } | undefined)?.supplier_code || ''));
    setEpActive(p.is_active);
    setEpInsecureTLS(p.panel_options?.insecure_tls !== false);
    setEpKeepOffline(Boolean(p.panel_options?.keep_configs_when_offline));
    setEpOfflineSubURL(String(p.panel_options?.offline_sub_base_url || ''));
    setEpOfflineFallbackLinks((p.panel_options?.offline_fallback_links || []).join('\n'));
  };

  const handleSaveEditPanel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPanel || savingEditPanel) return;
    setSavingEditPanel(true);
    const parsedFallbackLinks = epOfflineFallbackLinks
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const nextPanelOptions = {
      insecure_tls: epInsecureTLS,
      supplier_code: epCode.trim(),
      keep_configs_when_offline: epKeepOffline,
      offline_sub_base_url: epOfflineSubURL.trim(),
      offline_fallback_links: parsedFallbackLinks,
    };
    try {
      await api.updatePanel(editingPanel.id, {
        name: epName,
        panel_type: editingPanel.panel_type,
        base_url: epURL,
        auth_type: epAuthType,
        credentials:
          epAuthType === 'password'
            ? { username: epUser, password: epPass }
            : { token: epToken },
        price_per_gb: Number(epPrice) || 0,
        is_active: epActive,
        panel_options: nextPanelOptions,
      });
      const editedId = editingPanel.id;
      setPanels((prev) =>
        prev.map((p) =>
          p.id === editedId
            ? {
                ...p,
                name: epName,
                base_url: epURL,
                auth_type: epAuthType,
                price_per_gb: Number(epPrice) || 0,
                is_active: epActive,
                panel_options: { ...(p.panel_options || {}), ...nextPanelOptions },
              }
            : p,
        ),
      );
      setEditingPanel(null);
      notify('ok', 'تنظیمات پنل به‌روزرسانی شد.');
      void loadAll();
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'خطا در ویرایش پنل');
    } finally {
      setSavingEditPanel(false);
    }
  };

  const handleCreatePanelGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: pgName,
        color: pgColor,
        panel_ids: pgPanelIds,
        config_filters: pgConfigFilters,
        is_recommended: me?.role === 'superadmin' ? pgIsRecommended : false,
      };
      if (editingPgId) {
        await api.updatePanelGroup(editingPgId, payload);
        notify('ok', 'تغییرات گروه پنل ذخیره شد و کاربران سینک می‌شوند.');
      } else {
        await api.createPanelGroup(payload);
        notify('ok', 'گروه پنل‌ها ایجاد شد.');
      }
      setEditingPgId(null);
      setPgName('');
      setPgPanelIds([]);
      setPgConfigFilters({});
      setPgIsRecommended(false);
      loadAll();
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'خطا در ذخیره گروه پنل');
    }
  };

  const handleRenewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewUser) return;
    try {
      await api.renewUser(renewUser.id, {
        days: Number(renewDays) || 0,
        reset_traffic: renewReserve ? false : renewResetTraffic,
        add_gb: Number(renewAddGB) || 0,
        on_hold: renewOnHold,
        reserve: renewReserve,
      });
      const wasReserve = renewReserve;
      setRenewOnHold(false);
      setRenewReserve(false);
      setRenewUser(null);
      notify(
        'ok',
        wasReserve
          ? 'بسته رزرو ثبت شد و به محض اتمام بسته فعلی به‌صورت خودکار فعال می‌شود.'
          : 'اشتراک کاربر تمدید و روی همه پنل‌ها سینک شد.',
      );
      refreshUsersAndWallet();
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'خطا در تمدید کاربر');
    }
  };

  const handlePreviewSub = async (u: SubUser) => {
    try {
      const res = await fetch('/sub/' + u.sub_token);
      const text = await res.text();
      if (!res.ok) {
        notify('err', `خطای ساب (${res.status}): ${text}`);
        return;
      }
      let decoded = text.trim();
      try {
        if (decoded && !decoded.includes('://')) {
          decoded = atob(decoded);
        }
      } catch {
        // keep raw
      }
      const links = decoded
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      setSubPreview({ username: u.username, url: u.sub_url, raw: decoded, links });
    } catch (e: unknown) {
      notify('err', e instanceof Error ? e.message : 'خطا در پیش‌نمایش کانفیگ‌ها');
    }
  };

  if (!authChecked || !splashDone) {
    return (
      <div className="mp-splash-screen relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-slate-950 px-6">
        <div className="pointer-events-none absolute h-64 w-64 rounded-full bg-indigo-600/20 blur-3xl" />
        <div className="pointer-events-none absolute h-48 w-48 translate-y-8 rounded-full bg-cyan-500/15 blur-3xl" />

        <div className="relative flex flex-col items-center gap-5">
          <div className="relative flex h-24 w-24 items-center justify-center">
            <div className="mp-splash-orbit absolute inset-0 rounded-[28px] border-2 border-dashed border-indigo-400/45" />
            <div className="mp-splash-float relative flex h-16 w-16 items-center justify-center rounded-2xl shadow-2xl shadow-indigo-500/40">
              <MixPanelsLogo className="h-16 w-16 rounded-2xl" splash />
            </div>
          </div>

          <div className="text-center space-y-2">
            <div
              dir="ltr"
              className="mp-splash-title bg-gradient-to-r from-indigo-300 via-white to-cyan-300 bg-clip-text text-transparent text-2xl font-black tracking-[0.14em] uppercase drop-shadow-[0_2px_12px_rgba(56,189,248,0.35)]"
            >
              MixPanels
            </div>
            <p className="mp-splash-slogan text-[11px] font-medium text-sky-100/80">
              بهترین پنل‌های ایران در ساب کاربری شما
            </p>
            <div className="mp-splash-track h-1 w-32 overflow-hidden rounded-full bg-slate-800/90 mx-auto pt-0">
              <div className="mp-splash-bar h-full w-1/2 rounded-full bg-gradient-to-l from-indigo-500 via-sky-400 to-cyan-300" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="relative min-h-screen overflow-hidden bg-slate-950 text-slate-100 lg:grid lg:grid-cols-12">
        {/* Right Column: Auth Form */}
        <div className="relative flex min-h-screen flex-col items-center justify-center px-4 py-6 lg:col-span-5 lg:px-10">
          {/* Ambient Animated Orbs (Mobile/Tablet) */}
          <div className="pointer-events-none fixed inset-0 overflow-hidden lg:hidden">
            <div className="mp-orb-float absolute -top-20 -right-20 h-72 w-72 rounded-full bg-indigo-500/20 blur-3xl" />
            <div className="mp-orb-float absolute -bottom-24 -left-20 h-72 w-72 rounded-full bg-cyan-500/15 blur-3xl" style={{ animationDelay: '2s' }} />
          </div>

          <div className="relative w-full max-w-[410px] space-y-4">
          {/* Top Brand Bar */}
          <div className="mp-stagger flex items-center justify-between px-1">
            <div className="flex items-center gap-2.5">
              <MixPanelsLogo className="h-10 w-10 shrink-0 shadow-lg shadow-indigo-600/25 rounded-2xl mp-float" />
              <div>
                <h1 dir="ltr" className="text-base font-black tracking-tight text-slate-900 dark:text-white text-right">
                  MixPanels
                </h1>
                <p className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                  بهترین پنل‌های ایران در ساب کاربری شما
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'تم روشن' : 'تم تیره'}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-xs hover:scale-105 transition"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-indigo-600" />}
            </button>
          </div>

          {/* Auth Card */}
          <div className="soft-card mp-stagger rounded-[28px] p-5 space-y-4 shadow-2xl">
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 dark:bg-slate-950 p-1 text-xs">
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 transition ${
                  authMode === 'login'
                    ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white font-extrabold shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 font-semibold hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>ورود به پنل</span>
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('register')}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 transition ${
                  authMode === 'register'
                    ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white font-extrabold shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 font-semibold hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>درخواست نمایندگی</span>
              </button>
            </div>

            {banner && (
              <div
                className={`rounded-2xl border px-3 py-2.5 text-[11px] font-bold ${
                  banner.type === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                }`}
              >
                {banner.msg}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authMode === 'register' ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAuthRole('reseller')}
                      className={`rounded-2xl border p-2.5 text-right transition ${
                        authRole === 'reseller'
                          ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/15 text-indigo-700 dark:text-white ring-1 ring-indigo-500/30'
                          : 'border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold">همکار فروش</span>
                        <ShoppingBag className={`h-4 w-4 ${authRole === 'reseller' ? 'text-indigo-500 mp-float' : 'text-slate-400'}`} />
                      </div>
                      <div className="text-[10px] opacity-75 mt-0.5">ساخت و فروش اشتراک</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthRole('supplier')}
                      className={`rounded-2xl border p-2.5 text-right transition ${
                        authRole === 'supplier'
                          ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/15 text-indigo-700 dark:text-white ring-1 ring-indigo-500/30'
                          : 'border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold">تامین‌کننده</span>
                        <Server className={`h-4 w-4 ${authRole === 'supplier' ? 'text-indigo-500 mp-float' : 'text-slate-400'}`} />
                      </div>
                      <div className="text-[10px] opacity-75 mt-0.5">عرضه پنل و سرور</div>
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="relative">
                      <Phone className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        required
                        dir="ltr"
                        type="tel"
                        placeholder="شماره موبایل (0912xxxxxxx) *"
                        value={authMobile}
                        onChange={(e) => setAuthMobile(e.target.value)}
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 pr-8 pl-3 text-[11px] text-left tabular-nums focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    <div className="relative">
                      <Send className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        required
                        dir="ltr"
                        placeholder="آیدی تلگرام (@username) *"
                        value={authTelegram}
                        onChange={(e) => setAuthTelegram(e.target.value)}
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 pr-8 pl-3 text-[11px] text-left focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div className="relative">
                  <Phone className="pointer-events-none absolute right-3 top-3 h-3.5 w-3.5 text-slate-400" />
                  <input
                    required
                    dir="ltr"
                    type="text"
                    placeholder="شماره موبایل یا آیدی تلگرام"
                    value={authIdentifier}
                    onChange={(e) => setAuthIdentifier(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 pr-9 pl-3 text-xs text-left focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}

              <div className="relative">
                <Lock className="pointer-events-none absolute right-3 top-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  required
                  dir="ltr"
                  type="password"
                  placeholder="رمز عبور"
                  value={authPass}
                  onChange={(e) => setAuthPass(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 pr-9 pl-3 text-xs text-left focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {authMode === 'register' && (
                <div className="relative">
                  <Lock className="pointer-events-none absolute right-3 top-3 h-3.5 w-3.5 text-slate-400" />
                  <input
                    required
                    dir="ltr"
                    type="password"
                    placeholder="تکرار رمز عبور"
                    value={authPassConfirm}
                    onChange={(e) => setAuthPassConfirm(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 pr-9 pl-3 text-xs text-left focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              )}

              <button className="mp-btn-primary w-full h-10 rounded-2xl text-xs font-extrabold text-white">
                {authMode === 'login' ? 'ورود به حساب کاربری' : 'ثبت درخواست نمایندگی'}
              </button>

              {authMode === 'login' && (
                <button
                  type="button"
                  onClick={async () => {
                    const initData =
                      (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData || '';
                    if (!initData) {
                      notify('err', 'برای ورود سریع با تلگرام، مینی‌اپ را از داخل ربات تلگرام باز کنید.');
                      return;
                    }
                    try {
                      const res = await api.telegramAuth(initData);
                      if (res.choose_account && res.accounts?.length) {
                        setTgChooserMode('telegram');
                        setTgChooserAccounts(res.accounts);
                        return;
                      }
                      if (res.token && res.account) {
                        setStoredToken(res.token);
                        setMe(res.account);
                        setTab(res.account.role === 'supplier' ? 'supplier_home' : res.account.role === 'reseller' ? 'reseller_home' : 'panels');
                        loadAll(res.account);
                      }
                    } catch (err: unknown) {
                      const msg = err instanceof Error ? err.message : 'حساب فعالی برای تلگرام شما یافت نشد؛ ابتدا درخواست نمایندگی بدهید.';
                      if (msg.includes('ثبت نشده') || msg.includes('یافت نشد')) {
                        setAuthMode('register');
                        setAuthRole('reseller');
                      }
                      notify('err', msg);
                    }
                  }}
                  className="w-full h-10 rounded-2xl border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 text-xs font-extrabold text-sky-600 dark:text-sky-300 flex items-center justify-center gap-2 transition"
                >
                  <Send className="h-3.5 w-3.5" />
                  ورود با تلگرام من
                </button>
              )}
            </form>
          </div>
        </div>
        {tgChooserAccounts && (
          <div
            onClick={() => setTgChooserAccounts(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-[24px] border border-slate-700 bg-slate-900 p-5 shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-white">انتخاب حساب برای ورود</h3>
                <button
                  type="button"
                  onClick={() => setTgChooserAccounts(null)}
                  className="text-slate-400 hover:text-white text-xs"
                >
                  بستن
                </button>
              </div>
              <p className="text-[11px] text-slate-400">چند حساب فعال به تلگرام شما متصل است. حساب مورد نظر را انتخاب کنید:</p>
              <div className="space-y-2">
                {tgChooserAccounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={async () => {
                      const initData =
                        (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData || '';
                      try {
                        const res =
                          tgChooserMode === 'password'
                            ? await api.login(authIdentifier, authPass, initData || undefined, acc.id)
                            : await api.telegramAuth(initData, acc.id);
                        if (res.token && res.account) {
                          setTgChooserAccounts(null);
                          setStoredToken(res.token);
                          setMe(res.account);
                          setTab(res.account.role === 'supplier' ? 'supplier_home' : res.account.role === 'reseller' ? 'reseller_home' : 'panels');
                          loadAll(res.account);
                        }
                      } catch (err) {
                        notify('err', err instanceof Error ? err.message : 'خطا در ورود');
                      }
                    }}
                    className="w-full flex items-center justify-between rounded-2xl border border-slate-700 bg-slate-950 hover:border-indigo-500 px-3.5 py-2.5 text-right transition"
                  >
                    <div>
                      <p className="text-xs font-extrabold text-white">{acc.name}</p>
                      <p className="text-[10px] text-indigo-400">{roleLabel(acc.role)}</p>
                    </div>
                    <span className="text-[11px] font-bold text-emerald-400 tabular-nums">
                      {Math.round(acc.wallet_balance).toLocaleString('fa-IR')} ت
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        </div>

        {/* Left Column: Desktop Brand Showcase */}
        <div className="hidden lg:flex lg:col-span-7 mp-wave-card relative overflow-hidden p-10 xl:p-14 text-white flex-col justify-between">
          <div className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-cyan-300/15 blur-3xl mp-orb-float" />
          <div className="pointer-events-none absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-indigo-950/35 blur-3xl" />

          {/* Top-Center: Elevated Logo Motion + Brand Display Font */}
          <div className="relative z-10 flex flex-col items-center justify-center text-center pt-4">
            <div className="relative flex items-center justify-center w-40 h-40">
              <div className="absolute inset-0 rounded-full border border-white/25 animate-spin" style={{ animationDuration: '16s' }} />
              <div className="absolute inset-3 rounded-full border-2 border-dashed border-cyan-200/50 animate-spin" style={{ animationDuration: '10s', animationDirection: 'reverse' }} />
              <div className="absolute inset-6 rounded-full bg-cyan-300/20 blur-2xl animate-pulse" />
              <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-cyan-200 shadow-lg shadow-cyan-300/80 animate-ping" />
              <div className="mp-keep-bg relative p-4 rounded-[28px] bg-gradient-to-br from-white/25 to-white/5 backdrop-blur-2xl border border-white/35 shadow-2xl flex items-center justify-center mp-float">
                <MixPanelsLogo className="w-16 h-16 rounded-2xl" splash />
              </div>
            </div>
            <div dir="ltr" className="mt-3 text-4xl font-black mp-brand-font text-white drop-shadow-sm">
              MixPanels
            </div>
            <div className="mt-1 text-xs font-semibold text-cyan-100/90">بهترین پنل‌های ایران در ساب کاربری شما</div>
          </div>

          {/* Center: 2 Bold Headlines + Clean Subtitle */}
          <div className="relative z-10 max-w-2xl mx-auto text-center space-y-2.5 my-2">
            <div className="text-xl xl:text-2xl font-black text-cyan-100">برای اولین بار در ایران</div>
            <h2 className="text-2xl xl:text-3xl font-black leading-snug text-white">بهترین پنل‌های ایران، یکجا در یک لینک ساب کاربر شما</h2>
            <p className="text-xs sm:text-sm font-medium text-white/90 pt-1">
              باکیفیت‌ترین و ارزان‌ترین پنل‌های ایران را یکجا ترکیب کن و با یک کلیک تحویل بده.
            </p>
          </div>

          {/* Bottom: 3 Clean Animated-Icon Boxes */}
          <div className="relative z-10 max-w-3xl w-full mx-auto grid grid-cols-3 gap-3.5 text-right">
            <div className="rounded-2xl bg-slate-950/25 backdrop-blur border border-white/20 p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0 mp-float">
                <Layers className="w-4 h-4 text-cyan-200" />
              </div>
              <span className="text-xs font-bold leading-5 text-white">بدون نیاز به ساخت اکانت جداگانه و تعویض مداوم پنل</span>
            </div>
            <div className="rounded-2xl bg-slate-950/25 backdrop-blur border border-white/20 p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0 mp-float" style={{ animationDelay: '0.4s' }}>
                <Headphones className="w-4 h-4 text-cyan-200" />
              </div>
              <span className="text-xs font-bold leading-5 text-white">اولین ادعای ما پشتیبانی ماست</span>
            </div>
            <div className="mp-keep-bg relative overflow-hidden rounded-2xl bg-gradient-to-br from-amber-500/35 via-amber-400/20 to-slate-950/30 backdrop-blur border border-amber-300/50 p-4 space-y-1.5 shadow-lg shadow-amber-500/20 mp-float" style={{ animationDelay: '0.8s' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-black text-amber-200 tabular-nums">۵۰۰,۰۰۰ ت</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 text-slate-950 px-2 py-0.5 text-[9.5px] font-black">
                  <Gift className="w-3 h-3" />
                  هدیه
                </span>
              </div>
              <div className="text-[11px] text-amber-50 leading-5 font-semibold">شارژ هدیه خوش‌آمدگویی برای نمایندگان جدید</div>
            </div>
          </div>

          <div className="relative z-10 flex items-center justify-end text-[11px] text-white/70 pt-2">
            <span className="mp-brand-font font-bold">MixPanels</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 lg:flex">
      {/* Desktop Sticky Sidebar (lg+) */}
      <aside className="hidden lg:flex w-64 shrink-0 border-l border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex-col justify-between p-4 sticky top-0 h-screen z-40">
        <div className="space-y-5 overflow-y-auto">
          <div className="flex items-center gap-2.5 px-1">
            <MixPanelsLogo className="h-9 w-9 shrink-0 shadow-md shadow-indigo-500/25 rounded-xl" />
            <div>
              <div className="text-sm font-black tracking-tight mp-brand-font text-slate-900 dark:text-white">MixPanels</div>
              <span className="inline-block rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 px-2 py-0.5 text-[10px] font-extrabold">
                {roleLabel(me.role)}
              </span>
            </div>
          </div>

          <nav className="space-y-1 text-xs">
            {me.role === 'reseller' && (
              <>
                {[
                  { id: 'reseller_home', label: 'داشبورد', icon: LayoutDashboard },
                  { id: 'users', label: 'کاربران', icon: Users, badge: users.length },
                  { id: 'marketplace', label: 'سرورها', icon: Server },
                  { id: 'hosts', label: 'ساب', icon: Sliders },
                  { id: 'wallet', label: 'کیف پول و تراکنش‌ها', icon: Wallet },
                  { id: 'support', label: 'پشتیبانی', icon: Headphones },
                  { id: 'account', label: 'تنظیمات حساب', icon: Settings },
                ].map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id as typeof tab)}
                      className={`w-full flex items-center justify-between rounded-xl border px-3 py-2.5 text-right transition ${
                        active
                          ? 'bg-indigo-500/10 border-indigo-500/25 text-indigo-600 dark:text-indigo-300 font-extrabold'
                          : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 font-semibold'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4" />
                        <span>{item.label}</span>
                      </span>
                      {typeof item.badge === 'number' && (
                        <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold tabular-nums">
                          {item.badge.toLocaleString('fa-IR')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </>
            )}

            {me.role === 'supplier' && (
              <>
                {[
                  { id: 'supplier_home', label: 'داشبورد تامین‌کننده', icon: LayoutDashboard },
                  { id: 'panels', label: 'پنل‌ها و ورودی‌ها', icon: Server },
                  { id: 'users', label: 'کاربران', icon: Users },
                  { id: 'support', label: 'پشتیبانی', icon: Headphones },
                  { id: 'account', label: 'تنظیمات حساب', icon: Settings },
                ].map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id as typeof tab)}
                      className={`w-full flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-right transition ${
                        active
                          ? 'bg-indigo-500/10 border-indigo-500/25 text-indigo-600 dark:text-indigo-300 font-extrabold'
                          : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 font-semibold'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </>
            )}

            {me.role === 'superadmin' && (() => {
              const pendingTopupsCount = adminTopups.filter((t) => t.status === 'pending').length;
              const pendingMembersCount = adminAccounts.filter((a) => !a.is_active && a.role !== 'superadmin').length;
              const hasSyncAlerts = adminSyncErrors.length > 0 || adminSyncQueue.some((q) => q.status === 'pending');
              const adminGroups: Array<{
                key: string;
                title: string;
                items: Array<{ id: AppTab; label: string; icon: any; badge?: number; alertDot?: boolean }>;
              }> = [
                {
                  key: 'members',
                  title: 'اعضا و اشتراک‌ها',
                  items: [
                    { id: 'admin_members', label: 'کاربران سایت و همکاران', icon: UserCheck, badge: pendingMembersCount > 0 ? pendingMembersCount : undefined },
                    { id: 'admin_reseller_groups', label: 'گروه‌های همکاری', icon: Layers },
                    { id: 'users', label: 'همه اشتراک‌ها', icon: Users, badge: users.length },
                  ],
                },
                {
                  key: 'infra',
                  title: 'زیرساخت و ساب',
                  items: [
                    { id: 'panels', label: 'مدیریت پنل‌ها', icon: Server, badge: panels.length },
                    { id: 'marketplace', label: 'گروه‌های سرور', icon: Store },
                    { id: 'hosts', label: 'تنظیمات ساب', icon: Sliders },
                    { id: 'admin_domains', label: 'دامنه‌ها و SSL', icon: Globe },
                  ],
                },
                {
                  key: 'finance',
                  title: 'مالی و پشتیبانی',
                  items: [
                    { id: 'wallet', label: 'فیش‌ها، تسویه و تعرفه', icon: Wallet, badge: pendingTopupsCount > 0 ? pendingTopupsCount : undefined },
                    { id: 'support', label: 'تیکت‌های پشتیبانی', icon: Headphones },
                  ],
                },
                {
                  key: 'system',
                  title: 'سیستم و نگهداری',
                  items: [
                    { id: 'admin_content', label: 'اعلان‌ها و محتوا', icon: Megaphone },
                    { id: 'admin_system', label: 'ربات تلگرام و بکاپ', icon: Settings },
                    { id: 'apikeys', label: 'کلیدهای API', icon: KeyRound },
                    { id: 'admin_logs', label: 'لاگ‌ها و صف همگام‌سازی', icon: AlertTriangle, alertDot: hasSyncAlerts },
                  ],
                },
              ];

              return (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setTab('admin_overview')}
                    className={`w-full flex items-center justify-between rounded-xl border px-3 py-2.5 text-right transition ${
                      tab === 'admin_overview' || tab === 'admin'
                        ? 'bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-300 font-extrabold'
                        : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 font-semibold'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <LayoutDashboard className="h-4 w-4" />
                      <span>داشبورد کل</span>
                    </span>
                  </button>

                  {adminGroups.map((grp) => {
                    const hasActiveChild = grp.items.some((it) => it.id === tab);
                    const isOpen = adminOpenGroups[grp.key] ?? hasActiveChild;
                    return (
                      <div key={grp.key} className="space-y-1 pt-1">
                        <button
                          type="button"
                          onClick={() => setAdminOpenGroups((prev) => ({ ...prev, [grp.key]: !isOpen }))}
                          className="w-full flex items-center justify-between px-2.5 py-1 text-[10.5px] font-extrabold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
                        >
                          <span>{grp.title}</span>
                          {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        </button>
                        {isOpen && (
                          <div className="space-y-0.5 pr-1 border-r border-slate-200/70 dark:border-slate-800">
                            {grp.items.map((item) => {
                              const Icon = item.icon;
                              const active = tab === item.id;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => setTab(item.id)}
                                  className={`w-full flex items-center justify-between rounded-xl border px-2.5 py-2 text-right transition ${
                                    active
                                      ? 'bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-300 font-extrabold'
                                      : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 font-semibold'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <Icon className="h-3.5 w-3.5 shrink-0" />
                                    <span className="truncate">{item.label}</span>
                                  </span>
                                  {item.alertDot && (
                                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                                  )}
                                  {typeof item.badge === 'number' && (
                                    <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold tabular-nums shrink-0">
                                      {item.badge.toLocaleString('fa-IR')}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </nav>
        </div>

        <div className="space-y-2.5 pt-3 border-t border-slate-200/80 dark:border-slate-800">
          {me.role === 'reseller' && (
            <div className="rounded-2xl border border-indigo-500/20 bg-indigo-50/70 dark:bg-indigo-500/10 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">موجودی کیف پول</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">فعال</span>
              </div>
              <div className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                {Math.round(me.wallet_balance).toLocaleString('fa-IR')} <span className="text-[11px] font-semibold text-slate-400">تومان</span>
              </div>
              <button
                type="button"
                onClick={() => setTab('wallet')}
                className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition"
              >
                + افزایش موجودی
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'تم روشن' : 'تم تیره'}
              className="flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2 text-slate-600 dark:text-slate-300 hover:border-indigo-400 transition"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-indigo-600" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-extrabold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>خروج از حساب</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
      {typeof window !== 'undefined' && localStorage.getItem('mixpanels_admin_return_token') && (
        <div className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-extrabold flex items-center justify-between gap-2 z-50">
          <span>شما در حال مشاهده پنل با اکانت «{me.name}» ({roleLabel(me.role)}) هستید.</span>
          <button
            type="button"
            onClick={() => {
              const adminTok = localStorage.getItem('mixpanels_admin_return_token');
              if (!adminTok) return;
              localStorage.removeItem('mixpanels_admin_return_token');
              setStoredToken(adminTok);
              api
                .me()
                .then((acc) => {
                  setMe(acc);
                  setTab('admin');
                  loadAll(acc);
                  notify('ok', 'به پنل سوپرادمین بازگشتید.');
                })
                .catch(() => {
                  window.location.reload();
                });
            }}
            className="rounded-lg bg-slate-950 text-white px-3 py-1 text-[11px] font-bold hover:bg-slate-800 transition shrink-0"
          >
            بازگشت به پنل سوپرادمین
          </button>
        </div>
      )}
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-slate-900/80 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 lg:px-8 py-3">
          <div className="flex items-center gap-2.5 min-w-0 lg:hidden">
            <div className="w-10 h-10 rounded-xl mp-logo-glow flex items-center justify-center shrink-0 shadow-md p-1.5">
              <MixPanelsLogo className="w-full h-full" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-[13px] font-black tracking-tight text-slate-900 dark:text-white leading-none">MixPanels</h1>
                <span className="inline-flex items-center rounded-md bg-blue-50 dark:bg-blue-950/80 border border-blue-200 dark:border-blue-700/50 px-1.5 py-0.5 text-[9.5px] font-bold text-[#132D58] dark:text-blue-200 leading-none">
                  {roleLabel(me.role)}
                </span>
              </div>
              <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-1 leading-none truncate">
                {tab === 'reseller_home'
                  ? 'داشبورد نمایندگی'
                  : tab === 'users'
                    ? me.role === 'superadmin' ? 'همه اشتراک‌ها' : 'مدیریت کاربران'
                    : tab === 'marketplace'
                      ? me.role === 'reseller'
                        ? 'انتخاب سرورها'
                        : 'گروه‌های سرور'
                      : tab === 'hosts'
                        ? 'تنظیمات ساب'
                        : tab === 'wallet'
                          ? me.role === 'superadmin' ? 'فیش‌ها، تسویه و تعرفه' : 'کیف پول و تراکنش‌ها'
                          : tab === 'support'
                            ? 'پشتیبانی اختصاصی'
                            : tab === 'account'
                              ? 'تنظیمات حساب'
                              : tab === 'admin_overview' || tab === 'admin'
                                ? 'داشبورد کل'
                                : tab === 'admin_members'
                                  ? 'کاربران سایت و همکاران'
                                  : tab === 'admin_reseller_groups'
                                    ? 'گروه‌های همکاری'
                                    : tab === 'admin_domains'
                                      ? 'دامنه‌ها و SSL'
                                      : tab === 'admin_content'
                                        ? 'اعلان‌ها و محتوا'
                                        : tab === 'admin_system'
                                          ? 'ربات تلگرام و بکاپ'
                                          : tab === 'admin_logs'
                                            ? 'لاگ‌ها و صف همگام‌سازی'
                                            : tab === 'apikeys'
                                              ? 'کلیدهای API'
                                              : 'مدیریت پنل'}
              </p>
            </div>
          </div>
          <div className="hidden lg:flex items-center gap-2 text-xs text-slate-400">
            <span className="font-extrabold text-slate-800 dark:text-slate-100 text-sm">
              {tab === 'reseller_home'
                ? 'داشبورد نمایندگی'
                : tab === 'users'
                  ? me.role === 'superadmin' ? 'همه اشتراک‌ها' : 'مدیریت کاربران'
                  : tab === 'marketplace'
                    ? me.role === 'reseller'
                      ? 'سرورها'
                      : 'گروه‌های سرور'
                    : tab === 'hosts'
                      ? 'تنظیمات ساب'
                      : tab === 'wallet'
                        ? me.role === 'superadmin' ? 'فیش‌ها، تسویه و تعرفه' : 'کیف پول و تراکنش‌ها'
                        : tab === 'support'
                          ? 'مرکز پشتیبانی'
                          : tab === 'account'
                            ? 'تنظیمات حساب'
                            : tab === 'admin_overview' || tab === 'admin'
                              ? 'داشبورد کل سوپرادمین'
                              : tab === 'admin_members'
                                ? 'کاربران سایت و همکاران'
                                : tab === 'admin_reseller_groups'
                                  ? 'گروه‌های همکاری'
                                  : tab === 'admin_domains'
                                    ? 'دامنه‌ها و SSL'
                                    : tab === 'admin_content'
                                      ? 'اعلان‌ها و محتوا'
                                      : tab === 'admin_system'
                                        ? 'ربات تلگرام و بکاپ'
                                        : tab === 'admin_logs'
                                          ? 'لاگ‌ها و صف همگام‌سازی'
                                          : tab === 'apikeys'
                                            ? 'کلیدهای API'
                                            : 'مدیریت پنل‌ها'}
            </span>
          </div>

          {/* Tablet Navigation */}
          <div className="hidden md:flex lg:hidden flex-wrap items-center gap-1.5">
            {me.role === 'supplier' && (
              <button
                onClick={() => setTab('supplier_home')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  tab === 'supplier_home' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <LayoutDashboard className="h-4 w-4" /> داشبورد تامین‌کننده
              </button>
            )}
            {me.role === 'reseller' && (
              <>
                <button
                  onClick={() => setTab('reseller_home')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    tab === 'reseller_home' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <LayoutDashboard className="h-4 w-4" /> داشبورد
                </button>
                <button
                  onClick={() => setTab('marketplace')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    tab === 'marketplace' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Store className="h-4 w-4" /> تامین‌کننده‌ها ({panels.length})
                </button>
                <button
                  onClick={() => setTab('hosts')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    tab === 'hosts' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Sliders className="h-4 w-4" /> کانفینگ‌های من
                </button>
                <button
                  onClick={() => setTab('support')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    tab === 'support' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Headphones className="h-4 w-4" /> پشتیبانی
                </button>
              </>
            )}
            {me.role !== 'reseller' && (
              <button
                onClick={() => setTab('panels')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  tab === 'panels' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Server className="h-4 w-4" /> پنل‌ها ({panels.length})
              </button>
            )}
            {me.role !== 'supplier' && (
              <button
                onClick={() => setTab('users')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  tab === 'users' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Users className="h-4 w-4" /> کاربران چندپنلی ({users.length})
              </button>
            )}
            <button
              onClick={() => setTab('wallet')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                tab === 'wallet' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Wallet className="h-4 w-4" /> کیف پول
            </button>
            <button
              onClick={() => setTab('apikeys')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                tab === 'apikeys' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <KeyRound className="h-4 w-4" /> کلید API ربات‌ها
            </button>
            {me.role === 'superadmin' && (
              <button
                onClick={() => setTab('admin_overview')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  tab.startsWith('admin') ? 'bg-amber-600 text-white' : 'text-amber-300 hover:bg-slate-800'
                }`}
              >
                <ShieldCheck className="h-4 w-4" /> داشبورد کل
              </button>
            )}
            <button
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'تغییر به تم روشن' : 'تغییر به تم تیره'}
              className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-2 text-xs text-slate-300 hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5 text-indigo-400" />}
            </button>
            <button
              onClick={() => setTab('account')}
              title="حساب من"
              className={`flex h-8 w-8 items-center justify-center rounded-full border text-xs font-bold transition ${
                tab === 'account' ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-slate-700 bg-slate-800 text-indigo-300 hover:bg-slate-700'
              }`}
            >
              {(me.name || 'M').slice(0, 1).toUpperCase()}
            </button>
            <button
              onClick={handleLogout}
              title="خروج از حساب"
              className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-2 text-xs text-slate-300 hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Desktop Header Quick Refresh + Profile & Role Switcher */}
          <div className="hidden lg:flex items-center gap-2 shrink-0 relative">
            <div className="relative">
              <button
                type="button"
                onClick={() => setDesktopProfileOpen((o) => !o)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-600 text-white text-[10px] font-black overflow-hidden">
                  {me.avatar_url ? (
                    <img src={me.avatar_url} alt={me.name} className="h-full w-full object-cover" />
                  ) : (
                    (me.name || 'M').slice(0, 1).toUpperCase()
                  )}
                </span>
                <span className="max-w-[110px] truncate">{me.name}</span>
                <span className="rounded-md bg-indigo-50 dark:bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-indigo-700 dark:text-indigo-300">
                  {roleLabel(me.role)}
                </span>
              </button>

              {desktopProfileOpen && (
                <div className="mp-sheet-up soft-card absolute left-0 top-10 z-50 w-64 rounded-[20px] overflow-hidden shadow-2xl border border-slate-200/80 dark:border-slate-700/80">
                  <div className="p-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{me.name}</div>
                    <div className="text-[10.5px] text-slate-400 mt-0.5">{roleLabel(me.role)}</div>
                  </div>
                  {linkedAccounts.length > 1 && (
                    <div className="p-2 border-b border-slate-100 dark:border-slate-800 space-y-1">
                      <div className="px-2 py-0.5 text-[10px] font-bold text-slate-400">تغییر نقش / حساب</div>
                      {linkedAccounts.map((acc) => {
                        const isCur = acc.id === me.id;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            disabled={isCur}
                            onClick={() => handleSwitchAccount(acc.id)}
                            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold transition ${
                              isCur
                                ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span>{roleLabel(acc.role)}</span>
                            <span className="text-[10px] opacity-75">{isCur ? 'فعال' : 'ورود ‹'}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="p-1.5 space-y-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => { setTab('account'); setDesktopProfileOpen(false); }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Settings className="h-3.5 w-3.5 text-indigo-500" />
                      <span>تنظیمات حساب</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setDesktopProfileOpen(false); handleLogout(); }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>خروج از حساب</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => window.location.reload()}
              title="به‌روزرسانی صفحه"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition"
            >
              <RefreshCw className="h-3.5 w-3.5 text-indigo-500" />
              <span>رفرش</span>
            </button>
          </div>

          {/* Mobile Controls (Support + Theme Toggle + User Avatar Dropdown) */}
          <div className="flex md:hidden items-center gap-2 relative shrink-0">
            {me.role === 'reseller' && (
              <button
                onClick={() => setTab('support')}
                title="پشتیبانی و راهنما"
                className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
                  tab === 'support'
                    ? 'border-indigo-500 bg-indigo-600 text-white'
                    : theme === 'light'
                    ? 'border-slate-200 bg-white text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 shadow-xs'
                    : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Headphones className="h-4 w-4" />
              </button>
            )}
            <button
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'تم روشن' : 'تم تیره'}
              className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
                theme === 'light'
                  ? 'border-slate-200 bg-white text-indigo-600 hover:bg-slate-50 shadow-xs'
                  : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-800'
              }`}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-indigo-600" />}
            </button>
            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((o) => !o)}
                title="منوی کاربری"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-indigo-500/40 bg-indigo-500/15 text-sm font-bold text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/25 transition active:scale-95 overflow-hidden"
              >
                {me.avatar_url ? (
                  <img src={me.avatar_url} alt={me.name} className="h-full w-full object-cover" />
                ) : (
                  (me.name || 'M').slice(0, 1).toUpperCase()
                )}
              </button>

              {userMenuOpen && (
                <div className="mp-sheet-up soft-card absolute left-0 top-11 z-50 w-60 rounded-[22px] overflow-hidden shadow-2xl border border-slate-200/80 dark:border-slate-700/80">
                  <div className="p-3 bg-gradient-to-br from-indigo-50/80 to-white dark:from-indigo-950/50 dark:to-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white text-xs font-black shadow-sm overflow-hidden">
                      {me.avatar_url ? (
                        <img src={me.avatar_url} alt={me.name} className="h-full w-full object-cover" />
                      ) : (
                        (me.name || 'M').slice(0, 1).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{me.name}</span>
                        <span className="rounded-md bg-indigo-100 dark:bg-indigo-500/20 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 dark:text-indigo-300 shrink-0">
                          {roleLabel(me.role)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {linkedAccounts.length > 1 && (
                      <div className="p-2.5 space-y-1 bg-slate-50/60 dark:bg-slate-950/40">
                        <div className="px-1 text-[10px] font-bold text-slate-400">تغییر نقش / حساب</div>
                        {linkedAccounts.map((acc) => {
                          const isCur = acc.id === me.id;
                          return (
                            <button
                              key={acc.id}
                              type="button"
                              disabled={isCur}
                              onClick={() => handleSwitchAccount(acc.id)}
                              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 font-bold transition ${
                                isCur
                                  ? 'bg-indigo-100/80 dark:bg-indigo-500/25 text-indigo-700 dark:text-indigo-200'
                                  : 'bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                              }`}
                            >
                              <span>{roleLabel(acc.role)}</span>
                              <span className="text-[10px] opacity-80">{isCur ? 'فعال' : 'ورود ‹'}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => { setTab('account'); setUserMenuOpen(false); }}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                          <Settings className="h-3.5 w-3.5" />
                        </span>
                        <span>تنظیمات</span>
                      </span>
                      <span className="text-slate-400">‹</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => { setTab('wallet'); setUserMenuOpen(false); }}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
                          <Wallet className="h-3.5 w-3.5" />
                        </span>
                        <span>کیف پول</span>
                      </span>
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {toFaDigits(Math.round(me.wallet_balance).toLocaleString('en-US')).replace(/,/g, '/')} ت
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => { setTab('support'); setUserMenuOpen(false); }}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-xl bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-300 flex items-center justify-center">
                          <Headphones className="h-3.5 w-3.5" />
                        </span>
                        <span>پشتیبانی</span>
                      </span>
                      <span className="text-slate-400">‹</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => { setUserMenuOpen(false); handleLogout(); }}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50/70 dark:hover:bg-rose-500/10 transition"
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                          <LogOut className="h-3.5 w-3.5" />
                        </span>
                        <span>خروج از حساب</span>
                      </span>
                      <span>↪</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] px-4 lg:px-8 py-5 pb-24 lg:pb-8">
        {banner && (
          <div
            className={`fixed top-4 inset-x-4 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-[120] flex max-w-lg items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:text-sm font-semibold shadow-2xl backdrop-blur ${
              banner.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-950/95 text-emerald-200'
                : banner.type === 'warn'
                ? 'border-amber-500/45 bg-amber-950/95 text-amber-200'
                : 'border-rose-500/40 bg-rose-950/95 text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
              <span>{banner.msg}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="rounded-lg p-1 hover:bg-white/10 shrink-0"
              aria-label="بستن"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <Suspense
          fallback={
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <MixPanelsLogo className="h-10 w-10 rounded-xl shadow-md shadow-indigo-500/25" splash />
            </div>
          }
        >
        {tab === 'supplier_home' && me.role === 'supplier' && (
          <SupplierDashboard
            me={me}
            panels={panels}
            onNotify={notify}
            onRefresh={() => api.me().then(setMe).then(() => loadAll())}
            onOpenPanelsTab={() => setTab('panels')}
          />
        )}

        {tab === 'reseller_home' && me.role === 'reseller' && (
          <ResellerDashboard
            me={me}
            users={users}
            panelGroups={panelGroups}
            panels={panels}
            panelsCount={panels.length}
            walletLedger={wallet?.ledger}
            onNotify={notify}
            onOpenMarketplace={() => setTab('marketplace')}
            onOpenUsers={() => { setTab('users'); refreshUsersAndWallet(); }}
            onOpenCreateUser={() => {
              setTab('users');
              setShowCreateUserModal(true);
            }}
            onOpenConfigs={() => setTab('hosts')}
            onOpenWallet={() => setTab('wallet')}
            onOpenQuickStart={() => setTab('quickstart')}
          />
        )}

        {tab === 'quickstart' && me.role === 'reseller' && (
          <QuickStartWizard
            panels={panels}
            panelGroups={panelGroups}
            onNotify={notify}
            onRefresh={loadAll}
            onExit={() => setTab('reseller_home')}
          />
        )}

        {tab === 'support' && (
          <SupportView onNotify={notify} />
        )}

        {tab === 'account' && (
          <AccountView
            me={me}
            panelGroups={panelGroups}
            onNotify={notify}
            onOpenConfigs={() => setTab('hosts')}
            onOpenQuickStart={() => setTab('quickstart')}
          />
        )}

        {tab === 'marketplace' && (me.role === 'reseller' || me.role === 'superadmin') && (
          <SupplierMarketplace
            me={me}
            panels={panels}
            panelGroups={panelGroups}
            onNotify={notify}
            onRefresh={() => api.me().then(setMe).then(() => loadAll())}
          />
        )}

        {tab === 'hosts' && (me.role === 'reseller' || me.role === 'superadmin') && (
          <MyHosts panels={panels} panelGroups={panelGroups} isSuperAdmin={me.role === 'superadmin'} onNotify={notify} />
        )}
        </Suspense>

        {tab === 'panels' && (
          <div className="space-y-4">
            {/* Top Summary KPI Cards */}
            <div className="grid grid-cols-3 gap-3 lg:gap-4 mp-stagger">
              <div className="soft-card rounded-[22px] p-3.5 lg:p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10.5px] lg:text-[11px] font-semibold text-slate-400">کل پنل‌های متصل</div>
                  <div className="text-lg lg:text-2xl font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {panels.length.toLocaleString('fa-IR')}
                  </div>
                </div>
                <div className="w-9 h-9 lg:w-10 lg:h-10 rounded-xl lg:rounded-2xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                  <Server className="h-4 w-4 lg:h-5 lg:w-5" />
                </div>
              </div>
              <div className="soft-card rounded-[22px] p-3.5 lg:p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10.5px] lg:text-[11px] font-semibold text-slate-400">پنل‌های سالم</div>
                  <div className="text-lg lg:text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                    {panels.filter((p) => p.quality_status === 'healthy').length.toLocaleString('fa-IR')}
                  </div>
                </div>
                <div className="w-9 h-9 lg:w-10 lg:h-10 rounded-xl lg:rounded-2xl bg-emerald-50 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-4 w-4 lg:h-5 lg:w-5" />
                </div>
              </div>
              <div className="soft-card rounded-[22px] p-3.5 lg:p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10.5px] lg:text-[11px] font-semibold text-slate-400">میانگین پینگ</div>
                  <div className="text-lg lg:text-2xl font-black text-sky-600 dark:text-sky-400 tabular-nums mt-0.5" dir="ltr">
                    {(() => {
                      const valid = panels.filter((p) => p.latency_ms > 0);
                      return valid.length > 0
                        ? `${Math.round(valid.reduce((s, p) => s + p.latency_ms, 0) / valid.length)} ms`
                        : '—';
                    })()}
                  </div>
                </div>
                <div className="w-9 h-9 lg:w-10 lg:h-10 rounded-xl lg:rounded-2xl bg-sky-50 dark:bg-sky-500/20 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0">
                  <Activity className="h-4 w-4 lg:h-5 lg:w-5" />
                </div>
              </div>
            </div>

            <div className={`grid gap-5 items-start ${me.role === 'reseller' ? 'lg:grid-cols-1' : 'lg:grid-cols-12'}`}>
              {me.role !== 'reseller' && (
                <form
                  onSubmit={handleAddPanel}
                  className="lg:col-span-4 lg:sticky lg:top-20 soft-card rounded-[24px] p-4 lg:p-5 space-y-3"
                >
                  <div className="flex items-center gap-2.5 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                      <Plus className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="text-xs font-extrabold text-slate-900 dark:text-white">اتصال پنل جدید تامین‌کننده</h2>
                      <p className="text-[10px] text-slate-400">رمزنگاری امن با AES-256</p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">نام پنل</label>
                    <input
                      required
                      placeholder="مثلاً: آلمان 3x-ui"
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">نوع پنل</label>
                      <select
                        value={pType}
                        onChange={(e) => setPType(e.target.value as Panel['panel_type'])}
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-xs font-bold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="3x-ui">3x-ui (ثنایی)</option>
                        <option value="marzban">Marzban (مرزبان)</option>
                        <option value="pasarguard">PasarGuard (پاسارگارد)</option>
                        <option value="nodex">Nodex (نودکس)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">احراز هویت</label>
                      <select
                        value={pAuthType}
                        onChange={(e) => setPAuthType(e.target.value as 'password' | 'token')}
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-xs font-bold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="password">نام کاربری و رمز</option>
                        <option value="token">توکن API</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">آدرس پنل (Base URL)</label>
                    <input
                      required
                      dir="ltr"
                      placeholder="https://panel.domain.com:2053"
                      value={pURL}
                      onChange={(e) => setPURL(e.target.value)}
                      className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left font-mono text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  {pAuthType === 'password' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">نام کاربری *</label>
                        <input
                          required
                          dir="ltr"
                          placeholder="Username"
                          value={pUser}
                          onChange={(e) => setPUser(e.target.value)}
                          className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">رمز عبور *</label>
                        <input
                          required
                          dir="ltr"
                          type="password"
                          placeholder="Password"
                          value={pPass}
                          onChange={(e) => setPPass(e.target.value)}
                          className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">توکن API *</label>
                      <input
                        required
                        dir="ltr"
                        type="password"
                        placeholder="Bearer / API Token"
                        value={pToken}
                        onChange={(e) => setPToken(e.target.value)}
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">قیمت هر گیگ (تومان)</label>
                      <input
                        dir="ltr"
                        type="number"
                        value={pPrice}
                        onChange={(e) => setPPrice(e.target.value)}
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left font-bold tabular-nums text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">کد کوتاه ساب (مثلاً S1)</label>
                      <input
                        dir="ltr"
                        placeholder="S1"
                        value={pCode}
                        onChange={(e) => setPCode(e.target.value)}
                        className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left font-mono font-bold text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pInsecureTLS}
                      onChange={(e) => setPInsecureTLS(e.target.checked)}
                      className="accent-indigo-600"
                    />
                    پذیرش گواهی SSL خودامضا (Self-signed TLS)
                  </label>

                  <button className="mp-btn-primary w-full h-10 rounded-xl text-xs font-extrabold text-white transition active:scale-[0.99]">
                    ذخیره و اتصال پنل
                  </button>
                </form>
              )}

              <div className={`${me.role === 'reseller' ? '' : 'lg:col-span-8'} soft-card rounded-[24px] overflow-hidden`}>
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/60 dark:bg-slate-950/40">
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-indigo-500" />
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                      پنل‌های متصل ({panels.length.toLocaleString('fa-IR')})
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    مدیریت اتصال، کد کوتاه ساب و سلامت پنل‌ها
                  </span>
                </div>

                {panels.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-400">
                    هنوز پنلی متصل نشده است. اولین پنل 3x-ui، Marzban، PasarGuard یا Nodex خود را اضافه کنید.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {panels.map((p) => {
                      const sCode = (p.panel_options as { supplier_code?: string } | undefined)?.supplier_code;
                      return (
                        <div key={p.id} className="p-4 hover:bg-slate-50/60 dark:hover:bg-slate-800/20 transition space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    p.quality_status === 'healthy'
                                      ? 'bg-emerald-500'
                                      : p.quality_status === 'down'
                                        ? 'bg-rose-500'
                                        : 'bg-amber-400'
                                  }`}
                                />
                                <span className="text-sm font-extrabold text-slate-900 dark:text-white">{p.name}</span>
                                {sCode && (
                                  <span dir="ltr" className="rounded-lg bg-indigo-600 text-white px-2 py-0.5 text-[10.5px] font-mono font-black">
                                    [{sCode}]
                                  </span>
                                )}
                                <span dir="ltr" className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10.5px] font-bold uppercase text-indigo-600 dark:text-indigo-300">
                                  {p.panel_type}
                                </span>
                                <span
                                  className={`rounded-lg px-2 py-0.5 text-[10.5px] font-bold ${
                                    p.quality_status === 'healthy'
                                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : p.quality_status === 'down'
                                        ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                        : 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  }`}
                                >
                                  {statusLabel(p.quality_status)} • امتیاز {toFaDigits(p.quality_score)}
                                </span>
                                <span className="rounded-lg bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-0.5 text-[10.5px] font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                  {p.price_per_gb.toLocaleString('fa-IR')} تومان / گیگ
                                </span>
                              </div>
                              {p.base_url && (
                                <p dir="ltr" className="text-[11px] font-mono text-slate-400 text-right truncate">
                                  {p.base_url}
                                </p>
                              )}
                              {p.last_error && (
                                <p dir="ltr" className="text-[11px] font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 rounded-lg px-2.5 py-1 text-left">
                                  {p.last_error}
                                </p>
                              )}
                            </div>

                            {me.role !== 'reseller' && (
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {me.role === 'superadmin' && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={togglingOfflinePanelId === p.id}
                                      onClick={async () => {
                                        const nextVal = !Boolean(p.panel_options?.keep_configs_when_offline);
                                        setTogglingOfflinePanelId(p.id);
                                        try {
                                          await api.updatePanelOfflineFallback(p.id, { keep_configs_when_offline: nextVal });
                                          setPanels((prev) =>
                                            prev.map((x) =>
                                              x.id === p.id
                                                ? { ...x, panel_options: { ...(x.panel_options || {}), keep_configs_when_offline: nextVal } }
                                                : x,
                                            ),
                                          );
                                          notify(
                                            'ok',
                                            nextVal
                                              ? `حفظ کانفیگ‌های پنل «${p.name}» هنگام قطعی فعال شد و کش ساب‌ها بروزرسانی گردید.`
                                              : `پنهان‌سازی خودکار کانفیگ‌های پنل «${p.name}» هنگام قطعی فعال شد.`,
                                          );
                                        } catch (err: unknown) {
                                          notify('err', err instanceof Error ? err.message : 'خطا در تغییر وضعیت');
                                        } finally {
                                          setTogglingOfflinePanelId(null);
                                        }
                                      }}
                                      title="در صورت روشن بودن، هنگام از دسترس خارج شدن آدرس پنل، کانفیگ‌های ذخیره‌شده یا پشتیبان این پنل در ساب کاربران حفظ می‌شوند"
                                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition disabled:opacity-60 ${
                                        p.panel_options?.keep_configs_when_offline
                                          ? 'border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 hover:bg-amber-100'
                                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-amber-400'
                                      }`}
                                    >
                                      <ShieldCheck className="h-3.5 w-3.5" />
                                      {p.panel_options?.keep_configs_when_offline ? 'حفظ در قطعی: روشن' : 'حفظ در قطعی: خاموش'}
                                    </button>
                                    <button
                                      onClick={() => {
                                        setHideCfgPanel(p);
                                        setHideCfgDraft(p.panel_options?.hidden_configs || []);
                                      }}
                                      className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 transition"
                                    >
                                      <Eye className="h-3.5 w-3.5" /> مخفی‌سازی
                                    </button>
                                  </>
                                )}
                                <button
                                  onClick={() => openEditPanel(p)}
                                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-indigo-400 transition"
                                >
                                  <Pencil className="h-3.5 w-3.5" /> ویرایش
                                </button>
                                <button
                                  onClick={() => handleTestPanel(p.id)}
                                  disabled={testingPanelId === p.id}
                                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 disabled:opacity-60 transition"
                                >
                                  <Activity className={`h-3.5 w-3.5 ${testingPanelId === p.id ? 'animate-spin' : ''}`} />
                                  {testingPanelId === p.id ? 'در حال تست...' : 'تست و ورودی‌ها'}
                                </button>
                                <button
                                  onClick={() => api.deletePanel(p.id).then(() => loadAll())}
                                  className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition"
                                  title="حذف پنل"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          {inboundsMap[p.id] && inboundsMap[p.id].length > 0 && (
                            <div dir="ltr" className="flex flex-wrap gap-1.5 border-t border-slate-100 dark:border-slate-800 pt-2.5">
                              {inboundsMap[p.id].map((inb) => (
                                <span key={inb.id + inb.tag} className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-2 py-0.5 text-[10.5px] font-mono text-slate-600 dark:text-slate-300">
                                  #{inb.id} {inb.tag || inb.remark} ({inb.protocol}{inb.port ? `:${inb.port}` : ''})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="space-y-3">
            {/* Sleek Prototype Top Bar: Search + "+ کاربر جدید" */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  placeholder="جستجوی نام کاربری..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pr-8 pl-7 text-xs text-slate-900 dark:text-white focus:border-[#132D58] focus:outline-none transition"
                />
                {userSearch && (
                  <button
                    type="button"
                    onClick={() => setUserSearch('')}
                    className="absolute left-2 top-2 w-5 h-5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px] flex items-center justify-center"
                  >
                    ✕
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setPresetPackages(loadPresetPackages());
                  setShowCreatePriceDetails(false);
                  setShowCreateUserModal(true);
                }}
                className="h-9 px-3.5 rounded-xl bg-[#0B1B36] dark:bg-blue-600 text-white text-xs font-extrabold inline-flex items-center gap-1 shrink-0 hover:opacity-90 transition active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>کاربر جدید</span>
              </button>
            </div>

            {/* Clean Status Pill Filters */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {[
                { k: 'all', l: 'همه', c: users.length },
                { k: 'active', l: 'فعال', c: users.filter((u) => u.status === 'active').length },
                { k: 'limited', l: 'اتمام حجم', c: users.filter((u) => u.status === 'limited').length },
                { k: 'expired', l: 'منقضی', c: users.filter((u) => u.status === 'expired').length },
                { k: 'disabled', l: 'غیرفعال', c: users.filter((u) => u.status === 'disabled').length },
              ].map((st) => {
                const active = userStatusFilter === st.k;
                return (
                  <button
                    key={st.k}
                    type="button"
                    onClick={() => setUserStatusFilter(st.k as typeof userStatusFilter)}
                    className={`shrink-0 rounded-lg px-2.5 py-1 text-[10.5px] font-bold transition tabular-nums ${
                      active
                        ? 'bg-[#0B1B36] dark:bg-white text-white dark:text-slate-900'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    {st.l} ({toFaDigits(st.c)})
                  </button>
                );
              })}
            </div>

            {selectedUserIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-indigo-500/40 bg-indigo-950/40 p-3 text-xs">
                <span className="font-semibold text-indigo-300">{selectedUserIds.length} کاربر انتخاب شده:</span>
                <select
                  value={bulkAction}
                  onChange={(e) => setBulkAction(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-medium"
                >
                  <option value="add_panel">افزودن دسترسی پنل</option>
                  <option value="remove_panel">حذف دسترسی پنل</option>
                  <option value="set_group">تخصیص گروه</option>
                  <option value="enable">فعال‌سازی</option>
                  <option value="disable">غیرفعال‌سازی</option>
                  <option value="extend_days">افزایش روز (+)</option>
                  <option value="add_traffic_gb">افزایش حجم (+GB)</option>
                  <option value="reset_traffic">ریست ترافیک</option>
                  <option value="renew">تمدید (+روز و ریست)</option>
                  <option value="delete">حذف کاربران</option>
                </select>

                {(bulkAction === 'add_panel' || bulkAction === 'remove_panel') && (
                  <>
                    <select
                      value={bulkPanelId}
                      onChange={(e) => setBulkPanelId(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                    >
                      <option value="">انتخاب پنل...</option>
                      {panels.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.panel_type})
                        </option>
                      ))}
                    </select>
                    {bulkAction === 'add_panel' && (
                      <input
                        dir="ltr"
                        type="number"
                        placeholder="Inb/Grp ID"
                        value={bulkInboundId}
                        onChange={(e) => setBulkInboundId(e.target.value)}
                        className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-left"
                      />
                    )}
                  </>
                )}

                {bulkAction === 'set_group' && (
                  <select
                    value={bulkGroupId}
                    onChange={(e) => setBulkGroupId(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                  >
                    <option value="">بدون گروه</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                )}

                {(bulkAction === 'extend_days' || bulkAction === 'renew') && (
                  <input
                    dir="ltr"
                    type="number"
                    value={bulkDays}
                    onChange={(e) => setBulkDays(e.target.value)}
                    className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-left"
                  />
                )}

                {bulkAction === 'add_traffic_gb' && (
                  <input
                    dir="ltr"
                    type="number"
                    value={bulkGB}
                    onChange={(e) => setBulkGB(e.target.value)}
                    className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-left"
                  />
                )}

                <button
                  onClick={handleBulkRun}
                  className="rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white hover:bg-indigo-500"
                >
                  اجرا
                </button>
              </div>
            )}

            {/* Mobile Unified Apple-Style Compact Users List (< md) */}
            <div className="space-y-2.5 md:hidden">
              {filteredUsers.length === 0 ? (
                <div className="soft-card rounded-2xl p-6 text-center text-xs text-slate-500">
                  کاربری یافت نشد.
                </div>
              ) : (
                <>
                  <div className="mp-stagger rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden divide-y divide-slate-200/80 dark:divide-slate-800">
                    {filteredUsers.slice(0, visibleUsersLimit).map((u) => {
                      const pct = u.data_limit_bytes > 0 ? Math.min(100, (u.used_bytes / u.data_limit_bytes) * 100) : 0;
                      const remainBytes = u.data_limit_bytes > 0 ? Math.max(0, u.data_limit_bytes - u.used_bytes) : 0;
                      const daysLeft = u.expire_at
                        ? Math.max(0, Math.ceil((new Date(u.expire_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
                        : null;
                      const isChecked = selectedUserIds.includes(u.id);
                      const isOpen = expandedUserId === u.id;
                      const expiryText =
                        u.status === 'active' && u.on_hold_days && u.on_hold_days > 0 && !u.expire_at
                          ? `${toFaDigits(u.on_hold_days)} روز (در انتظار اتصال)`
                          : u.status === 'active' && daysLeft !== null
                            ? `${toFaDigits(daysLeft)} روز مانده`
                            : statusLabel(u.status);
                      return (
                        <div
                          key={`${u.id}-mob`}
                          className={`transition ${
                            isChecked
                              ? 'bg-blue-50/60 dark:bg-blue-950/30'
                              : isOpen
                                ? 'bg-slate-50/70 dark:bg-slate-900/60'
                                : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                          }`}
                        >
                          {/* Collapsed 1-Line Summary Row (PasarGuard style) */}
                          <div
                            onClick={() => setExpandedUserId((cur) => (cur === u.id ? null : u.id))}
                            className="px-3.5 py-3 flex items-center justify-between gap-2 cursor-pointer select-none"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() =>
                                  setSelectedUserIds((prev) =>
                                    prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id],
                                  )
                                }
                                className="h-3.5 w-3.5 accent-[#0B1B36] rounded shrink-0"
                              />
                              <span
                                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                                  u.status === 'active'
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-400'
                                }`}
                              >
                                <Wifi className="h-3 w-3" />
                              </span>
                              <span dir="ltr" className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                {u.username}
                              </span>
                              {me.role === 'superadmin' && (() => {
                                const owner = adminAccounts.find((a) => a.id === u.reseller_id);
                                return owner ? (
                                  <span className="rounded-md bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/70 dark:border-indigo-500/30 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-700 dark:text-indigo-300 shrink-0">
                                    {owner.name}
                                  </span>
                                ) : null;
                              })()}
                              {((u.reserved_days || 0) > 0 || (u.reserved_gb || 0) > 0) && (
                                <span className="rounded bg-amber-50 dark:bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-800 dark:text-amber-300 shrink-0">
                                  رزرو
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span dir="ltr" className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                                {formatShortBytes(u.used_bytes)} / {u.data_limit_bytes > 0 ? formatShortBytes(u.data_limit_bytes) : '∞'}
                              </span>
                              <ChevronDown
                                className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                              />
                            </div>
                          </div>

                          {/* Expanded Details & Clean Action Bar */}
                          {isOpen && (
                            <div className="px-3.5 pb-3 pt-1 space-y-2.5 border-t border-slate-100 dark:border-slate-800/80">
                              <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden mt-1.5">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    pct > 85 ? 'bg-rose-500' : pct > 70 ? 'bg-amber-500' : 'bg-[#132D58] dark:bg-blue-400'
                                  }`}
                                  style={{ width: `${Math.max(4, pct)}%` }}
                                />
                              </div>

                              <div className="flex items-center justify-between text-[10.5px] tabular-nums">
                                <span className="text-slate-500">
                                  مانده:{' '}
                                  <strong dir="ltr" className="text-[#132D58] dark:text-blue-300">
                                    {u.data_limit_bytes > 0 ? formatShortBytes(remainBytes) : 'نامحدود'}
                                  </strong>
                                </span>
                                <span className="font-bold text-slate-600 dark:text-slate-300">{expiryText}</span>
                              </div>

                              {u.note && (
                                <p className="text-[10px] text-slate-400 truncate">یادداشت: {u.note}</p>
                              )}

                              {((u.reserved_days || 0) > 0 || (u.reserved_gb || 0) > 0) && (
                                <div className="rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200/70 dark:border-amber-500/30 px-2.5 py-1 text-[10px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                                  بسته رزرو:{' '}
                                  {u.reserved_gb ? `${toFaDigits(u.reserved_gb)} گیگ` : ''}
                                  {u.reserved_gb && u.reserved_days ? ' • ' : ''}
                                  {u.reserved_days ? `${toFaDigits(u.reserved_days)} روز` : ''}
                                </div>
                              )}

                              <div className="flex items-center justify-between gap-1.5 pt-0.5">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    title="کپی ساب و QR"
                                    onClick={() => setSubQrModal({ username: u.username, url: u.sub_url })}
                                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#132D58] dark:text-blue-300 hover:border-[#132D58] inline-flex items-center gap-1 text-[10px] font-bold transition active:scale-95"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                    <span>کپی ساب</span>
                                  </button>
                                  <button
                                    type="button"
                                    title="مشاهده کانفیگ‌ها"
                                    onClick={() => handlePreviewSub(u)}
                                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-[#132D58] inline-flex items-center gap-1 text-[10px] font-bold transition active:scale-95"
                                  >
                                    <Link2 className="h-3.5 w-3.5" />
                                    <span>کانفیگ‌ها</span>
                                  </button>
                                  <button
                                    type="button"
                                    title="تمدید اشتراک"
                                    onClick={() => {
                                      setPresetPackages(loadPresetPackages());
                                      setRenewUser(u);
                                      setRenewDays('30');
                                      setRenewResetTraffic(true);
                                      setRenewAddGB('0');
                                      setRenewOnHold(false);
                                      setRenewReserve(false);
                                    }}
                                    className="h-8 px-2.5 rounded-lg bg-[#0B1B36] dark:bg-blue-600 text-white hover:opacity-90 inline-flex items-center gap-1 text-[10px] font-extrabold transition active:scale-95"
                                  >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    <span>تمدید</span>
                                  </button>
                                </div>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    title="ویرایش"
                                    onClick={() => openEditUser(u)}
                                    className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-[#132D58] flex items-center justify-center transition active:scale-95"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="حذف کاربر"
                                    onClick={() => setDeletingUser(u)}
                                    className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100 flex items-center justify-center transition active:scale-95"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {filteredUsers.length > visibleUsersLimit && (
                    <button
                      type="button"
                      onClick={() => setVisibleUsersLimit((n) => n + 30)}
                      className="w-full rounded-2xl border border-indigo-500/30 bg-indigo-500/10 py-2.5 text-xs font-bold text-indigo-400 hover:bg-indigo-500/20 transition"
                    >
                      نمایش بیشتر ({toFaDigits(filteredUsers.length - visibleUsersLimit)} کاربر باقی‌مانده)
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Clean PasarGuard-style Desktop Users Table */}
            <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-medium text-slate-400">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedUserIds.length === filteredUsers.length && filteredUsers.length > 0}
                        onChange={() =>
                          setSelectedUserIds(
                            selectedUserIds.length === filteredUsers.length ? [] : filteredUsers.map((u) => u.id),
                          )
                        }
                      />
                    </th>
                    <th className="px-4 py-3">نام کاربری</th>
                    <th className="px-4 py-3">وضعیت / انقضا</th>
                    <th className="px-4 py-3">مصرف داده</th>
                    <th className="px-4 py-3 text-left">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                        کاربری یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => {
                      const pct = u.data_limit_bytes > 0 ? Math.min(100, (u.used_bytes / u.data_limit_bytes) * 100) : 0;
                      const daysLeft = u.expire_at
                        ? Math.max(0, Math.ceil((new Date(u.expire_at).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
                        : null;
                      const isExpanded = expandedUserId === u.id;
                      return (
                        <>
                          <tr key={u.id} className="hover:bg-slate-800/30 transition">
                            <td className="px-4 py-3.5">
                              <input
                                type="checkbox"
                                checked={selectedUserIds.includes(u.id)}
                                onChange={() =>
                                  setSelectedUserIds((prev) =>
                                    prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id],
                                  )
                                }
                              />
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setExpandedUserId(isExpanded ? null : u.id)}
                                  dir="ltr"
                                  className="font-bold text-slate-100 hover:text-indigo-300"
                                >
                                  {u.username}
                                </button>
                                {me.role === 'superadmin' && (() => {
                                  const owner = adminAccounts.find((a) => a.id === u.reseller_id);
                                  return owner ? (
                                    <span className="rounded-md bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/70 dark:border-indigo-500/30 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 shrink-0">
                                      {owner.name}
                                    </span>
                                  ) : null;
                                })()}
                                {u.group_name && (
                                  <span
                                    className="rounded px-1.5 py-0.5 text-[10px] font-medium text-white"
                                    style={{ backgroundColor: u.group_color || '#6366f1' }}
                                  >
                                    {u.group_name}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setExpandedUserId(isExpanded ? null : u.id)}
                                  className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700 tabular-nums"
                                >
                                  {u.panel_accounts?.filter((pa) => pa.is_active).length || 0} پنل
                                </button>
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                    u.status === 'active'
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : 'bg-rose-500/15 text-rose-300'
                                  }`}
                                >
                                  {statusLabel(u.status)}
                                </span>
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                  {daysLeft !== null ? `پایان در ${daysLeft} روز` : 'بدون محدودیت زمانی'}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 min-w-[200px]">
                              <div className="space-y-1.5">
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                                  <div
                                    className={`h-full ${pct > 85 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                                  <span>
                                    {formatBytes(u.used_bytes)} / {u.data_limit_bytes ? formatBytes(u.data_limit_bytes) : 'نامحدود'}
                                  </span>
                                  <span>مجموع: {formatBytes(u.lifetime_used_bytes)}</span>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  title="کپی لینک ساب و QR"
                                  onClick={() => setSubQrModal({ username: u.username, url: u.sub_url })}
                                  className="rounded-lg p-1.5 text-indigo-300 hover:bg-indigo-500/15"
                                >
                                  <QrCode className="h-4 w-4" />
                                </button>
                                <button
                                  title="پیش‌نمایش کانفیگ‌ها"
                                  onClick={() => handlePreviewSub(u)}
                                  className="rounded-lg p-1.5 text-emerald-300 hover:bg-emerald-500/15"
                                >
                                  <Eye className="h-4 w-4" />
                                </button>
                                <button
                                  title="سینک ترافیک"
                                  onClick={() => api.syncUser(u.id).then(() => loadAll())}
                                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800"
                                >
                                  <RefreshCw className="h-4 w-4" />
                                </button>
                                <button
                                  title="تمدید"
                                  onClick={() => { setRenewUser(u); setRenewDays('30'); setRenewResetTraffic(true); setRenewAddGB('0'); setRenewOnHold(false); setRenewReserve(false); }}
                                  className="rounded-lg p-1.5 text-sky-300 hover:bg-sky-500/15"
                                >
                                  <CalendarPlus className="h-4 w-4" />
                                </button>
                                <button
                                  title="ریست ترافیک"
                                  onClick={() => api.resetUser(u.id).then(() => { notify('ok', 'ترافیک دوره فعلی ریست شد.'); loadAll(); })}
                                  className="rounded-lg p-1.5 text-amber-300 hover:bg-amber-500/15"
                                >
                                  <RotateCcw className="h-4 w-4" />
                                </button>
                                <button
                                  title="ویرایش کاربر و پنل‌ها"
                                  onClick={() => openEditUser(u)}
                                  className="rounded-lg p-1.5 text-slate-200 hover:bg-slate-800"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  title="حذف"
                                  onClick={() => setDeletingUser(u)}
                                  className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/15"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr key={`${u.id}-exp`} className="bg-slate-950/60">
                              <td colSpan={5} className="px-6 py-3">
                                <div className="grid gap-2 sm:grid-cols-3">
                                  {u.panel_accounts?.map((pa) => (
                                    <div key={pa.id} className={`rounded-xl border border-slate-800 bg-slate-900 p-2.5 text-xs ${!pa.is_active ? 'opacity-60' : ''}`}>
                                      <div className="flex items-center justify-between">
                                        <span className="font-semibold text-slate-200">
                                          {pa.panel_name} <span className="font-light text-slate-400">({pa.panel_type})</span>
                                        </span>
                                        <span className={!pa.is_active ? 'text-slate-400' : pa.sync_status === 'synced' ? 'text-emerald-400' : 'text-rose-400'}>
                                          {!pa.is_active ? 'آرشیوشده' : statusLabel(pa.sync_status)}
                                        </span>
                                      </div>
                                      <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                                        مصرف: {formatBytes(pa.last_synced_used_bytes + (pa.archived_used_bytes || 0))}
                                      </p>
                                      {pa.sync_error && <p dir="ltr" className="mt-1 text-[10px] text-rose-400 text-left">{pa.sync_error}</p>}
                                    </div>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Create User Modal */}
            {showCreateUserModal && (
              <div
                onClick={() => setShowCreateUserModal(false)}
                className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4 backdrop-blur-sm"
              >
                <form
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={handleCreateUser}
                  className="w-full max-w-lg space-y-3.5 rounded-t-[28px] sm:rounded-[26px] border border-slate-700 bg-slate-900 p-5 shadow-2xl max-h-[90vh] flex flex-col"
                >
                  <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto shrink-0 sm:hidden" />
                  <div className="flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                        <Plus className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-extrabold text-white">ایجاد کاربر جدید</h3>
                        <p className="text-[10.5px] text-slate-400">ساخت همزمان روی پنل‌های گروه انتخاب‌شده</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCreateUserModal(false)}
                      className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center text-xs"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="space-y-3.5 overflow-y-auto flex-1 pr-0.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">نام کاربری (انگلیسی)</label>
                      <input
                        required
                        dir="ltr"
                        placeholder="e.g. ali_vip_01"
                        value={uName}
                        onChange={(e) => setUName(e.target.value)}
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-left font-medium text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    {/* 2. Volume & Days + Compact Preset Chips */}
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-300 mb-1">حجم کل (گیگ)</label>
                          <input
                            dir="ltr"
                            type="number"
                            value={uLimitGB}
                            onChange={(e) => setULimitGB(e.target.value)}
                            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-left font-bold text-white tabular-nums focus:border-indigo-500 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-300 mb-1">مدت اعتبار (روز)</label>
                          <input
                            dir="ltr"
                            type="number"
                            value={uDays}
                            onChange={(e) => setUDays(e.target.value)}
                            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-left font-bold text-white tabular-nums focus:border-indigo-500 focus:outline-none"
                          />
                        </div>
                      </div>

                      {presetPackages.some((p) => p.forCreate && p.gb > 0 && p.days > 0) && (
                        <div className="flex flex-wrap gap-1.5 text-[10px] font-bold tabular-nums">
                          {presetPackages
                            .filter((p) => p.forCreate && p.gb > 0 && p.days > 0)
                            .slice(0, 4)
                            .map((pkg) => (
                              <button
                                key={pkg.id}
                                type="button"
                                title={pkg.title}
                                onClick={() => {
                                  setULimitGB(String(pkg.gb));
                                  setUDays(String(pkg.days));
                                }}
                                className={`flex flex-col items-start rounded-xl border px-3 py-1.5 text-right transition ${
                                  Number(uLimitGB) === pkg.gb && Number(uDays) === pkg.days
                                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-200 shadow-xs'
                                    : 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-950/70 text-slate-600 dark:text-slate-300 hover:border-indigo-300'
                                }`}
                              >
                                <span className="text-[10.5px] font-extrabold leading-tight">{pkg.title}</span>
                                <span className="text-[9.5px] opacity-75 tabular-nums">
                                  {toFaDigits(pkg.gb)} گیگ • {toFaDigits(pkg.days)} روز
                                </span>
                              </button>
                            ))}
                        </div>
                      )}
                    </div>

                    {/* 3. Supplier Group */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-slate-300">گروه تامین‌کننده</label>
                        <button
                          type="button"
                          onClick={() => setShowManualPanels((v) => !v)}
                          className="text-[10.5px] font-semibold text-indigo-500 dark:text-indigo-400 hover:underline"
                        >
                          {showManualPanels ? 'بستن انتخاب تکی' : 'انتخاب تکی پنل‌ها'}
                        </button>
                      </div>
                      <select
                        value={
                          panelGroups.find(
                            (pg) =>
                              pg.panel_ids.length > 0 &&
                              pg.panel_ids.length === selectedPanelIds.length &&
                              pg.panel_ids.every((id) => selectedPanelIds.includes(id)),
                          )?.id || ''
                        }
                        onChange={(e) => {
                          const found = panelGroups.find((pg) => pg.id === e.target.value);
                          if (found) setSelectedPanelIds(found.panel_ids);
                        }}
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-semibold text-slate-100 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="">-- انتخاب گروه --</option>
                        {panelGroups.map((pg, idx) => (
                          <option key={pg.id} value={pg.id}>
                            {toFaDigits(idx + 1)}- {pg.name} ({toFaDigits(pg.panel_ids.length)} پنل)
                          </option>
                        ))}
                      </select>

                      {showManualPanels && (
                        <div className="max-h-36 space-y-1.5 overflow-y-auto pt-1">
                          {panels.map((p) => (
                            <div key={p.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs">
                              <label className="flex items-center gap-2 font-medium">
                                <input
                                  type="checkbox"
                                  checked={selectedPanelIds.includes(p.id)}
                                  onChange={() => togglePanelSelect(p.id)}
                                />
                                <span>{p.name}</span>
                                <span className="font-light text-slate-500">({p.panel_type})</span>
                              </label>
                              {(p.panel_type === '3x-ui' || p.panel_type === 'pasarguard' || p.panel_type === 'nodex') && selectedPanelIds.includes(p.id) && (
                                <input
                                  dir="ltr"
                                  type="number"
                                  placeholder={p.panel_type === 'pasarguard' ? 'Group ID' : p.panel_type === 'nodex' ? 'Service ID' : 'Inb ID'}
                                  className="w-20 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-xs text-left"
                                  onChange={(e) =>
                                    setInboundOverrides((prev) => ({ ...prev, [p.id]: Number(e.target.value) || 0 }))
                                  }
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 4. Start Timer on First Connection (default ON) */}
                    <label className="flex items-center justify-between gap-2 rounded-xl border border-indigo-500/25 bg-indigo-950/25 px-3 py-2 text-xs text-slate-200 cursor-pointer">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={uOnHold}
                          onChange={(e) => setUOnHold(e.target.checked)}
                          className="accent-indigo-600 rounded"
                        />
                        <span className="font-bold">محاسبه زمان از اولین اتصال</span>
                      </div>
                      <span className="text-[10px] text-indigo-300">شروع پس از اولین مصرف</span>
                    </label>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">یادداشت (اختیاری)</label>
                      <input
                        placeholder="مثلاً: خریدار تلگرام - پلن ماهانه"
                        value={uNote}
                        onChange={(e) => setUNote(e.target.value)}
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    {/* Separate Price Breakdown Box for Resellers */}
                    {me.role === 'reseller' && selectedPanelIds.length > 0 && (() => {
                      const selPanels = panels.filter((p) => selectedPanelIds.includes(p.id));
                      const maxPrice = selPanels.length > 0 ? Math.max(...selPanels.map((p) => p.price_per_gb || 0)) : 0;
                      return (
                        <div className="rounded-2xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/75 dark:bg-indigo-500/10 p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">حداکثر تعرفه هر گیگابایت برای شما</div>
                              <div className="text-base font-black text-indigo-700 dark:text-indigo-300 tabular-nums mt-0.5">
                                {Math.round(maxPrice).toLocaleString('fa-IR')} <span className="text-[11px] font-semibold">تومان / گیگ</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowCreatePriceDetails((v) => !v)}
                              className="shrink-0 rounded-xl border border-indigo-200 dark:border-indigo-500/40 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-extrabold text-indigo-600 dark:text-indigo-300 shadow-xs hover:border-indigo-400 transition"
                            >
                              {showCreatePriceDetails ? 'بستن جزئیات' : 'جزئیات قیمت'}
                            </button>
                          </div>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-4">
                            هزینه نهایی بر اساس مصرف واقعی کاربر از هر تامین‌کننده محاسبه می‌شود؛ برای مشاهده تعرفه دقیق هر پنل روی «جزئیات قیمت» بزنید.
                          </p>
                          {showCreatePriceDetails && (
                            <div className="border-t border-indigo-200/70 dark:border-indigo-500/20 pt-2 space-y-1.5">
                              {selPanels.map((sp) => (
                                <div key={sp.id} className="flex items-center justify-between rounded-xl bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 text-[11px]">
                                  <span className="text-slate-700 dark:text-slate-200 font-bold truncate">{sp.name}</span>
                                  <span className="text-indigo-600 dark:text-indigo-300 font-extrabold tabular-nums shrink-0">
                                    {Math.round(sp.price_per_gb).toLocaleString('fa-IR')} ت / گیگ
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  <button type="submit" className="mp-btn-primary w-full rounded-2xl py-3 text-xs font-bold text-white shrink-0">
                    ایجاد کاربر
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {tab === 'wallet' && wallet && (
          <div className="space-y-4">
            {me.role === 'superadmin' && (
              <div className="grid gap-4 lg:grid-cols-12">
                <div className="lg:col-span-5 soft-card rounded-[24px] overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <h3 className="text-xs font-extrabold">درخواست‌های شارژ کیف پول ({toFaDigits(adminTopups.length)})</h3>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
                    {adminTopups.length === 0 ? (
                      <p className="p-4 text-xs text-slate-400">درخواست شارژی وجود ندارد.</p>
                    ) : (
                      adminTopups.map((tp) => (
                        <div key={tp.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-bold truncate">
                              {tp.reseller_name} • <span className="text-emerald-600 dark:text-emerald-400 tabular-nums">{tp.amount.toLocaleString()} ت</span>
                            </div>
                            <div dir="ltr" className="text-[10px] text-slate-400 truncate text-right">
                              {tp.method} • {tp.reference_code || 'رسید تصویری'}
                            </div>
                            {tp.receipt_url && (
                              <a href={tp.receipt_url} target="_blank" rel="noreferrer" className="inline-block mt-0.5 text-[10px] font-bold text-indigo-400 hover:underline">
                                📷 مشاهده تصویر رسید
                              </a>
                            )}
                          </div>
                          {tp.status === 'pending' ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => api.adminResolveTopup(tp.id, { status: 'approved', admin_note: 'تایید و شارژ شد' }).then(() => { notify('ok', 'کیف پول خرده‌فروش شارژ شد.'); loadAll(); })}
                                className="rounded-xl bg-emerald-600 px-2.5 py-1 text-[10.5px] font-bold text-white"
                              >
                                تایید
                              </button>
                              <button
                                onClick={() => api.adminResolveTopup(tp.id, { status: 'rejected', admin_note: 'نامعتبر' }).then(() => { notify('ok', 'درخواست رد شد.'); loadAll(); })}
                                className="rounded-xl bg-rose-50 dark:bg-rose-500/15 px-2.5 py-1 text-[10.5px] font-bold text-rose-600 dark:text-rose-300"
                              >
                                رد
                              </button>
                            </div>
                          ) : (
                            <span className={`text-[10.5px] font-bold ${tp.status === 'approved' ? 'text-emerald-500' : 'text-rose-500'}`}>
                              {tp.status === 'approved' ? 'تاییدشده' : 'ردشده'}
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="lg:col-span-7 space-y-4">
                  <div className="soft-card rounded-[24px] overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                      <h3 className="text-xs font-extrabold">درخواست‌های تسویه تامین‌کننده‌ها ({toFaDigits(adminPayouts.length)})</h3>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                      {adminPayouts.length === 0 ? (
                        <p className="p-4 text-xs text-slate-400">درخواست تسویه‌ای وجود ندارد.</p>
                      ) : (
                        adminPayouts.map((po) => (
                          <div key={po.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="font-bold truncate">
                                {po.supplier_name} • <span className="text-emerald-600 dark:text-emerald-400 tabular-nums">{po.amount.toLocaleString()} ت</span>
                              </div>
                              <div dir="ltr" className="text-[10px] text-slate-400 truncate text-right">{po.destination}</div>
                            </div>
                            {po.status === 'pending' ? (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  onClick={() => api.adminResolvePayout(po.id, { status: 'approved', admin_note: 'پرداخت شد' }).then(() => { notify('ok', 'تسویه تایید شد.'); loadAll(); })}
                                  className="rounded-xl bg-emerald-600 px-2.5 py-1 text-[10.5px] font-bold text-white"
                                >
                                  پرداخت
                                </button>
                                <button
                                  onClick={() => api.adminResolvePayout(po.id, { status: 'rejected', admin_note: 'رد توسط ادمین' }).then(() => { notify('ok', 'درخواست رد و مبلغ برگردانده شد.'); loadAll(); })}
                                  className="rounded-xl bg-rose-50 dark:bg-rose-500/15 px-2.5 py-1 text-[10.5px] font-bold text-rose-600 dark:text-rose-300"
                                >
                                  رد
                                </button>
                              </div>
                            ) : (
                              <span className={`text-[10.5px] font-bold ${po.status === 'approved' ? 'text-emerald-500' : 'text-rose-500'}`}>
                                {po.status === 'approved' ? 'پرداخت‌شده' : 'ردشده'}
                              </span>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
            <WalletView
              me={me}
              wallet={wallet}
              adminAccounts={adminAccounts}
              onSwitchAccount={(accountId) => api.getWallet(accountId).then(setWallet)}
              onNotify={notify}
              onRefreshAll={loadAll}
            />
          </div>
        )}

        {tab === 'apikeys' && (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <h2 className="flex items-center gap-2 text-base font-bold">
                <KeyRound className="h-4 w-4 text-indigo-400" /> ساخت کلید API ربات‌ها
              </h2>
              <p className="text-xs font-light leading-relaxed text-slate-400">
                از هدر <code dir="ltr" className="text-indigo-300">X-API-Key</code> در ربات‌های تلگرام (<span dir="ltr">yuz, wolf, hiworld</span>) برای ساخت، تمدید و دریافت لینک ساب استفاده کنید.
              </p>
              <input
                dir="ltr"
                placeholder="Bot Name (e.g. yuz-bot, wolf-bot)"
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-left"
              />
              <button
                onClick={async () => {
                  try {
                    const res = await api.createAPIKey(keyName);
                    setNewRawKey(res.api_key);
                    notify('ok', 'کلید API ساخته شد! همین الان کپیش کنید.');
                    loadAll();
                  } catch (e: unknown) {
                    notify('err', e instanceof Error ? e.message : 'خطا');
                  }
                }}
                className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
              >
                تولید کلید API جدید
              </button>
              {newRawKey && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
                  <p className="font-semibold text-emerald-300">فقط یک‌بار نمایش داده می‌شود — کپی کنید:</p>
                  <code dir="ltr" className="mt-1 block break-all text-left text-white">{newRawKey}</code>
                </div>
              )}
            </div>
            <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-2">
              <h3 className="text-base font-bold">کلیدهای API فعال</h3>
              {apiKeys.map((k) => (
                <div key={k.id} className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2.5 text-xs">
                  <div>
                    <span dir="ltr" className="font-semibold text-slate-200">{k.name}</span>
                    <span dir="ltr" className="mr-2 font-mono text-slate-400">{k.key_prefix}...</span>
                    <p className="font-light text-slate-500">
                      آخرین استفاده: {k.last_used_at ? new Date(k.last_used_at).toLocaleString('fa-IR') : 'هرگز'}
                    </p>
                  </div>
                  <button onClick={() => api.deleteAPIKey(k.id).then(() => loadAll())} className="text-rose-400 hover:text-rose-300">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {(tab === 'admin' ||
          tab === 'admin_overview' ||
          tab === 'admin_members' ||
          tab === 'admin_reseller_groups' ||
          tab === 'admin_domains' ||
          tab === 'admin_content' ||
          tab === 'admin_system' ||
          tab === 'admin_logs') &&
          me.role === 'superadmin' && (
          <SuperAdminView
            section={
              tab === 'admin_members'
                ? 'members'
                : tab === 'admin_reseller_groups'
                  ? 'reseller_groups'
                  : tab === 'admin_domains'
                    ? 'domains'
                    : tab === 'admin_content'
                      ? 'content'
                      : tab === 'admin_system'
                        ? 'system'
                        : tab === 'admin_logs'
                          ? 'logs'
                          : 'overview'
            }
            onNavigateSection={(sec) => {
              const map: Record<string, AppTab> = {
                overview: 'admin_overview',
                members: 'admin_members',
                reseller_groups: 'admin_reseller_groups',
                domains: 'admin_domains',
                content: 'admin_content',
                system: 'admin_system',
                logs: 'admin_logs',
                finance: 'wallet',
              };
              setTab(map[sec] || 'admin_overview');
            }}
            accounts={adminAccounts}
            panels={panels}
            panelGroups={panelGroups}
            usersCount={users.length}
            activeUsersCount={users.filter((u) => u.status === 'active').length}
            subDomains={subDomains}
            panelDomain={panelDomain}
            setPanelDomain={setPanelDomain}
            tgToken={tgToken}
            setTgToken={setTgToken}
            tgApiBase={tgApiBase}
            setTgApiBase={setTgApiBase}
            tgSupportUrl={tgSupportUrl}
            setTgSupportUrl={setTgSupportUrl}
            tgMiniAppUrl={tgMiniAppUrl}
            setTgMiniAppUrl={setTgMiniAppUrl}
            tgTokenMask={tgTokenMask}
            syncErrors={adminSyncErrors}
            bulkJobs={adminBulkJobs}
            syncQueue={adminSyncQueue}
            onRefreshSyncErrors={() =>
              api.adminListSyncErrors().then((se) => {
                setAdminSyncErrors(se?.sync_errors || []);
                setAdminBulkJobs(se?.bulk_jobs || []);
                setAdminSyncQueue(se?.sync_queue || []);
              }).catch(() => {})
            }
            onNotify={notify}
            onRefreshAll={() => loadAll()}
            onNavigateTab={(t) => setTab(t)}
            onImpersonate={(acc, tok) => {
              const curTok = getStoredToken();
              if (curTok) {
                localStorage.setItem('mixpanels_admin_return_token', curTok);
              }
              setStoredToken(tok);
              setMe(acc);
              setTab(resolveSavedTab(acc.role));
              loadAll(acc);
              notify('ok', `با اکانت ${acc.name} وارد شدید.`);
            }}
            financeSlot={
              <div className="space-y-3.5">
                {/* Pending Topups */}
                <div className="soft-card rounded-[24px] overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <h3 className="text-xs font-extrabold">درخواست‌های شارژ کیف پول ({toFaDigits(adminTopups.length)})</h3>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {adminTopups.length === 0 ? (
                      <p className="p-4 text-xs text-slate-400">درخواست شارژی وجود ندارد.</p>
                    ) : (
                      adminTopups.map((tp) => (
                        <div key={tp.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-bold truncate">
                              {tp.reseller_name} • <span className="text-emerald-600 dark:text-emerald-400 tabular-nums">{tp.amount.toLocaleString()} ت</span>
                            </div>
                            <div dir="ltr" className="text-[10px] text-slate-400 truncate text-right">
                              {tp.method} • {tp.reference_code || 'رسید تصویری'}
                            </div>
                            {tp.receipt_url && (
                              <a
                                href={tp.receipt_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-block mt-0.5 text-[10px] font-bold text-indigo-400 hover:underline"
                              >
                                📷 مشاهده تصویر رسید
                              </a>
                            )}
                          </div>
                          {tp.status === 'pending' ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => api.adminResolveTopup(tp.id, { status: 'approved', admin_note: 'تایید و شارژ شد' }).then(() => { notify('ok', 'کیف پول خرده‌فروش شارژ شد.'); loadAll(); })}
                                className="rounded-xl bg-emerald-600 px-2.5 py-1 text-[10.5px] font-bold text-white"
                              >
                                تایید
                              </button>
                              <button
                                onClick={() => api.adminResolveTopup(tp.id, { status: 'rejected', admin_note: 'نامعتبر' }).then(() => { notify('ok', 'درخواست رد شد.'); loadAll(); })}
                                className="rounded-xl bg-rose-50 dark:bg-rose-500/15 px-2.5 py-1 text-[10.5px] font-bold text-rose-600 dark:text-rose-300"
                              >
                                رد
                              </button>
                            </div>
                          ) : (
                            <span className={`text-[10.5px] font-bold ${tp.status === 'approved' ? 'text-emerald-500' : 'text-rose-500'}`}>
                              {tp.status === 'approved' ? 'تاییدشده' : 'ردشده'}
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Pending Payouts */}
                <div className="soft-card rounded-[24px] overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
                    <h3 className="text-xs font-extrabold">درخواست‌های تسویه تامین‌کننده‌ها ({toFaDigits(adminPayouts.length)})</h3>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {adminPayouts.length === 0 ? (
                      <p className="p-4 text-xs text-slate-400">درخواست تسویه‌ای وجود ندارد.</p>
                    ) : (
                      adminPayouts.map((po) => (
                        <div key={po.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-bold truncate">
                              {po.supplier_name} • <span className="text-emerald-600 dark:text-emerald-400 tabular-nums">{po.amount.toLocaleString()} ت</span>
                            </div>
                            <div dir="ltr" className="text-[10px] text-slate-400 truncate text-right">{po.destination}</div>
                          </div>
                          {po.status === 'pending' ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => api.adminResolvePayout(po.id, { status: 'approved', admin_note: 'پرداخت شد' }).then(() => { notify('ok', 'تسویه تایید شد.'); loadAll(); })}
                                className="rounded-xl bg-emerald-600 px-2.5 py-1 text-[10.5px] font-bold text-white"
                              >
                                پرداخت
                              </button>
                              <button
                                onClick={() => api.adminResolvePayout(po.id, { status: 'rejected', admin_note: 'رد توسط ادمین' }).then(() => { notify('ok', 'درخواست رد و مبلغ برگردانده شد.'); loadAll(); })}
                                className="rounded-xl bg-rose-50 dark:bg-rose-500/15 px-2.5 py-1 text-[10.5px] font-bold text-rose-600 dark:text-rose-300"
                              >
                                رد
                              </button>
                            </div>
                          ) : (
                            <span className={`text-[10.5px] font-bold ${po.status === 'approved' ? 'text-emerald-500' : 'text-rose-500'}`}>
                              {po.status === 'approved' ? 'پرداخت‌شده' : 'ردشده'}
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Tiers & Campaigns */}
                <div className="soft-card rounded-[24px] p-4 space-y-2.5">
                  <h3 className="text-xs font-extrabold">پلکان کمیسیون و کمپین‌های تخفیف</h3>
                  <div className="grid grid-cols-4 gap-1.5">
                    <select value={tRole} onChange={(e) => setTRole(e.target.value as 'reseller' | 'supplier')} className="h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-1.5 text-[10.5px] font-bold">
                      <option value="reseller">همکار</option>
                      <option value="supplier">تامین</option>
                    </select>
                    <input dir="ltr" type="number" placeholder="حداقل GB" value={tMinGB} onChange={(e) => setTMinGB(e.target.value)} className="h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2 text-[10.5px] text-left" />
                    <input dir="ltr" type="number" step="0.005" placeholder="نرخ (0.05)" value={tRate} onChange={(e) => setTRate(e.target.value)} className="h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2 text-[10.5px] text-left" />
                    <button
                      onClick={() =>
                        api
                          .adminCreateTier({ role: tRole, min_consumed_gb: Number(tMinGB), commission_rate: Number(tRate), label: `${roleLabel(tRole)} ≥ ${tMinGB} GB` })
                          .then(() => { notify('ok', 'پله کمیسیون ذخیره شد.'); loadAll(); })
                      }
                      className="mp-btn-primary h-8 rounded-xl text-[10.5px] font-bold text-white"
                    >
                      + پله
                    </button>
                  </div>
                  {tiers.map((t) => (
                    <div key={t.id} className="flex items-center justify-between rounded-xl bg-[#F8FAFC] dark:bg-slate-950 px-3 py-1.5 text-[11px] tabular-nums">
                      <span>{roleLabel(t.role)} ≥ {t.min_consumed_gb.toLocaleString()}G ← {(t.commission_rate * 100).toFixed(1)}٪</span>
                      <button onClick={() => api.adminDeleteTier(t.id).then(() => loadAll())} className="text-rose-500"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                  <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <input placeholder="نام کمپین" value={cName} onChange={(e) => setCName(e.target.value)} className="col-span-2 h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2 text-[10.5px]" />
                    <input dir="ltr" type="number" step="0.05" placeholder="تخفیف" value={cDisc} onChange={(e) => setCDisc(e.target.value)} className="h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2 text-[10.5px] text-left" />
                    <button
                      onClick={() =>
                        api.adminCreateCampaign({ name: cName, discount_rate: Number(cDisc), days: Number(cDays) })
                          .then(() => { setCName(''); notify('ok', 'کمپین فعال شد.'); loadAll(); })
                      }
                      className="rounded-xl bg-emerald-600 h-8 text-[10.5px] font-bold text-white"
                    >
                      شروع
                    </button>
                  </div>
                  {campaigns.map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded-xl bg-[#F8FAFC] dark:bg-slate-950 px-3 py-1.5 text-[11px] tabular-nums">
                      <span>{c.name} — {(c.discount_rate * 100).toFixed(0)}٪</span>
                      <button onClick={() => api.adminDeleteCampaign(c.id).then(() => loadAll())} className="text-rose-500"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                </div>
              </div>
            }
          />
        )}
      </main>

      {editingPanel && (
        <div
          onClick={() => setEditingPanel(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
        >
          <form
            autoComplete="off"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEditPanel}
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-[26px] border border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900 p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">ویرایش پنل — {editingPanel.name}</h3>
                <p className="text-[10.5px] text-slate-400 mt-0.5">بروزرسانی آدرس، اطلاعات ورود، تعرفه و کد کوتاه ساب</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPanel(null)}
                className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">نام پنل</label>
                <input required value={epName} onChange={(e) => setEpName(e.target.value)} placeholder="نام پنل" className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none" />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">نوع احراز هویت</label>
                <select value={epAuthType} onChange={(e) => setEpAuthType(e.target.value as 'password' | 'token')} className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-2.5 text-xs font-bold text-slate-800 dark:text-white focus:border-indigo-500 focus:outline-none">
                  <option value="password">نام کاربری و رمز عبور</option>
                  <option value="token">توکن API</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">آدرس پنل (Base URL)</label>
              <input required dir="ltr" value={epURL} onChange={(e) => setEpURL(e.target.value)} placeholder="Base URL" className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left font-mono text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none" />
            </div>

            {epAuthType === 'password' ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">نام کاربری جدید</label>
                  <input dir="ltr" name="panel_edit_user_nofill" autoComplete="off" value={epUser} onChange={(e) => setEpUser(e.target.value)} placeholder="خالی = بدون تغییر" className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none" />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">رمز عبور جدید</label>
                  <input dir="ltr" name="panel_edit_pass_nofill" autoComplete="new-password" type="password" value={epPass} onChange={(e) => setEpPass(e.target.value)} placeholder="خالی = بدون تغییر" className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none" />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">توکن API جدید</label>
                <input dir="ltr" name="panel_edit_token_nofill" autoComplete="new-password" type="password" value={epToken} onChange={(e) => setEpToken(e.target.value)} placeholder="در صورت خالی ماندن تغییر نمی‌کند" className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none" />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">قیمت هر گیگ (تومان)</label>
                <input dir="ltr" type="number" value={epPrice} onChange={(e) => setEpPrice(e.target.value)} placeholder="قیمت هر گیگ" className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left font-bold tabular-nums text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none" />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">کد کوتاه در ساب (مثلاً S1)</label>
                <input dir="ltr" value={epCode} onChange={(e) => setEpCode(e.target.value)} placeholder="S1" className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left font-mono font-bold text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none" />
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={epActive} onChange={(e) => setEpActive(e.target.checked)} className="accent-indigo-600" />
                پنل فعال باشد
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={epInsecureTLS} onChange={(e) => setEpInsecureTLS(e.target.checked)} className="accent-indigo-600" />
                گواهی SSL خودامضا
              </label>
            </div>

            {me.role === 'superadmin' && (
              <div className="rounded-2xl border border-amber-200/80 dark:border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-2.5">
                <label className="flex items-start gap-2 cursor-pointer text-[11.5px] font-bold text-slate-800 dark:text-amber-200">
                  <input
                    type="checkbox"
                    checked={epKeepOffline}
                    onChange={(e) => setEpKeepOffline(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-amber-600 rounded"
                  />
                  <span>
                    حفظ کانفیگ‌ها هنگام قطعی آدرس پنل (عدم پنهان‌سازی خودکار از ساب کاربران)
                    <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                      در صورت قطع شدن آدرس پنل، آخرین کانفیگ‌های ذخیره‌شده هر کاربر (یا آدرس ساب جایگزین / لینک‌های پشتیبان زیر) در ساب باقی می‌مانند.
                    </span>
                  </span>
                </label>

                {epKeepOffline && (
                  <div className="space-y-2 pt-2 border-t border-amber-200/60 dark:border-amber-500/20">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        آدرس ساب جایگزین (اختیاری — اگر ساب پنل روی دامنه/IP دوم در دسترس است)
                      </label>
                      <input
                        dir="ltr"
                        value={epOfflineSubURL}
                        onChange={(e) => setEpOfflineSubURL(e.target.value)}
                        placeholder="https://backup-sub.example.com"
                        className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-[11px] text-left font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        کانفیگ‌های پشتیبان دستی / الگو (اختیاری — هر خط یک لینک vless/vmess/trojan)
                      </label>
                      <textarea
                        dir="ltr"
                        rows={3}
                        value={epOfflineFallbackLinks}
                        onChange={(e) => setEpOfflineFallbackLinks(e.target.value)}
                        placeholder="vless://... (در پنل 3x-ui به‌صورت خودکار با UUID هر کاربر شخصی‌سازی می‌شود)"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 text-[10.5px] text-left font-mono focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={savingEditPanel}
              className="mp-btn-primary w-full h-10 rounded-xl text-xs font-extrabold text-white transition active:scale-[0.99] disabled:opacity-50"
            >
              {savingEditPanel ? 'در حال ذخیره...' : 'ذخیره تغییرات پنل'}
            </button>
          </form>
        </div>
      )}

      {showPanelGroupModal && (
        <div
          onClick={() => setShowPanelGroupModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold">گروه‌بندی پنل‌ها و انتخاب کانفیگ‌ها</h3>
              <button onClick={() => setShowPanelGroupModal(false)} className="rounded-lg border border-slate-700 px-3 py-1 text-xs">
                بستن
              </button>
            </div>
            <form onSubmit={handleCreatePanelGroup} className="space-y-3">
              <div className="flex gap-2">
                <input required placeholder="نام گروه (مثلاً پکیج اروپا)" value={pgName} onChange={(e) => setPgName(e.target.value)} className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
                <input type="color" value={pgColor} onChange={(e) => setPgColor(e.target.value)} className="h-9 w-11 rounded border border-slate-700 bg-slate-950 p-1" />
              </div>
              <PanelConfigPicker
                panels={panels}
                selectedPanelIds={pgPanelIds}
                configFilters={pgConfigFilters}
                onChange={(ids, filters) => {
                  setPgPanelIds(ids);
                  setPgConfigFilters(filters);
                }}
              />
              {me.role === 'superadmin' && (
                <label className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs font-medium text-amber-300">
                  <input type="checkbox" checked={pgIsRecommended} onChange={(e) => setPgIsRecommended(e.target.checked)} />
                  نمایش به عنوان «گروه پیشنهادی MixPanels» برای همه خرده‌فروش‌ها
                </label>
              )}
              <div className="flex gap-2">
                <button className="flex-1 rounded-lg bg-sky-600 py-2 text-xs font-semibold text-white hover:bg-sky-500">
                  {editingPgId ? 'ذخیره تغییرات گروه' : 'ساخت گروه پنل'}
                </button>
                {editingPgId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPgId(null);
                      setPgName('');
                      setPgPanelIds([]);
                      setPgConfigFilters({});
                      setPgIsRecommended(false);
                    }}
                    className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    انصراف
                  </button>
                )}
              </div>
            </form>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {panelGroups.map((pg) => (
                <div key={pg.id} className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: pg.color }} />
                    <span className="font-semibold truncate">{pg.name}</span>
                    {pg.is_recommended && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-300">پیشنهادی</span>
                    )}
                    <span className="text-slate-500 shrink-0">({pg.panel_ids.length} پنل)</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(me.role === 'superadmin' || !pg.is_recommended) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPgId(pg.id);
                          setPgName(pg.name);
                          setPgColor(pg.color || '#0ea5e9');
                          setPgPanelIds(pg.panel_ids || []);
                          setPgConfigFilters(pg.config_filters || {});
                          setPgIsRecommended(Boolean(pg.is_recommended));
                        }}
                        className="text-sky-400 hover:text-sky-300"
                        title="ویرایش گروه"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                    {(me.role === 'superadmin' || !pg.is_recommended) && (
                      <button
                        type="button"
                        onClick={() => api.deletePanelGroup(pg.id).then(() => loadAll())}
                        className="text-rose-400 hover:text-rose-300"
                        title="حذف گروه"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {renewUser && (
        <div
          onClick={() => setRenewUser(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4 backdrop-blur-xs"
        >
            <form onClick={(e) => e.stopPropagation()} onSubmit={handleRenewSubmit} className="w-full max-w-md space-y-3.5 rounded-t-[28px] sm:rounded-[26px] border border-slate-700 bg-slate-900 p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
              <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto sm:hidden" />
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                    <CalendarPlus className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-white">تمدید / افزایش حجم</h3>
                    <p dir="ltr" className="text-[11px] font-bold text-indigo-400 text-right">{renewUser.username}</p>
                  </div>
                </div>
                <button type="button" onClick={() => setRenewUser(null)} className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center text-xs">
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Quick Presets Only */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-400">انتخاب بسته آماده تمدید</label>
                <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-bold tabular-nums">
                  {(presetPackages.some((p) => p.forRenew)
                    ? presetPackages.filter((p) => p.forRenew)
                    : [
                        { id: 'r1', title: '۳۰ روز / ۳۰ گیگ', days: 30, gb: 30, forCreate: true, forRenew: true },
                        { id: 'r2', title: '۳۰ روز / ۵۰ گیگ', days: 30, gb: 50, forCreate: true, forRenew: true },
                        { id: 'r3', title: '۳۰ روز / ۱۰۰ گیگ', days: 30, gb: 100, forCreate: true, forRenew: true },
                      ]
                  ).map((pkg) => {
                    const selected = Number(renewDays) === pkg.days && Number(renewAddGB) === pkg.gb;
                    const label = pkg.days > 0 && pkg.gb > 0
                      ? `${toFaDigits(pkg.days)} روز • ${toFaDigits(pkg.gb)}G`
                      : pkg.gb > 0
                      ? `${toFaDigits(pkg.gb)} گیگ`
                      : `${toFaDigits(pkg.days)} روز`;
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        title={pkg.title}
                        onClick={() => {
                          setRenewDays(String(pkg.days));
                          setRenewAddGB(String(pkg.gb));
                        }}
                        className={`rounded-xl border py-2.5 px-1.5 transition truncate ${
                          selected
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-xs'
                            : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500/50'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Unified Options Box */}
              <div className="rounded-2xl border border-slate-700/80 bg-slate-950/70 divide-y divide-slate-800 overflow-hidden text-[11.5px]">
                <label className={`flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer ${renewReserve ? 'opacity-45 pointer-events-none' : 'text-slate-200'}`}>
                  <span className="font-semibold">صفر کردن حجم مصرف‌شده <span className="text-[10px] text-slate-400">(تاریخچه کل حفظ می‌شود)</span></span>
                  <input type="checkbox" disabled={renewReserve} checked={renewResetTraffic} onChange={(e) => setRenewResetTraffic(e.target.checked)} className="accent-indigo-500 h-4 w-4 rounded" />
                </label>
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer text-slate-200">
                  <div>
                    <span className="font-semibold block">محاسبه زمان از اولین اتصال</span>
                    <span className="text-[9.5px] text-slate-400">شروع شمارش روز پس از اولین مصرف کاربر</span>
                  </div>
                  <input type="checkbox" checked={renewOnHold} onChange={(e) => setRenewOnHold(e.target.checked)} className="accent-indigo-500 h-4 w-4 rounded" />
                </label>
                <label className="flex items-center justify-between gap-2 px-3.5 py-2.5 cursor-pointer bg-amber-500/10 text-amber-100">
                  <div>
                    <span className="font-bold text-amber-300 block">ذخیره به عنوان بسته رزرو</span>
                    <span className="text-[9.5px] text-amber-200/80">فعال‌سازی خودکار بلافاصله بعد از اتمام بسته فعلی</span>
                  </div>
                  <input type="checkbox" checked={renewReserve} onChange={(e) => setRenewReserve(e.target.checked)} className="accent-amber-500 h-4 w-4 rounded" />
                </label>
              </div>
              <button className="mp-btn-primary w-full rounded-2xl py-3 text-xs font-bold text-white">
                تایید و اعمال تمدید
              </button>
            </form>
          </div>
      )}

      {deletingUser && (
        <div
          onClick={() => setDeletingUser(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="mp-sheet-up w-full max-w-sm space-y-4 rounded-t-[28px] sm:rounded-[26px] border border-slate-700 bg-slate-900 p-5 shadow-2xl"
          >
            <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-white">حذف کاربر</h3>
                <p dir="ltr" className="text-xs font-bold text-rose-400 text-right">{deletingUser.username}</p>
              </div>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              آیا از حذف کامل این کاربر مطمئن هستید؟ اشتراک کاربر از سیستم و تمام پنل‌های تامین‌کننده متصل حذف خواهد شد.
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletingUser(null)}
                className="flex-1 h-10 rounded-2xl border border-slate-700 bg-slate-800 text-xs font-bold text-slate-200 hover:bg-slate-700 transition"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = deletingUser;
                  setDeletingUser(null);
                  api
                    .deleteUser(target.id)
                    .then(() => {
                      notify('ok', `کاربر ${target.username} حذف شد.`);
                      refreshUsersAndWallet();
                    })
                    .catch((err) => notify('err', err instanceof Error ? err.message : 'خطا در حذف کاربر'));
                }}
                className="flex-1 h-10 rounded-2xl bg-rose-600 hover:bg-rose-500 text-xs font-extrabold text-white shadow-lg shadow-rose-600/25 transition active:scale-95"
              >
                بله، حذف شود
              </button>
            </div>
          </div>
        </div>
      )}

      {editingUser && (
        <div
          onClick={() => setEditingUser(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 p-0 sm:p-4 backdrop-blur-xs"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEditUser}
            className="mp-sheet-up w-full max-w-lg rounded-t-[28px] sm:rounded-[28px] border border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900 p-5 space-y-3.5 shadow-2xl max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <span>ویرایش کاربر</span>
                  <span dir="ltr" className="rounded-lg bg-indigo-50 dark:bg-indigo-500/15 px-2 py-0.5 text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300 truncate">
                    {editingUser.username}
                  </span>
                </h3>
                <p className="text-[10.5px] text-slate-400 mt-0.5 tabular-nums">
                  مصرف فعلی: {formatBytes(editingUser.used_bytes)} از {editingUser.data_limit_bytes > 0 ? formatBytes(editingUser.data_limit_bytes) : 'نامحدود'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 overflow-y-auto flex-1 pr-0.5">
              {((editingUser.reserved_days || 0) > 0 || (editingUser.reserved_gb || 0) > 0) && (
                <div className="rounded-2xl border border-amber-300/80 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/10 p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-extrabold text-amber-900 dark:text-amber-200">
                      بسته رزرو فعال برای این کاربر
                    </div>
                    <div className="text-[10.5px] text-amber-700 dark:text-amber-300 mt-0.5 tabular-nums">
                      {editingUser.reserved_gb ? `${toFaDigits(editingUser.reserved_gb)} گیگابایت` : 'حجم بدون تغییر'}
                      {' • '}
                      {editingUser.reserved_days ? `${toFaDigits(editingUser.reserved_days)} روز` : 'زمان بدون تغییر'}
                      {editingUser.reserved_on_hold ? ' (شروع از اولین اتصال)' : ''}
                    </div>
                  </div>
                  <span className="rounded-xl bg-amber-200/70 dark:bg-amber-500/25 px-2.5 py-1 text-[10px] font-extrabold text-amber-900 dark:text-amber-200 shrink-0">
                    در صف فعال‌سازی
                  </span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">سقف حجم (گیگ)</label>
                  <input
                    dir="ltr"
                    type="number"
                    min="0"
                    value={editLimitGB}
                    onChange={(e) => setEditLimitGB(e.target.value)}
                    className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left font-bold tabular-nums text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">زمان (روز، ۰=نامحدود)</label>
                  <input
                    dir="ltr"
                    type="number"
                    min="0"
                    value={editDays}
                    onChange={(e) => {
                      setEditDays(e.target.value);
                      setEditDaysTouched(true);
                    }}
                    className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs text-left font-bold tabular-nums text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">وضعیت اشتراک</label>
                  <button
                    type="button"
                    onClick={() => setEditStatus((s) => (s === 'active' ? 'disabled' : 'active'))}
                    className={`w-full h-9 flex items-center justify-between rounded-xl border px-3 text-xs font-extrabold transition ${
                      editStatus === 'active'
                        ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    <span>{editStatus === 'active' ? 'فعال' : 'غیرفعال'}</span>
                    <span className={`h-2.5 w-2.5 rounded-full ${editStatus === 'active' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                  </button>
                </div>
              </div>
              {editingUser.status === 'active' && !editingUser.expire_at && (editingUser.on_hold_days || 0) > 0 && !editDaysTouched && (
                <div className="rounded-xl border border-sky-200 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-500/10 px-3 py-1.5 text-[11px] font-semibold text-sky-800 dark:text-sky-200">
                  این اشتراک در حالت «شروع از اولین اتصال ({toFaDigits(editingUser.on_hold_days || 0)} روز)» است؛ مدت {toFaDigits(editingUser.on_hold_days || 0)} روز در کلاینت نمایش داده می‌شود و شمارش معکوس پس از اولین مصرف آغاز خواهد شد.
                </div>
              )}

              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-300 mb-1">توضیحات / یادداشت</label>
                <input
                  placeholder="توضیحات"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  className="w-full h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 px-3 text-xs font-medium text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">دسترسی بر اساس گروه تامین‌کننده:</p>
                  <button
                    type="button"
                    onClick={() => setShowEditManualPanels((v) => !v)}
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    {showEditManualPanels ? 'بستن انتخاب تکی' : 'انتخاب دستی تکی'}
                  </button>
                </div>
                <div className="max-h-44 space-y-1.5 overflow-y-auto">
                  {panelGroups.map((pg) => {
                    const isSelected =
                      pg.panel_ids.length > 0 &&
                      pg.panel_ids.length === editPanelIds.length &&
                      pg.panel_ids.every((id) => editPanelIds.includes(id));
                    return (
                      <button
                        type="button"
                        key={pg.id}
                        onClick={() => setEditPanelIds(pg.panel_ids)}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs transition ${
                          isSelected
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-900 dark:text-white font-bold'
                            : 'border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-indigo-300'
                        }`}
                      >
                        <span className="flex items-center gap-2 font-semibold">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: pg.color }} />
                          {pg.name}
                          {pg.is_recommended && (
                            <span className="flex items-center gap-0.5 rounded-md bg-amber-100 dark:bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                              <Sparkles className="h-2.5 w-2.5" /> پیشنهادی
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">{toFaDigits(pg.panel_ids.length)} پنل</span>
                      </button>
                    );
                  })}
                </div>

                {showEditManualPanels && (
                  <div className="max-h-44 space-y-1.5 overflow-y-auto pt-1">
                    {panels.map((p) => {
                      const checked = editPanelIds.includes(p.id);
                      const alreadyLinked = editingUser.panel_accounts?.some((pa) => pa.panel_id === p.id && pa.is_active);
                      return (
                        <div key={p.id} className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 px-3 py-2 text-xs">
                          <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setEditPanelIds((prev) => (prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]))
                              }
                              className="accent-indigo-600"
                            />
                            <span>{p.name}</span>
                          </label>
                          <div className="flex items-center gap-2">
                            <span className="rounded-lg border border-emerald-200 dark:border-emerald-500/25 bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                              هر گیگ {faSlashMoney(p.price_per_gb || 0)} تومان
                            </span>
                            {!alreadyLinked && checked && (p.panel_type === '3x-ui' || p.panel_type === 'pasarguard' || p.panel_type === 'nodex') && (
                              <input
                                dir="ltr"
                                type="number"
                                placeholder={p.panel_type === 'pasarguard' ? 'Group ID' : p.panel_type === 'nodex' ? 'Service ID' : 'Inb ID'}
                                className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-xs text-left"
                                onChange={(e) =>
                                  setEditInboundOverrides((prev) => ({ ...prev, [p.id]: Number(e.target.value) || 0 }))
                                }
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <button className="mp-btn-primary w-full h-10 rounded-xl text-xs font-extrabold text-white shrink-0 transition active:scale-[0.99]">
              ذخیره و سینک پنل‌ها
            </button>
          </form>
        </div>
      )}

      {showGroupModal && (
        <div
          onClick={() => setShowGroupModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold">مدیریت گروه‌های کاربری</h3>
              <button onClick={() => setShowGroupModal(false)} className="rounded-lg border border-slate-700 px-3 py-1 text-xs">
                بستن
              </button>
            </div>
            <form onSubmit={handleCreateGroup} className="flex gap-2">
              <input
                required
                placeholder="نام گروه (مثلاً VIP، ربات Yuz)"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                type="color"
                value={newGroupColor}
                onChange={(e) => setNewGroupColor(e.target.value)}
                className="h-9 w-11 rounded border border-slate-700 bg-slate-950 p-1"
              />
              <button className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500">
                افزودن
              </button>
            </form>
            <div className="space-y-2">
              {groups.map((g) => (
                <div key={g.id} className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: g.color }} />
                    <span className="font-semibold">{g.name}</span>
                    <span className="text-slate-500">({g.user_count || 0} کاربر)</span>
                  </div>
                  <button
                    onClick={() => api.deleteGroup(g.id).then(() => loadAll())}
                    className="text-rose-400 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subPreview && (() => {
        const q = subPreviewSearch.trim().toLowerCase();
        const filteredLinks = subPreview.links.filter((lnk) => !q || lnk.toLowerCase().includes(q));
        return (
          <div
            onClick={() => setSubPreview(null)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4 backdrop-blur-xs"
          >
            <div onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl rounded-t-[28px] sm:rounded-[26px] border border-slate-700 bg-slate-900 p-5 shadow-2xl max-h-[88vh] flex flex-col space-y-3">
              <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto shrink-0 sm:hidden" />
              <div className="flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-extrabold text-white">کانفیگ‌های کاربر</h3>
                    <span className="rounded-lg bg-indigo-500/20 px-2 py-0.5 text-[10px] font-bold text-indigo-300 tabular-nums">
                      {toFaDigits(filteredLinks.length)} مورد
                    </span>
                  </div>
                  <p dir="ltr" className="text-[11px] font-bold text-indigo-400 text-right truncate">{subPreview.username}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {subPreview.links.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(subPreview.links.join('\n'));
                        notify('ok', `${toFaDigits(subPreview.links.length)} کانفیگ در کلیپ‌بورد کپی شد.`);
                      }}
                      className="rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 px-2.5 py-1.5 text-[10.5px] font-bold text-indigo-300 transition"
                    >
                      کپی همه
                    </button>
                  )}
                  <button
                    onClick={() => setSubPreview(null)}
                    className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center text-xs"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="relative shrink-0">
                <Search className="pointer-events-none absolute right-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={subPreviewSearch}
                  onChange={(e) => setSubPreviewSearch(e.target.value)}
                  placeholder="جستجوی نام کانفیگ یا پروتکل..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 pr-8 pl-3 py-2 text-[11px] text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div dir="ltr" className="space-y-1.5 overflow-y-auto flex-1 pr-0.5">
                {filteredLinks.length === 0 ? (
                  <p dir="rtl" className="rounded-xl bg-slate-950 p-4 text-center text-xs text-amber-300">
                    {subPreview.links.length === 0
                      ? 'کانفیگی برنگشت. (بررسی کنید سرویس ساب پنل تامین‌کننده در دسترس باشد.)'
                      : 'کانفیگی با این عبارت یافت نشد.'}
                  </p>
                ) : (
                  filteredLinks.map((lnk, idx) => {
                    const proto = (lnk.split('://')[0] || 'CFG').toUpperCase();
                    const hashLabel = lnk.includes('#') ? decodeURIComponent(lnk.split('#').slice(1).join('#')) : lnk;
                    return (
                      <div key={idx} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-extrabold text-slate-300 shrink-0">{proto}</span>
                          <span className="truncate font-semibold text-emerald-300">{hashLabel}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            title="نمایش QR"
                            onClick={() => setConfigQrPopup({ label: `کانفیگ #${toFaDigits(idx + 1)}`, link: lnk })}
                            className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-indigo-600/30 hover:text-indigo-300"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(lnk);
                              notify('ok', 'کانفیگ کپی شد.');
                            }}
                            className="rounded-lg bg-indigo-500/20 px-2.5 py-1 text-[10.5px] font-bold text-indigo-300 hover:bg-indigo-500/30"
                          >
                            کپی
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Dedicated Sub Link & Large QR Modal */}
      {subQrModal && (
        <div
          onClick={() => setSubQrModal(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-xs"
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] border border-slate-700 bg-slate-900 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                لینک اشتراک (ساب) — <span dir="ltr" className="text-indigo-400">{subQrModal.username}</span>
              </h3>
              <button onClick={() => setSubQrModal(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800 bg-slate-950/70 p-5 space-y-2.5">
              <div className="rounded-2xl bg-white p-3 shadow-md">
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=6&data=${encodeURIComponent(subQrModal.url)}`}
                  alt="QR Code"
                  className="h-48 w-48"
                />
              </div>
              <p className="text-[11px] text-slate-400">برای اسکن در V2rayNG، Streisand یا Hiddify</p>
            </div>
            <div className="flex items-center gap-2">
              <input
                readOnly
                dir="ltr"
                value={subQrModal.url}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-slate-200"
              />
              <button
                onClick={() => {
                  navigator.clipboard.writeText(subQrModal.url);
                  notify('ok', 'لینک ساب کپی شد.');
                }}
                className="mp-btn-primary shrink-0 rounded-xl px-4 py-2.5 text-xs font-bold text-white"
              >
                کپی لینک
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Large Config QR Popup */}
      {configQrPopup && (
        <div
          onClick={() => setConfigQrPopup(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-xs rounded-[28px] border border-slate-700 bg-slate-900 p-5 space-y-4 text-center shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-white">{configQrPopup.label}</h3>
              <button onClick={() => setConfigQrPopup(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 p-4">
              <div className="rounded-2xl bg-white p-3">
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=6&data=${encodeURIComponent(configQrPopup.link)}`}
                  alt="Config QR"
                  className="h-52 w-52"
                />
              </div>
            </div>
            <button
              onClick={() => setConfigQrPopup(null)}
              className="mp-btn-primary w-full rounded-xl py-2.5 text-xs font-bold text-white"
            >
              بستن
            </button>
          </div>
        </div>
      )}

      {/* SuperAdmin Hide Panel Configs Modal (On/Off Toggle per Config) */}
      {hideCfgPanel && (
        <div
          onClick={() => setHideCfgPanel(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-xs"
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-t-[28px] sm:rounded-[28px] border border-slate-700 bg-slate-900 p-5 space-y-4 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-bold text-white">مخفی‌سازی کانفیگ‌های پنل — {hideCfgPanel.name}</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  کانفیگ‌های مخفی در بخش تامین‌کننده‌ها نمایش داده نمی‌شوند و روی میانگین پینگ تاثیر نمی‌گذارند.
                </p>
              </div>
              <button onClick={() => setHideCfgPanel(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 overflow-y-auto flex-1">
              {(hideCfgPanel.cached_configs || []).length === 0 ? (
                <p className="rounded-xl bg-slate-950 p-4 text-center text-xs text-slate-400">
                  هنوز کانفیگی برای این پنل دریافت نشده است.
                </p>
              ) : (
                (hideCfgPanel.cached_configs || []).map((cfg, idx) => {
                  const rm = (cfg.remark || '').trim();
                  const dynKey = (v: string) => {
                    const s = v.trim();
                    if (s.startsWith('👤') && s.includes('·')) return 'info:user_header';
                    if (s.includes('🗓') || (s.startsWith('☘') && s.includes('·'))) return 'info:traffic_days';
                    return '';
                  };
                  const dk = dynKey(rm);
                  const isHidden = hideCfgDraft.some((x) => {
                    const t = x.trim();
                    return t === rm || (dk !== '' && dynKey(t) === dk);
                  });
                  return (
                    <div
                      key={`${rm}-${idx}`}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                        isHidden ? 'border-slate-800/60 bg-slate-950/50 opacity-65' : 'border-slate-800 bg-slate-950'
                      }`}
                    >
                      <div dir="ltr" className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-slate-100">{cfg.remark}</div>
                        <div className="text-[10px] text-slate-400">
                          {cfg.protocol} • {cfg.latency_ms > 0 ? `${cfg.latency_ms}ms` : 'Timeout'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setHideCfgDraft((prev) =>
                            isHidden
                              ? prev.filter((x) => {
                                  const t = x.trim();
                                  return t !== rm && !(dk !== '' && dynKey(t) === dk);
                                })
                              : [...prev, rm],
                          )
                        }
                        className="inline-flex shrink-0 items-center gap-2"
                      >
                        <span className={`text-[10.5px] font-bold ${isHidden ? 'text-slate-500' : 'text-emerald-400'}`}>
                          {isHidden ? 'مخفی' : 'نمایش'}
                        </span>
                        <span
                          dir="ltr"
                          className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition ${
                            isHidden ? 'bg-slate-700 justify-start' : 'bg-emerald-500 justify-end'
                          }`}
                        >
                          <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
                        </span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
            <div className="flex items-center gap-2 pt-1 shrink-0">
              <button
                onClick={async () => {
                  try {
                    const res = await api.updatePanelHiddenConfigs(hideCfgPanel.id, hideCfgDraft);
                    notify('ok', `ذخیره شد. میانگین پینگ جدید: ${res.latency_ms > 0 ? `${toFaDigits(res.latency_ms)} ms` : 'بدون پاسخ'}`);
                    setHideCfgPanel(null);
                    loadAll();
                  } catch (err: unknown) {
                    notify('err', err instanceof Error ? err.message : 'خطا در ذخیره');
                  }
                }}
                className="mp-btn-primary flex-1 rounded-2xl py-2.5 text-xs font-bold text-white"
              >
                ذخیره تغییرات و محاسبه مجدد پینگ
              </button>
              <button
                onClick={() => setHideCfgPanel(null)}
                className="rounded-2xl border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-300"
              >
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile & Telegram Mini-App Bottom Navigation (Reseller) */}
      {me.role === 'reseller' && (
        <nav className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 gap-1 border-t border-slate-800 bg-slate-900/95 px-1.5 py-2 backdrop-blur md:hidden">
          <button
            onClick={() => setTab('reseller_home')}
            className={`relative flex flex-col items-center gap-1 py-1 ${
              tab === 'reseller_home' ? 'text-indigo-400' : 'text-slate-400'
            }`}
          >
            {tab === 'reseller_home' && <span className="absolute -top-2 h-1 w-6 rounded-full bg-indigo-500" />}
            <Home className="h-5 w-5" />
            <span className="text-[10.5px] font-bold">خانه</span>
          </button>
          <button
            onClick={() => setTab('users')}
            className={`relative flex flex-col items-center gap-1 py-1 ${
              tab === 'users' ? 'text-indigo-400' : 'text-slate-400'
            }`}
          >
            {tab === 'users' && <span className="absolute -top-2 h-1 w-6 rounded-full bg-indigo-500" />}
            <Users className="h-5 w-5" />
            <span className="text-[10.5px] font-semibold">کاربران</span>
          </button>
          <button
            onClick={() => setTab('marketplace')}
            className={`relative flex flex-col items-center gap-1 py-1 ${
              tab === 'marketplace' ? 'text-indigo-400' : 'text-slate-400'
            }`}
          >
            {tab === 'marketplace' && <span className="absolute -top-2 h-1 w-6 rounded-full bg-indigo-500" />}
            <Server className="h-5 w-5" />
            <span className="text-[10.5px] font-semibold">سرورها</span>
          </button>
          <button
            onClick={() => setTab('hosts')}
            className={`relative flex flex-col items-center gap-1 py-1 ${
              tab === 'hosts' ? 'text-indigo-400' : 'text-slate-400'
            }`}
          >
            {tab === 'hosts' && <span className="absolute -top-2 h-1 w-6 rounded-full bg-indigo-500" />}
            <Sliders className="h-5 w-5" />
            <span className="text-[10.5px] font-semibold">ساب</span>
          </button>
          <button
            onClick={() => setTab('account')}
            className={`relative flex flex-col items-center gap-1 py-1 ${
              tab === 'account' ? 'text-indigo-400' : 'text-slate-400'
            }`}
          >
            {tab === 'account' && <span className="absolute -top-2 h-1 w-6 rounded-full bg-indigo-500" />}
            <Settings className="h-5 w-5" />
            <span className="text-[10.5px] font-semibold">تنظیمات</span>
          </button>
        </nav>
      )}

      {/* Mobile & Telegram Mini-App Bottom Navigation (SuperAdmin) */}
      {me.role === 'superadmin' && (
        <>
          {mobileAdminDrawerOpen && (
            <div className="fixed inset-0 z-50 md:hidden flex">
              <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setMobileAdminDrawerOpen(false)} />
              <div className="relative z-10 w-72 max-w-[85vw] h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 p-4 overflow-y-auto space-y-3 shadow-2xl">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">منوی مدیریت سوپرادمین</span>
                  <button
                    type="button"
                    onClick={() => setMobileAdminDrawerOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {[
                  {
                    title: 'اصلی',
                    items: [{ id: 'admin_overview' as AppTab, label: 'داشبورد کل', icon: LayoutDashboard }],
                  },
                  {
                    title: 'اعضا و اشتراک‌ها',
                    items: [
                      { id: 'admin_members' as AppTab, label: 'کاربران سایت و همکاران', icon: UserCheck },
                      { id: 'admin_reseller_groups' as AppTab, label: 'گروه‌های همکاری', icon: Layers },
                      { id: 'users' as AppTab, label: 'همه اشتراک‌ها', icon: Users },
                    ],
                  },
                  {
                    title: 'زیرساخت و ساب',
                    items: [
                      { id: 'panels' as AppTab, label: 'مدیریت پنل‌ها', icon: Server },
                      { id: 'marketplace' as AppTab, label: 'گروه‌های سرور', icon: Store },
                      { id: 'hosts' as AppTab, label: 'تنظیمات ساب', icon: Sliders },
                      { id: 'admin_domains' as AppTab, label: 'دامنه‌ها و SSL', icon: Globe },
                    ],
                  },
                  {
                    title: 'مالی و پشتیبانی',
                    items: [
                      { id: 'wallet' as AppTab, label: 'فیش‌ها، تسویه و تعرفه', icon: Wallet },
                      { id: 'support' as AppTab, label: 'تیکت‌های پشتیبانی', icon: Headphones },
                    ],
                  },
                  {
                    title: 'سیستم و نگهداری',
                    items: [
                      { id: 'admin_content' as AppTab, label: 'اعلان‌ها و محتوا', icon: Megaphone },
                      { id: 'admin_system' as AppTab, label: 'ربات تلگرام و بکاپ', icon: Settings },
                      { id: 'apikeys' as AppTab, label: 'کلیدهای API', icon: KeyRound },
                      { id: 'admin_logs' as AppTab, label: 'لاگ‌ها و صف همگام‌سازی', icon: AlertTriangle },
                    ],
                  },
                ].map((grp) => (
                  <div key={grp.title} className="space-y-1">
                    <div className="px-2 text-[10px] font-extrabold text-slate-400">{grp.title}</div>
                    <div className="space-y-0.5">
                      {grp.items.map((it) => {
                        const Icon = it.icon;
                        const active = tab === it.id;
                        return (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => {
                              setTab(it.id);
                              setMobileAdminDrawerOpen(false);
                            }}
                            className={`w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs text-right transition ${
                              active
                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-300 font-extrabold'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span>{it.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <nav className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 gap-1 border-t border-slate-800 bg-slate-900/95 px-1.5 py-2 backdrop-blur md:hidden">
            <button
              onClick={() => setTab('admin_overview')}
              className={`relative flex flex-col items-center gap-1 py-1 ${
                tab === 'admin_overview' || tab === 'admin' ? 'text-indigo-400' : 'text-slate-400'
              }`}
            >
              {(tab === 'admin_overview' || tab === 'admin') && <span className="absolute -top-2 h-1 w-6 rounded-full bg-indigo-500" />}
              <LayoutDashboard className="h-5 w-5" />
              <span className="text-[10.5px] font-bold">داشبورد</span>
            </button>
            <button
              onClick={() => setTab('panels')}
              className={`relative flex flex-col items-center gap-1 py-1 ${
                tab === 'panels' ? 'text-indigo-400' : 'text-slate-400'
              }`}
            >
              {tab === 'panels' && <span className="absolute -top-2 h-1 w-6 rounded-full bg-indigo-500" />}
              <Server className="h-5 w-5" />
              <span className="text-[10.5px] font-semibold">پنل‌ها</span>
            </button>
            <button
              onClick={() => setTab('admin_members')}
              className={`relative flex flex-col items-center gap-1 py-1 ${
                tab === 'admin_members' ? 'text-indigo-400' : 'text-slate-400'
              }`}
            >
              {tab === 'admin_members' && <span className="absolute -top-2 h-1 w-6 rounded-full bg-indigo-500" />}
              <UserCheck className="h-5 w-5" />
              <span className="text-[10.5px] font-semibold">اعضا</span>
            </button>
            <button
              onClick={() => setTab('wallet')}
              className={`relative flex flex-col items-center gap-1 py-1 ${
                tab === 'wallet' ? 'text-indigo-400' : 'text-slate-400'
              }`}
            >
              {tab === 'wallet' && <span className="absolute -top-2 h-1 w-6 rounded-full bg-indigo-500" />}
              <Wallet className="h-5 w-5" />
              <span className="text-[10.5px] font-semibold">مالی</span>
            </button>
            <button
              onClick={() => setMobileAdminDrawerOpen(true)}
              className={`relative flex flex-col items-center gap-1 py-1 ${
                mobileAdminDrawerOpen ? 'text-indigo-400' : 'text-slate-400'
              }`}
            >
              <Menu className="h-5 w-5" />
              <span className="text-[10.5px] font-semibold">منو</span>
            </button>
          </nav>
        </>
      )}
      </div>
      <PwaInstallPrompt />
    </div>
  );
}
