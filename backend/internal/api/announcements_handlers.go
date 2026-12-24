package api

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/yuzservice/mixpanels/backend/internal/auth"
)

type Announcement struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	MediaURL  string    `json:"media_url"`
	MediaType string    `json:"media_type"`
	IsActive  bool      `json:"is_active"`
	IsPinned  bool      `json:"is_pinned"`
	CreatedAt time.Time `json:"created_at"`
}

const defaultMarketplaceIntro = "با تحلیل هوش مصنوعی، پنل‌ها و حتی لینک‌ها رو از بین تامین‌کننده‌ها گلچین کن و یه اشتراک اختصاصی تحویل کاربر بده.\n• کنترل لحظه‌ای: با هر لینک حال نکردی، یک‌کلیکه غیرفعالش کن\n• پایش ۲۴ ساعته با هوش مصنوعی: رتبه‌بندی خودکار قیمت، کیفیت و پینگ واقعی — تو فقط بهترین رو انتخاب کن!"

func requireAdmin(w http.ResponseWriter, r *http.Request) bool {
	if !auth.HasRole(r.Context(), "superadmin") {
		writeError(w, http.StatusForbidden, "superadmin only")
		return false
	}
	return true
}

func (h *Handler) ListAnnouncements(w http.ResponseWriter, r *http.Request) {
	rows, err := h.pool.Query(r.Context(), `
		SELECT id, title, body, media_url, media_type, is_active, is_pinned, created_at
		FROM announcements
		WHERE is_active = TRUE
		ORDER BY is_pinned DESC, created_at DESC
		LIMIT 20
	`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	defer rows.Close()

	out := []Announcement{}
	for rows.Next() {
		var a Announcement
		if err := rows.Scan(&a.ID, &a.Title, &a.Body, &a.MediaURL, &a.MediaType, &a.IsActive, &a.IsPinned, &a.CreatedAt); err == nil {
			out = append(out, a)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) AdminListAnnouncements(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	rows, err := h.pool.Query(r.Context(), `
		SELECT id, title, body, media_url, media_type, is_active, is_pinned, created_at
		FROM announcements
		ORDER BY is_pinned DESC, created_at DESC
	`)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	defer rows.Close()

	out := []Announcement{}
	for rows.Next() {
		var a Announcement
		if err := rows.Scan(&a.ID, &a.Title, &a.Body, &a.MediaURL, &a.MediaType, &a.IsActive, &a.IsPinned, &a.CreatedAt); err == nil {
			out = append(out, a)
		}
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *Handler) AdminCreateAnnouncement(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	claims := auth.ClaimsFromContext(r.Context())
	var req struct {
		Title     string `json:"title"`
		Body      string `json:"body"`
		MediaURL  string `json:"media_url"`
		MediaType string `json:"media_type"`
		IsActive  *bool  `json:"is_active"`
		IsPinned  *bool  `json:"is_pinned"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}
	req.Title = strings.TrimSpace(req.Title)
	req.Body = strings.TrimSpace(req.Body)
	if req.Title == "" || req.Body == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "title and body are required"})
		return
	}
	isActive := true
	if req.IsActive != nil {
		isActive = *req.IsActive
	}
	isPinned := false
	if req.IsPinned != nil {
		isPinned = *req.IsPinned
	}
	mediaType := normalizeMediaType(req.MediaType, req.MediaURL)

	var a Announcement
	err := h.pool.QueryRow(r.Context(), `
		INSERT INTO announcements (title, body, media_url, media_type, is_active, is_pinned, created_by)
		VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, '')::uuid)
		RETURNING id, title, body, media_url, media_type, is_active, is_pinned, created_at
	`, req.Title, req.Body, strings.TrimSpace(req.MediaURL), mediaType, isActive, isPinned, claims.AccountID).
		Scan(&a.ID, &a.Title, &a.Body, &a.MediaURL, &a.MediaType, &a.IsActive, &a.IsPinned, &a.CreatedAt)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusCreated, a)
}

func (h *Handler) AdminUpdateAnnouncement(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	id := chi.URLParam(r, "id")
	var req struct {
		Title     string `json:"title"`
		Body      string `json:"body"`
		MediaURL  string `json:"media_url"`
		MediaType string `json:"media_type"`
		IsActive  bool   `json:"is_active"`
		IsPinned  bool   `json:"is_pinned"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}
	req.Title = strings.TrimSpace(req.Title)
	req.Body = strings.TrimSpace(req.Body)
	if req.Title == "" || req.Body == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "title and body are required"})
		return
	}
	mediaType := normalizeMediaType(req.MediaType, req.MediaURL)

	var a Announcement
	err := h.pool.QueryRow(r.Context(), `
		UPDATE announcements
		SET title = $1, body = $2, media_url = $3, media_type = $4, is_active = $5, is_pinned = $6
		WHERE id = $7
		RETURNING id, title, body, media_url, media_type, is_active, is_pinned, created_at
	`, req.Title, req.Body, strings.TrimSpace(req.MediaURL), mediaType, req.IsActive, req.IsPinned, id).
		Scan(&a.ID, &a.Title, &a.Body, &a.MediaURL, &a.MediaType, &a.IsActive, &a.IsPinned, &a.CreatedAt)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "announcement not found"})
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (h *Handler) AdminDeleteAnnouncement(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	id := chi.URLParam(r, "id")
	if _, err := h.pool.Exec(r.Context(), `DELETE FROM announcements WHERE id = $1`, id); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) AdminUploadMedia(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	const maxSize = 25 << 20 // 25MB
	r.Body = http.MaxBytesReader(w, r.Body, maxSize+1024)
	if err := r.ParseMultipartForm(maxSize); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "حجم فایل نباید بیشتر از ۲۵ مگابایت باشد"})
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "فایل ارسال نشده است"})
		return
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, maxSize+1))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "خطا در خواندن فایل"})
		return
	}
	if int64(len(data)) > maxSize {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "حجم فایل نباید بیشتر از ۲۵ مگابایت باشد"})
		return
	}
	if len(data) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "فایل خالی است"})
		return
	}

	contentType := http.DetectContentType(data)
	headerCT := strings.ToLower(header.Header.Get("Content-Type"))
	if strings.HasPrefix(headerCT, "video/") && !strings.HasPrefix(contentType, "video/") {
		contentType = headerCT
	}
	ext := strings.ToLower(filepath.Ext(header.Filename))
	mediaType := ""
	switch {
	case strings.HasPrefix(contentType, "image/"):
		mediaType = "image"
	case strings.HasPrefix(contentType, "video/") || ext == ".mp4" || ext == ".webm" || ext == ".mov":
		mediaType = "video"
		if !strings.HasPrefix(contentType, "video/") {
			if ext == ".webm" {
				contentType = "video/webm"
			} else {
				contentType = "video/mp4"
			}
		}
	default:
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "فقط فایل‌های تصویر و ویدیو مجاز هستند"})
		return
	}

	var id string
	err = h.pool.QueryRow(r.Context(), `
		INSERT INTO uploaded_media (filename, content_type, data, size_bytes)
		VALUES ($1, $2, $3, $4)
		RETURNING id
	`, filepath.Base(header.Filename), contentType, data, int64(len(data))).Scan(&id)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"id":         id,
		"url":        fmt.Sprintf("/api/media/%s", id),
		"media_type": mediaType,
		"filename":   filepath.Base(header.Filename),
		"size_bytes": int64(len(data)),
	})
}

func (h *Handler) ServeMedia(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var contentType string
	var data []byte
	err := h.pool.QueryRow(r.Context(), `
		SELECT content_type, data FROM uploaded_media WHERE id = $1
	`, id).Scan(&contentType, &data)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("Content-Length", fmt.Sprintf("%d", len(data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (h *Handler) GetUISettings(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	intro := h.getSetting(r, "marketplace_intro", defaultMarketplaceIntro)
	videoURL := h.getSetting(r, "quickstart_video_url", "")
	tutorialsRaw := h.getSetting(r, "section_tutorials", "{}")
	brandName := ""
	if claims != nil && claims.AccountID != "" {
		brandName = h.getSetting(r, "brand_name:"+claims.AccountID, "")
	}
	var sectionTutorials map[string]any
	if err := json.Unmarshal([]byte(tutorialsRaw), &sectionTutorials); err != nil || sectionTutorials == nil {
		sectionTutorials = map[string]any{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"marketplace_intro":    intro,
		"quickstart_video_url": videoURL,
		"reseller_brand_name":  brandName,
		"section_tutorials":    sectionTutorials,
	})
}

func (h *Handler) SaveResellerBrandName(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	var req struct {
		BrandName string `json:"brand_name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}
	key := "brand_name:" + claims.AccountID
	_, err := h.pool.Exec(r.Context(), `
		INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW())
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
	`, key, strings.TrimSpace(req.BrandName))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"brand_name": strings.TrimSpace(req.BrandName)})
}

func (h *Handler) AdminSaveUISettings(w http.ResponseWriter, r *http.Request) {
	if !requireAdmin(w, r) {
		return
	}
	var req struct {
		MarketplaceIntro   string         `json:"marketplace_intro"`
		QuickstartVideoURL string         `json:"quickstart_video_url"`
		SectionTutorials   map[string]any `json:"section_tutorials"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid json"})
		return
	}
	upsert := func(k, v string) error {
		_, err := h.pool.Exec(r.Context(), `
			INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW())
			ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
		`, k, strings.TrimSpace(v))
		return err
	}
	if err := upsert("marketplace_intro", req.MarketplaceIntro); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if err := upsert("quickstart_video_url", req.QuickstartVideoURL); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if req.SectionTutorials != nil {
		if b, err := json.Marshal(req.SectionTutorials); err == nil {
			_ = upsert("section_tutorials", string(b))
		}
	}
	intro := strings.TrimSpace(req.MarketplaceIntro)
	if intro == "" {
		intro = defaultMarketplaceIntro
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"marketplace_intro":    intro,
		"quickstart_video_url": strings.TrimSpace(req.QuickstartVideoURL),
		"section_tutorials":    req.SectionTutorials,
	})
}

func normalizeMediaType(mediaType, mediaURL string) string {
	mt := strings.ToLower(strings.TrimSpace(mediaType))
	if mt == "image" || mt == "video" {
		return mt
	}
	u := strings.ToLower(strings.TrimSpace(mediaURL))
	if u == "" {
		return ""
	}
	if strings.HasSuffix(u, ".mp4") || strings.HasSuffix(u, ".webm") || strings.HasSuffix(u, ".mov") {
		return "video"
	}
	return "image"
}

func (h *Handler) saveUploadedImage(w http.ResponseWriter, r *http.Request) (string, bool) {
	const maxSize = 5 << 20 // 5MB
	r.Body = http.MaxBytesReader(w, r.Body, maxSize+1024)
	if err := r.ParseMultipartForm(maxSize); err != nil {
		writeError(w, http.StatusBadRequest, "حجم تصویر نباید بیشتر از ۵ مگابایت باشد")
		return "", false
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "فایل تصویر ارسال نشده است")
		return "", false
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, maxSize+1))
	if err != nil || len(data) == 0 || int64(len(data)) > maxSize {
		writeError(w, http.StatusBadRequest, "تصویر نامعتبر یا حجیم‌تر از ۵ مگابایت است")
		return "", false
	}
	ct := http.DetectContentType(data)
	if !strings.HasPrefix(ct, "image/") {
		writeError(w, http.StatusBadRequest, "فقط فایل تصویری مجاز است")
		return "", false
	}
	var id string
	err = h.pool.QueryRow(r.Context(), `
		INSERT INTO uploaded_media (filename, content_type, data, size_bytes)
		VALUES ($1, $2, $3, $4) RETURNING id
	`, filepath.Base(header.Filename), ct, data, int64(len(data))).Scan(&id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return "", false
	}
	return fmt.Sprintf("/api/media/%s", id), true
}

func (h *Handler) UploadMyAvatar(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	mediaURL, ok := h.saveUploadedImage(w, r)
	if !ok {
		return
	}
	_, _ = h.pool.Exec(r.Context(), `UPDATE accounts SET avatar_url = $1, updated_at = NOW() WHERE id = $2`, mediaURL, claims.AccountID)
	writeJSON(w, http.StatusOK, map[string]string{"avatar_url": mediaURL})
}

func (h *Handler) UploadTopupReceipt(w http.ResponseWriter, r *http.Request) {
	claims := auth.ClaimsFromContext(r.Context())
	if claims == nil {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	mediaURL, ok := h.saveUploadedImage(w, r)
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"url": mediaURL})
}
