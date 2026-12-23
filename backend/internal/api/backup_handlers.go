package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
	"github.com/yuzservice/mixpanels/backend/internal/service"
)

func (h *Handler) AdminGetBackups(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	cfg := h.backupSvc.GetSettings(r.Context())
	files, err := h.backupSvc.ListBackups()
	if err != nil {
		files = []service.BackupFileInfo{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"settings": cfg,
		"files":    files,
	})
}

func (h *Handler) AdminSaveBackupSettings(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	cur := h.backupSvc.GetSettings(r.Context())
	var req service.BackupSettings
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid payload")
		return
	}
	cur.Enabled = req.Enabled
	if req.IntervalHours > 0 {
		cur.IntervalHours = req.IntervalHours
	}
	if req.KeepCount > 0 {
		cur.KeepCount = req.KeepCount
	}
	cur.SendToTelegram = req.SendToTelegram
	cur.TelegramChatID = strings.TrimSpace(req.TelegramChatID)

	if err := h.backupSvc.SaveSettings(r.Context(), cur); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, cur)
}

func (h *Handler) AdminRunBackup(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	var req struct {
		SendToTelegram *bool `json:"send_to_telegram"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	sendTG := h.backupSvc.GetSettings(r.Context()).SendToTelegram
	if req.SendToTelegram != nil {
		sendTG = *req.SendToTelegram
	}
	info, err := h.backupSvc.RunBackup(r.Context(), sendTG)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, info)
}

func (h *Handler) AdminDownloadBackup(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	name := filepath.Base(chi.URLParam(r, "filename"))
	if name == "." || name == "/" || (!strings.HasSuffix(name, ".sql.gz") && !strings.HasSuffix(name, ".tar.gz")) {
		writeError(w, http.StatusBadRequest, "invalid filename")
		return
	}
	fullPath := filepath.Join(h.backupSvc.BackupDir(), name)
	if _, err := os.Stat(fullPath); err != nil {
		writeError(w, http.StatusNotFound, "backup not found")
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	w.Header().Set("Content-Type", "application/gzip")
	http.ServeFile(w, r, fullPath)
}

func (h *Handler) AdminDeleteBackup(w http.ResponseWriter, r *http.Request) {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return
	}
	name := filepath.Base(chi.URLParam(r, "filename"))
	if name == "." || name == "/" || (!strings.HasSuffix(name, ".sql.gz") && !strings.HasSuffix(name, ".tar.gz")) {
		writeError(w, http.StatusBadRequest, "invalid filename")
		return
	}
	fullPath := filepath.Join(h.backupSvc.BackupDir(), name)
	if err := os.Remove(fullPath); err != nil {
		writeError(w, http.StatusNotFound, "backup not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"deleted": name})
}
