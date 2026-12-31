package models

import (
	"encoding/json"
	"time"
)

type Account struct {
	ID                  string    `json:"id"`
	Name                string    `json:"name"`
	Email               string    `json:"email"`
	Mobile              string    `json:"mobile"`
	TelegramUsername    string    `json:"telegram_username,omitempty"`
	ActiveMarketUsers   int       `json:"active_market_users,omitempty"`
	AvatarURL           string    `json:"avatar_url"`
	Role                string    `json:"role"`
	WalletBalance       float64   `json:"wallet_balance"`
	NegativeGraceLimit  float64   `json:"negative_grace_limit"`
	CommissionRate      float64   `json:"commission_rate"`
	TotalConsumedBytes  int64     `json:"total_consumed_bytes"`
	QualityScore        float64   `json:"quality_score"`
	ResellerGroupID     string    `json:"reseller_group_id,omitempty"`
	ResellerGroupName   string    `json:"reseller_group_name,omitempty"`
	IsActive            bool      `json:"is_active"`
	CreatedAt           time.Time `json:"created_at"`
}

type PanelCredentials struct {
	Username string `json:"username,omitempty"`
	Password string `json:"password,omitempty"`
	Token    string `json:"token,omitempty"`
}

type Panel struct {
	ID              string          `json:"id"`
	SupplierID      string          `json:"supplier_id"`
	SupplierName    string          `json:"supplier_name,omitempty"`
	Name            string          `json:"name"`
	PanelType       string          `json:"panel_type"` // 3x-ui | marzban | pasarguard | nodex
	BaseURL         string          `json:"base_url"`
	AuthType        string          `json:"auth_type"` // password | token
	PricePerGB      float64         `json:"price_per_gb"`
	QualityScore    float64         `json:"quality_score"`
	QualityStatus   string          `json:"quality_status"`
	LatencyMS       int             `json:"latency_ms"`
	UptimePct       float64         `json:"uptime_pct"`
	CachedInbounds  json.RawMessage `json:"cached_inbounds"`
	CachedConfigs   json.RawMessage `json:"cached_configs"`
	IsActive        bool            `json:"is_active"`
	PanelOptions    json.RawMessage `json:"panel_options"`
	LastHealthCheck *time.Time      `json:"last_health_check"`
	LastError       string          `json:"last_error"`
	CreatedAt       time.Time       `json:"created_at"`
}

type PanelGroup struct {
	ID            string              `json:"id"`
	OwnerID       *string             `json:"owner_id,omitempty"`
	IsRecommended bool                `json:"is_recommended"`
	Name          string              `json:"name"`
	Color         string              `json:"color"`
	PanelIDs      []string            `json:"panel_ids"`
	ConfigFilters map[string][]string `json:"config_filters,omitempty"`
	CreatedAt     time.Time           `json:"created_at"`
}

type SubDomain struct {
	ID            string    `json:"id"`
	Domain        string    `json:"domain"`
	MaxUsers      int       `json:"max_users"`
	AssignedUsers int       `json:"assigned_users"`
	IsActive      bool      `json:"is_active"`
	Priority      int       `json:"priority"`
	CreatedAt     time.Time `json:"created_at"`
}

type UserGroup struct {
	ID          string    `json:"id"`
	ResellerID  string    `json:"reseller_id"`
	Name        string    `json:"name"`
	Color       string    `json:"color"`
	Description string    `json:"description"`
	UserCount   int       `json:"user_count,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
}

type SubUser struct {
	ID                   string             `json:"id"`
	ResellerID           string             `json:"reseller_id"`
	GroupID              *string            `json:"group_id,omitempty"`
	PanelGroupID         *string            `json:"panel_group_id,omitempty"`
	GroupName            string             `json:"group_name,omitempty"`
	GroupColor           string             `json:"group_color,omitempty"`
	Username             string              `json:"username"`
	SubToken             string              `json:"sub_token"`
	SubDomain            string              `json:"sub_domain"`
	SubURL               string              `json:"sub_url"`
	DataLimitBytes       int64               `json:"data_limit_bytes"`
	UsedBytes            int64               `json:"used_bytes"`
	LifetimeUsedBytes    int64               `json:"lifetime_used_bytes"`
	ExpireAt             *time.Time          `json:"expire_at"`
	OnHoldDays           int                 `json:"on_hold_days"`
	ReservedDays         int                 `json:"reserved_days"`
	ReservedGB           int64               `json:"reserved_gb"`
	ReservedOnHold       bool                `json:"reserved_on_hold"`
	Status               string              `json:"status"`
	IPLimit              int                 `json:"ip_limit"`
	Note                 string              `json:"note"`
	PanelSpecificOptions json.RawMessage     `json:"panel_specific_options"`
	PanelAccounts        []UserPanelAccount  `json:"panel_accounts,omitempty"`
	CreatedAt            time.Time           `json:"created_at"`
	UpdatedAt            time.Time           `json:"updated_at"`
}

type UserPanelAccount struct {
	ID                  string     `json:"id"`
	SubUserID           string     `json:"sub_user_id"`
	PanelID             string     `json:"panel_id"`
	PanelName           string     `json:"panel_name,omitempty"`
	PanelType           string     `json:"panel_type,omitempty"`
	RemoteUserID        string     `json:"remote_user_id"`
	InboundID           int        `json:"inbound_id"`
	RemoteSubURL        string     `json:"remote_sub_url"`
	CachedLinks         []string   `json:"cached_links,omitempty"`
	LastSyncedUsedBytes int64      `json:"last_synced_used_bytes"`
	ArchivedUsedBytes   int64      `json:"archived_used_bytes"`
	IsActive            bool       `json:"is_active"`
	SyncStatus          string     `json:"sync_status"`
	SyncError           string     `json:"sync_error"`
	LastSyncedAt        *time.Time `json:"last_synced_at"`
}

type WalletLedgerEntry struct {
	ID           string    `json:"id"`
	AccountID    string    `json:"account_id"`
	Amount       float64   `json:"amount"`
	BalanceAfter float64   `json:"balance_after"`
	EntryType    string    `json:"entry_type"`
	ReferenceID  string    `json:"reference_id"`
	Description  string    `json:"description"`
	CreatedAt    time.Time `json:"created_at"`
}
