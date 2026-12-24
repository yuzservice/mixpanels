package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
)

type PresetPackageDTO struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	GB        int    `json:"gb"`
	Days      int    `json:"days"`
	ForCreate bool   `json:"forCreate"`
	ForRenew  bool   `json:"forRenew"`
}

type CustomInfoConfigDTO struct {
	ID        string `json:"id"`
	Remark    string `json:"remark"`
	IsEnabled bool   `json:"is_enabled"`
	Position  string `json:"position"`
}

type ResellerSettingsDTO struct {
	BrandName         string                `json:"brand_name"`
	SubTitle          string                `json:"sub_title"`
	DefaultGB         int                   `json:"default_gb"`
	DefaultDays       int                   `json:"default_days"`
	PresetPackages    []PresetPackageDTO    `json:"preset_packages"`
	CustomInfoConfigs []CustomInfoConfigDTO `json:"custom_info_configs"`
	Mobile            string                `json:"mobile"`
	DisplayName       string                `json:"display_name"`
}

func defaultPresetPackages() []PresetPackageDTO {
	return []PresetPackageDTO{
		{ID: "pkg1", Title: "اقتصادی ماهانه", GB: 20, Days: 30, ForCreate: true, ForRenew: true},
		{ID: "pkg2", Title: "نقره‌ای ماهانه", GB: 50, Days: 30, ForCreate: true, ForRenew: true},
		{ID: "pkg3", Title: "طلایی ماهانه", GB: 100, Days: 30, ForCreate: true, ForRenew: true},
		{ID: "pkg4", Title: "سه‌ماهه ویژه", GB: 100, Days: 90, ForCreate: true, ForRenew: true},
		{ID: "pkg5", Title: "حجم اضافه ۲۰ گیگ", GB: 20, Days: 0, ForCreate: false, ForRenew: true},
	}
}

func (h *Handler) GetResellerSettings(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	out := ResellerSettingsDTO{
		BrandName:         "MixShop",
		SubTitle:          "",
		DefaultGB:         50,
		DefaultDays:       30,
		PresetPackages:    defaultPresetPackages(),
		CustomInfoConfigs: []CustomInfoConfigDTO{},
	}

	var rawPkgs, rawInfoCfgs []byte
	var brand, subTitle, mobile, dispName string
	var defGB, defDays int
	err := h.pool.QueryRow(r.Context(), `
		SELECT COALESCE(rs.brand_name, ''), COALESCE(rs.sub_title, ''),
		       COALESCE(rs.default_gb, 50), COALESCE(rs.default_days, 30),
		       COALESCE(rs.preset_packages, '[]'::jsonb),
		       COALESCE(rs.custom_info_configs, '[]'::jsonb),
		       COALESCE(rs.mobile, ''), COALESCE(NULLIF(rs.display_name, ''), a.name, '')
		FROM accounts a
		LEFT JOIN reseller_settings rs ON rs.account_id = a.id
		WHERE a.id = $1
	`, claims.AccountID).Scan(&brand, &subTitle, &defGB, &defDays, &rawPkgs, &rawInfoCfgs, &mobile, &dispName)
	if err == nil {
		if strings.TrimSpace(brand) != "" {
			out.BrandName = brand
		}
		out.SubTitle = subTitle
		if defGB > 0 {
			out.DefaultGB = defGB
		}
		if defDays > 0 {
			out.DefaultDays = defDays
		}
		out.Mobile = mobile
		out.DisplayName = dispName
		var parsed []PresetPackageDTO
		if len(rawPkgs) > 0 && json.Unmarshal(rawPkgs, &parsed) == nil && len(parsed) > 0 {
			out.PresetPackages = parsed
		}
		var parsedInfo []CustomInfoConfigDTO
		if len(rawInfoCfgs) > 0 && json.Unmarshal(rawInfoCfgs, &parsedInfo) == nil && len(parsedInfo) > 0 {
			out.CustomInfoConfigs = parsedInfo
		}
	}

	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) SaveResellerSettings(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	var req ResellerSettingsDTO
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json")
		return
	}
	if req.DefaultGB <= 0 {
		req.DefaultGB = 50
	}
	if req.DefaultDays <= 0 {
		req.DefaultDays = 30
	}
	if req.PresetPackages == nil {
		req.PresetPackages = []PresetPackageDTO{}
	}
	if req.CustomInfoConfigs == nil {
		req.CustomInfoConfigs = []CustomInfoConfigDTO{}
	}
	pkgsJSON, err := json.Marshal(req.PresetPackages)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid preset_packages")
		return
	}
	infoCfgsJSON, err := json.Marshal(req.CustomInfoConfigs)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid custom_info_configs")
		return
	}

	_, err = h.pool.Exec(r.Context(), `
		INSERT INTO reseller_settings (
			account_id, brand_name, sub_title, default_gb, default_days,
			preset_packages, custom_info_configs, mobile, display_name, updated_at
		) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, NOW())
		ON CONFLICT (account_id) DO UPDATE SET
			brand_name = EXCLUDED.brand_name,
			sub_title = EXCLUDED.sub_title,
			default_gb = EXCLUDED.default_gb,
			default_days = EXCLUDED.default_days,
			preset_packages = EXCLUDED.preset_packages,
			custom_info_configs = EXCLUDED.custom_info_configs,
			mobile = EXCLUDED.mobile,
			display_name = EXCLUDED.display_name,
			updated_at = NOW()
	`, claims.AccountID, strings.TrimSpace(req.BrandName), strings.TrimSpace(req.SubTitle),
		req.DefaultGB, req.DefaultDays, string(pkgsJSON), string(infoCfgsJSON),
		strings.TrimSpace(req.Mobile), strings.TrimSpace(req.DisplayName))
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	if strings.TrimSpace(req.DisplayName) != "" {
		_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET name = $1 WHERE id = $2`, strings.TrimSpace(req.DisplayName), claims.AccountID)
	}
	if h.syncSvc != nil {
		if claims.Role == "superadmin" {
			h.syncSvc.InvalidateAllSubCache(r.Context())
		} else {
			h.syncSvc.InvalidateResellerSubCache(r.Context(), claims.AccountID)
		}
	}

	writeJSON(w, http.StatusOK, req)
}

func getResellerSubTitle(ctx context.Context, pool *pgxpool.Pool, resellerID string) string {
	var subTitle, brandName string
	err := pool.QueryRow(ctx, `
		SELECT COALESCE(sub_title, ''), COALESCE(brand_name, '')
		FROM reseller_settings WHERE account_id = $1
	`, resellerID).Scan(&subTitle, &brandName)
	if err == nil {
		if strings.TrimSpace(subTitle) != "" {
			return strings.TrimSpace(subTitle)
		}
		if strings.TrimSpace(brandName) != "" {
			return strings.TrimSpace(brandName)
		}
	}
	return "MixPanels"
}
