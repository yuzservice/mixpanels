export interface Panel {
  id: string;
  supplier_id: string;
  supplier_name?: string;
  name: string;
  panel_type: '3x-ui' | 'marzban' | 'pasarguard' | 'nodex';
  base_url: string;
  auth_type: 'password' | 'token';
  price_per_gb: number;
  quality_score: number;
  quality_status: 'healthy' | 'degraded' | 'down';
  latency_ms: number;
  uptime_pct: number;
  cached_inbounds?: InboundInfo[];
  cached_configs?: CachedConfig[];
  panel_options?: {
    hidden_configs?: string[];
    supplier_code?: string;
    keep_configs_when_offline?: boolean;
    offline_sub_base_url?: string;
    offline_fallback_links?: string[];
    [k: string]: unknown;
  };
  is_active: boolean;
  last_health_check?: string;
  last_error?: string;
}

export interface CachedConfig {
  remark: string;
  protocol: string;
  address: string;
  port: number;
  latency_ms: number;
}

export interface InboundInfo {
  id: number;
  tag: string;
  protocol: string;
  port: number;
  remark: string;
}

export interface UserPanelAccount {
  id: string;
  panel_id: string;
  panel_name: string;
  panel_type: string;
  remote_user_id: string;
  inbound_id: number;
  remote_sub_url: string;
  last_synced_used_bytes: number;
  archived_used_bytes: number;
  is_active: boolean;
  sync_status: 'synced' | 'pending' | 'error';
  sync_error: string;
  last_synced_at?: string;
}

export interface PanelGroup {
  id: string;
  owner_id?: string;
  is_recommended: boolean;
  name: string;
  color: string;
  panel_ids: string[];
  config_filters?: Record<string, string[]>;
}

export interface UserGroup {
  id: string;
  reseller_id: string;
  name: string;
  color: string;
  description: string;
  user_count?: number;
}

export interface SubUser {
  id: string;
  reseller_id: string;
  group_id?: string;
  panel_group_id?: string | null;
  group_name?: string;
  group_color?: string;
  username: string;
  sub_token: string;
  sub_url: string;
  data_limit_bytes: number;
  used_bytes: number;
  lifetime_used_bytes: number;
  expire_at?: string;
  on_hold_days?: number;
  reserved_days?: number;
  reserved_gb?: number;
  reserved_on_hold?: boolean;
  status: string;
  ip_limit: number;
  note: string;
  panel_accounts?: UserPanelAccount[];
  created_at: string;
}

export interface WalletAccount {
  id: string;
  name: string;
  email: string;
  mobile?: string;
  telegram_username?: string;
  active_market_users?: number;
  avatar_url?: string;
  role: 'superadmin' | 'supplier' | 'reseller';
  wallet_balance: number;
  negative_grace_limit: number;
  commission_rate: number;
  total_consumed_bytes: number;
  quality_score: number;
  reseller_group_id?: string;
  reseller_group_name?: string;
  is_active: boolean;
}

export interface CommissionTier {
  id: string;
  role: 'supplier' | 'reseller';
  min_consumed_gb: number;
  commission_rate: number;
  label: string;
}

export interface Campaign {
  id: string;
  name: string;
  discount_rate: number;
  starts_at: string;
  ends_at: string;
  is_active: boolean;
}

export interface APIKeyInfo {
  id: string;
  name: string;
  key_prefix: string;
  is_active: boolean;
  last_used_at?: string;
  created_at: string;
}

export interface SupplierStats {
  total_active_users: number;
  current_tier_rate: number;
  consumed_gb: number;
  next_tier_gb?: number;
  next_tier_rate?: number;
  panel_stats: {
    panel_id: string;
    panel_name: string;
    panel_type: string;
    active_users: number;
    total_gb: number;
  }[];
  daily_stats: {
    date: string;
    gb: number;
    revenue: number;
  }[];
}

export interface TopupRequest {
  id: string;
  reseller_id: string;
  reseller_name?: string;
  amount: number;
  method: 'usdt_trc20' | 'card_to_card' | 'gateway';
  reference_code: string;
  receipt_url?: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string;
  created_at: string;
  processed_at?: string;
}

export interface SubDomain {
  id: string;
  domain: string;
  max_users: number;
  assigned_users: number;
  is_active: boolean;
  priority: number;
  created_at: string;
}

export interface ResellerHostItem {
  panel_id: string;
  panel_name: string;
  supplier_name: string;
  original_remark: string;
  custom_remark: string;
  protocol: string;
  address: string;
  port: number;
  latency_ms: number;
  is_enabled: boolean;
  sort_order: number;
}

export interface SupportTicket {
  id: string;
  account_id: string;
  account_name?: string;
  subject: string;
  message: string;
  status: string;
  admin_reply: string;
  created_at: string;
}

export interface UsernameRule {
  prefix: string;
  suffix_mode: 'none' | 'random4' | 'random_digits' | 'custom';
  suffix_value: string;
}

export interface TelegramSettings {
  has_token: boolean;
  token_mask: string;
  api_base: string;
  support_url: string;
  miniapp_url?: string;
}

export interface ResellerStats {
  total_users: number;
  active_users: number;
  total_used_bytes: number;
  total_lifetime_bytes: number;
  current_tier_rate: number;
  consumed_gb: number;
  next_tier_gb?: number;
  next_tier_rate?: number;
}

export interface PayoutRequest {
  id: string;
  supplier_id: string;
  supplier_name?: string;
  amount: number;
  method: 'usdt_trc20' | 'sheba' | 'card';
  destination: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string;
  tx_hash: string;
  created_at: string;
  processed_at?: string;
}

export interface WalletLedgerEntry {
  id: string;
  amount: number;
  balance_after: number;
  entry_type: string;
  description: string;
  created_at: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  media_url: string;
  media_type: '' | 'image' | 'video';
  is_active: boolean;
  is_pinned: boolean;
  created_at: string;
}

export interface SectionTutorialItem {
  title: string;
  body: string;
  media_url?: string;
  media_type?: '' | 'image' | 'video';
}

export interface UISettings {
  marketplace_intro: string;
  quickstart_video_url: string;
  reseller_brand_name: string;
  section_tutorials?: Record<string, SectionTutorialItem>;
}

export interface ResellerGroup {
  id: string;
  name: string;
  description: string;
  profit_rate: number;
  panel_profit_rates?: Record<string, number>;
  allowed_panel_ids?: string[];
  allowed_panel_group_ids?: string[];
  default_panel_group_id?: string | null;
  welcome_credit: number;
  is_default: boolean;
  members_count: number;
  created_at: string;
  updated_at: string;
}

export function getStoredToken(): string {
  return localStorage.getItem('mixpanels_token') || localStorage.getItem('submix_token') || '';
}

export function setStoredToken(t: string) {
  if (t) {
    localStorage.setItem('mixpanels_token', t);
    localStorage.removeItem('submix_token');
  } else {
    localStorage.removeItem('mixpanels_token');
    localStorage.removeItem('submix_token');
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.includes('/auth/login')) {
    setStoredToken('');
  }
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health: () => req<{ status: string }>('/api/health'),
  login: (identifier: string, password: string, init_data?: string, account_id?: string) =>
    req<{ token?: string; account?: WalletAccount; choose_account?: boolean; accounts?: WalletAccount[] }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password, init_data, account_id }),
    }),
  register: (mobile: string, telegramUsername: string, password: string, role: 'supplier' | 'reseller', init_data?: string) =>
    req<{ token?: string; pending?: boolean; message?: string; account: WalletAccount }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ mobile, telegram_username: telegramUsername, password, role, init_data }),
    }),
  telegramAuth: (init_data: string, account_id?: string) =>
    req<{ token?: string; account?: WalletAccount; choose_account?: boolean; accounts?: WalletAccount[] }>('/api/auth/telegram', {
      method: 'POST',
      body: JSON.stringify({ init_data, account_id }),
    }),
  me: () => req<WalletAccount>('/api/auth/me'),
  listMyAccounts: () => req<WalletAccount[]>('/api/auth/accounts'),
  switchAccount: (account_id: string) =>
    req<{ token: string; account: WalletAccount }>('/api/auth/switch', {
      method: 'POST',
      body: JSON.stringify({ account_id }),
    }),
  updateMe: (payload: { name?: string; mobile?: string; avatar_url?: string; current_password?: string; password?: string }) =>
    req<WalletAccount>('/api/auth/me', { method: 'PUT', body: JSON.stringify(payload) }),
  uploadMyAvatar: async (file: File): Promise<{ avatar_url: string }> => {
    const token = getStoredToken();
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/auth/me/avatar', {
      method: 'POST',
      headers: token ? { Authorization: 'Bearer ' + token } : {},
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'خطا در آپلود عکس پروفایل');
    return data;
  },
  uploadTopupReceipt: async (file: File): Promise<{ url: string }> => {
    const token = getStoredToken();
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/wallet/receipt', {
      method: 'POST',
      headers: token ? { Authorization: 'Bearer ' + token } : {},
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'خطا در آپلود تصویر رسید');
    return data;
  },
  getRotatingPaymentCard: () =>
    req<{ card: { id: string; card_number: string; owner_name: string; bank_name: string; is_active: boolean } | null }>('/api/reseller/payment-card'),
  adminGetPaymentCards: () =>
    req<Array<{ id: string; card_number: string; owner_name: string; bank_name: string; is_active: boolean }>>('/api/admin/payment-cards').then((d) => d || []),
  adminSavePaymentCards: (cards: Array<{ id: string; card_number: string; owner_name: string; bank_name: string; is_active: boolean }>) =>
    req<Array<{ id: string; card_number: string; owner_name: string; bank_name: string; is_active: boolean }>>('/api/admin/payment-cards', {
      method: 'PUT',
      body: JSON.stringify(cards),
    }),
  listPanels: () => req<Panel[]>('/api/panels').then((d) => d || []),
  createPanel: (payload: unknown) => req<{ id: string }>('/api/panels', { method: 'POST', body: JSON.stringify(payload) }),
  updatePanel: (id: string, payload: unknown) => req<{ updated: string }>('/api/panels/' + id, { method: 'PUT', body: JSON.stringify(payload) }),
  deletePanel: (id: string) => req('/api/panels/' + id, { method: 'DELETE' }),
  testPanel: (id: string) => req<{ ok: boolean; status?: string; error?: string }>('/api/panels/' + id + '/test', { method: 'POST' }),
  listInbounds: (id: string) => req<InboundInfo[]>('/api/panels/' + id + '/inbounds').then((d) => d || []),

  listPanelGroups: () => req<PanelGroup[]>('/api/panel-groups').then((d) => d || []),
  createPanelGroup: (payload: unknown) => req<{ id: string }>('/api/panel-groups', { method: 'POST', body: JSON.stringify(payload) }),
  updatePanelGroup: (id: string, payload: unknown) => req<{ updated: string }>('/api/panel-groups/' + id, { method: 'PUT', body: JSON.stringify(payload) }),
  syncPanelGroup: (id: string) => req<{ synced: boolean }>('/api/panel-groups/' + id + '/sync', { method: 'POST' }),
  deletePanelGroup: (id: string) => req('/api/panel-groups/' + id, { method: 'DELETE' }),

  listUsers: () => req<SubUser[]>('/api/users').then((d) => d || []),
  createUser: (payload: unknown) => req<SubUser>('/api/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (id: string, payload: unknown) => req<SubUser>('/api/users/' + id, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteUser: (id: string) => req('/api/users/' + id, { method: 'DELETE' }),
  syncUser: (id: string) => req<SubUser>('/api/users/' + id + '/sync', { method: 'POST' }),
  resetUser: (id: string) => req<SubUser>('/api/users/' + id + '/reset', { method: 'POST' }),
  renewUser: (id: string, payload: unknown) => req<SubUser>('/api/users/' + id + '/renew', { method: 'POST', body: JSON.stringify(payload) }),
  bulkUsers: (payload: unknown) => req<{ processed: number }>('/api/users/bulk', { method: 'POST', body: JSON.stringify(payload) }),

  listGroups: () => req<UserGroup[]>('/api/groups').then((d) => d || []),
  createGroup: (payload: unknown) => req<UserGroup>('/api/groups', { method: 'POST', body: JSON.stringify(payload) }),
  deleteGroup: (id: string) => req('/api/groups/' + id, { method: 'DELETE' }),

  getWallet: (accountId: string) =>
    req<{ account: WalletAccount; ledger: WalletLedgerEntry[] }>('/api/wallet/' + accountId),
  topupWallet: (accountId: string, amount: number, description: string) =>
    req<{ wallet_balance: number }>('/api/wallet/' + accountId + '/topup', {
      method: 'POST',
      body: JSON.stringify({ amount, description }),
    }),

  listTiers: () => req<CommissionTier[]>('/api/marketplace/tiers').then((d) => d || []),
  listCampaigns: () => req<Campaign[]>('/api/marketplace/campaigns').then((d) => d || []),

  listAPIKeys: () => req<APIKeyInfo[]>('/api/apikeys').then((d) => d || []),
  createAPIKey: (name: string) => req<{ api_key: string; info: APIKeyInfo }>('/api/apikeys', { method: 'POST', body: JSON.stringify({ name }) }),
  deleteAPIKey: (id: string) => req('/api/apikeys/' + id, { method: 'DELETE' }),

  adminListAccounts: () => req<WalletAccount[]>('/api/admin/accounts').then((d) => d || []),
  adminCreateAccount: (payload: {
    name: string;
    mobile: string;
    telegram_username?: string;
    password: string;
    role: 'reseller' | 'supplier' | 'superadmin';
    negative_grace_limit?: number;
    reseller_group_id?: string;
  }) => req<{ id: string }>('/api/admin/accounts', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateAccount: (
    id: string,
    payload: {
      name?: string;
      password?: string;
      telegram_username?: string;
      mobile?: string;
      email?: string;
      negative_grace_limit: number;
      is_active: boolean;
      suspend_users?: boolean;
      resume_users?: boolean;
    },
  ) => req('/api/admin/accounts/' + id, { method: 'PUT', body: JSON.stringify(payload) }),
  adminImpersonateAccount: (id: string) =>
    req<{ token: string; account: WalletAccount }>('/api/admin/accounts/' + id + '/impersonate', { method: 'POST' }),
  adminGrantRole: (id: string, role: 'reseller' | 'supplier') =>
    req<{ id: string; role: string }>('/api/admin/accounts/' + id + '/grant-role', {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),
  adminListSyncErrors: () =>
    req<{
      sync_errors: Array<{ id: string; sub_user_id: string; username: string; panel_name: string; panel_type: string; sync_error: string; updated_at: string }>;
      bulk_jobs: Array<{ id: string; action: string; status: string; total_count: number; done_count: number; error_count: number; created_at: string }>;
      sync_queue?: Array<{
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
      }>;
    }>('/api/admin/sync-errors'),
  adminRetryUserSync: (userId: string) => req('/api/admin/sync-errors/' + userId + '/retry', { method: 'POST' }),
  adminRetrySyncQueueItem: (queueId: string) => req('/api/admin/sync-queue/' + queueId + '/retry', { method: 'POST' }),
  adminCreateTier: (payload: unknown) => req('/api/admin/tiers', { method: 'POST', body: JSON.stringify(payload) }),
  adminDeleteTier: (id: string) => req('/api/admin/tiers/' + id, { method: 'DELETE' }),
  adminCreateCampaign: (payload: unknown) => req('/api/admin/campaigns', { method: 'POST', body: JSON.stringify(payload) }),
  adminDeleteCampaign: (id: string) => req('/api/admin/campaigns/' + id, { method: 'DELETE' }),

  supplierStats: () => req<SupplierStats>('/api/supplier/stats'),
  listSupplierPayouts: () => req<PayoutRequest[]>('/api/supplier/payouts').then((d) => d || []),
  createSupplierPayout: (payload: unknown) => req<{ id: string }>('/api/supplier/payouts', { method: 'POST', body: JSON.stringify(payload) }),
  adminListPayouts: () => req<PayoutRequest[]>('/api/admin/payouts').then((d) => d || []),
  adminResolvePayout: (id: string, payload: unknown) => req('/api/admin/payouts/' + id + '/resolve', { method: 'POST', body: JSON.stringify(payload) }),

  updatePanelPrice: (id: string, price_per_gb: number) =>
    req('/api/panels/' + id + '/price', { method: 'PATCH', body: JSON.stringify({ price_per_gb }) }),
  updatePanelHiddenConfigs: (id: string, hidden_configs: string[]) =>
    req<{ ok: boolean; hidden_configs: string[]; latency_ms: number }>('/api/panels/' + id + '/hidden-configs', {
      method: 'PUT',
      body: JSON.stringify({ hidden_configs }),
    }),
  updatePanelOfflineFallback: (
    id: string,
    payload: {
      keep_configs_when_offline: boolean;
      offline_sub_base_url?: string;
      offline_fallback_links?: string[];
    },
  ) =>
    req<{ ok: boolean; keep_configs_when_offline: boolean }>('/api/panels/' + id + '/offline-fallback', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  resellerStats: () => req<ResellerStats>('/api/reseller/stats'),
  listResellerTopups: () => req<TopupRequest[]>('/api/reseller/topups').then((d) => d || []),
  createResellerTopup: (payload: unknown) => req<{ id: string }>('/api/reseller/topups', { method: 'POST', body: JSON.stringify(payload) }),
  listResellerHosts: (groupId?: string) =>
    req<ResellerHostItem[]>('/api/reseller/hosts' + (groupId ? `?group_id=${encodeURIComponent(groupId)}` : '')).then((d) => d || []),
  saveResellerHosts: (hosts: ResellerHostItem[]) =>
    req<{ saved: number }>('/api/reseller/hosts', { method: 'PUT', body: JSON.stringify({ hosts }) }),
  resetResellerHosts: () => req<{ reset: boolean }>('/api/reseller/hosts/reset', { method: 'POST' }),
  refreshResellerHosts: () => req<ResellerHostItem[]>('/api/reseller/hosts/refresh', { method: 'POST' }).then((d) => d || []),
  adminListTopups: () => req<TopupRequest[]>('/api/admin/topups').then((d) => d || []),
  adminResolveTopup: (id: string, payload: unknown) => req('/api/admin/topups/' + id + '/resolve', { method: 'POST', body: JSON.stringify(payload) }),
  adminListSubDomains: () => req<SubDomain[]>('/api/admin/sub-domains').then((d) => d || []),
  adminCreateSubDomain: (payload: { domain: string; max_users: number }) =>
    req<{ id: string; domain: string }>('/api/admin/sub-domains', { method: 'POST', body: JSON.stringify(payload) }),
  adminToggleSubDomain: (id: string, payload: { is_active?: boolean; max_users?: number }) =>
    req('/api/admin/sub-domains/' + id, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminRotateSubDomain: (id: string) =>
    req<{ moved_users: number; new_domain: string }>('/api/admin/sub-domains/' + id + '/rotate', { method: 'POST' }),
  adminDeleteSubDomain: (id: string) => req('/api/admin/sub-domains/' + id, { method: 'DELETE' }),
  adminGetPanelDomain: () => req<{ panel_domain: string }>('/api/admin/settings/domain'),
  adminSetPanelDomain: (panel_domain: string) =>
    req<{ panel_domain: string }>('/api/admin/settings/domain', { method: 'PUT', body: JSON.stringify({ panel_domain }) }),
  adminGetTelegramSettings: () => req<TelegramSettings>('/api/admin/settings/telegram'),
  adminSaveTelegramSettings: (payload: { bot_token?: string; api_base: string; support_url: string; miniapp_url?: string }) =>
    req<{ saved: boolean }>('/api/admin/settings/telegram', { method: 'PUT', body: JSON.stringify(payload) }),
  adminGetBackups: () =>
    req<{
      settings: {
        enabled: boolean;
        interval_hours: number;
        keep_count: number;
        send_to_telegram: boolean;
        telegram_chat_id: string;
        last_run_at?: string;
        last_status?: string;
        last_file?: string;
        last_size_bytes?: number;
        last_error?: string;
      };
      files: { name: string; size_bytes: number; created_at: string }[];
    }>('/api/admin/backup'),
  adminSaveBackupSettings: (payload: {
    enabled: boolean;
    interval_hours: number;
    keep_count: number;
    send_to_telegram: boolean;
    telegram_chat_id: string;
  }) => req('/api/admin/backup/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  adminRunBackup: (send_to_telegram?: boolean) =>
    req<{ name: string; size_bytes: number; created_at: string }>('/api/admin/backup/run', {
      method: 'POST',
      body: JSON.stringify({ send_to_telegram }),
    }),
  adminDeleteBackup: (filename: string) =>
    req('/api/admin/backup/' + encodeURIComponent(filename), { method: 'DELETE' }),
  adminDownloadBackup: async (filename: string) => {
    const token = getStoredToken();
    const res = await fetch(`/api/admin/backup/download/${encodeURIComponent(filename)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('خطا در دانلود بکاپ');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  getUsernameRule: (scope: 'global' | 'personal' = 'personal') =>
    req<UsernameRule>('/api/settings/username-rule?scope=' + scope),
  saveUsernameRule: (payload: UsernameRule & { scope: 'global' | 'personal' }) =>
    req<{ ok: boolean; rule: UsernameRule }>('/api/settings/username-rule', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getSupportInfo: () =>
    req<{
      support_url: string;
      support_phone?: string;
      support_whatsapp?: string;
      support_channel?: string;
      support_hours?: string;
    }>('/api/support/info'),
  adminSaveSupportContacts: (payload: {
    support_url: string;
    support_phone: string;
    support_whatsapp: string;
    support_channel: string;
    support_hours: string;
  }) => req<{ saved: boolean }>('/api/admin/settings/support', { method: 'PUT', body: JSON.stringify(payload) }),
  listSupportTickets: () => req<SupportTicket[]>('/api/support/tickets').then((d) => d || []),
  createSupportTicket: (subject: string, message: string) =>
    req<{ id: string }>('/api/support/tickets', { method: 'POST', body: JSON.stringify({ subject, message }) }),
  adminReplySupportTicket: (id: string, reply: string) =>
    req('/api/admin/support/tickets/' + id + '/reply', { method: 'POST', body: JSON.stringify({ reply, status: 'answered' }) }),

  listAnnouncements: () => req<Announcement[]>('/api/announcements').then((d) => d || []),
  adminListAnnouncements: () => req<Announcement[]>('/api/admin/announcements').then((d) => d || []),
  adminCreateAnnouncement: (payload: Partial<Announcement>) =>
    req<Announcement>('/api/admin/announcements', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateAnnouncement: (id: string, payload: Partial<Announcement>) =>
    req<Announcement>('/api/admin/announcements/' + id, { method: 'PUT', body: JSON.stringify(payload) }),
  adminDeleteAnnouncement: (id: string) =>
    req('/api/admin/announcements/' + id, { method: 'DELETE' }),
  adminUploadMedia: async (file: File): Promise<{ id: string; url: string; media_type: 'image' | 'video'; filename: string; size_bytes: number }> => {
    const token = getStoredToken();
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/admin/media', {
      method: 'POST',
      headers: token ? { Authorization: 'Bearer ' + token } : {},
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
    return data;
  },
  getUISettings: () => req<UISettings>('/api/settings/ui'),
  saveResellerBrandName: (brand_name: string) =>
    req<{ brand_name: string }>('/api/settings/brand-name', { method: 'PUT', body: JSON.stringify({ brand_name }) }),
  adminSaveUISettings: (payload: {
    marketplace_intro: string;
    quickstart_video_url: string;
    section_tutorials?: Record<string, SectionTutorialItem>;
  }) =>
    req<UISettings>('/api/admin/settings/ui', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adminListResellerGroups: () => req<ResellerGroup[]>('/api/admin/reseller-groups').then((d) => d || []),
  adminCreateResellerGroup: (payload: { name: string; description?: string; profit_rate: number; panel_profit_rates?: Record<string, number>; allowed_panel_ids?: string[]; allowed_panel_group_ids?: string[]; default_panel_group_id?: string | null; welcome_credit?: number; is_default?: boolean }) =>
    req<ResellerGroup>('/api/admin/reseller-groups', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateResellerGroup: (id: string, payload: { name: string; description?: string; profit_rate: number; panel_profit_rates?: Record<string, number>; allowed_panel_ids?: string[]; allowed_panel_group_ids?: string[]; default_panel_group_id?: string | null; welcome_credit?: number; is_default?: boolean }) =>
    req<ResellerGroup>('/api/admin/reseller-groups/' + id, { method: 'PUT', body: JSON.stringify(payload) }),
  adminDeleteResellerGroup: (id: string) =>
    req('/api/admin/reseller-groups/' + id, { method: 'DELETE' }),
  adminAssignResellerGroup: (accountId: string, reseller_group_id: string) =>
    req('/api/admin/accounts/' + accountId + '/reseller-group', {
      method: 'PUT',
      body: JSON.stringify({ reseller_group_id }),
    }),

  getResellerSettings: () =>
    req<{
      brand_name: string;
      sub_title: string;
      default_gb: number;
      default_days: number;
      preset_packages: { id: string; title: string; gb: number; days: number; forCreate: boolean; forRenew: boolean }[];
      custom_info_configs?: { id: string; remark: string; is_enabled: boolean; position: 'top' | 'bottom' }[];
      mobile: string;
      display_name: string;
    }>('/api/reseller/settings'),

  saveResellerSettings: (payload: {
    brand_name: string;
    sub_title: string;
    default_gb: number;
    default_days: number;
    preset_packages: { id: string; title: string; gb: number; days: number; forCreate: boolean; forRenew: boolean }[];
    custom_info_configs?: { id: string; remark: string; is_enabled: boolean; position: 'top' | 'bottom' }[];
    mobile: string;
    display_name: string;
  }) => req('/api/reseller/settings', { method: 'PUT', body: JSON.stringify(payload) }),
};
