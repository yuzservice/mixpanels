package api

import (
	"encoding/base64"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"strings"

	"github.com/yuzservice/mixpanels/backend/internal/models"
)

func formatBytesHuman(b int64) string {
	if b <= 0 {
		return "0 B"
	}
	units := []string{"B", "KB", "MB", "GB", "TB"}
	v := float64(b)
	i := 0
	for v >= 1024 && i < len(units)-1 {
		v /= 1024
		i++
	}
	return fmt.Sprintf("%.2f %s", v, units[i])
}

func renderSubHTML(w http.ResponseWriter, r *http.Request, user *models.SubUser, encodedBase64 string) {
	rawDecoded := ""
	if dec, err := base64.StdEncoding.DecodeString(encodedBase64); err == nil {
		rawDecoded = string(dec)
	}
	var links []string
	for _, l := range strings.Split(rawDecoded, "\n") {
		l = strings.TrimSpace(l)
		if l != "" {
			links = append(links, l)
		}
	}

	scheme := "http"
	if r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" {
		scheme = "https"
	}
	fullSubURL := fmt.Sprintf("%s://%s%s", scheme, r.Host, r.URL.Path)

	limitStr := "Unlimited"
	pct := 0.0
	if user.DataLimitBytes > 0 {
		limitStr = formatBytesHuman(user.DataLimitBytes)
		pct = (float64(user.UsedBytes) / float64(user.DataLimitBytes)) * 100
		if pct > 100 {
			pct = 100
		}
	}
	expireStr := "Never"
	if user.ExpireAt != nil {
		expireStr = user.ExpireAt.Format("2006-01-02 15:04")
	}

	statusColor := "#10b981"
	if user.Status != "active" {
		statusColor = "#f43f5e"
	}

	var panelsHTML strings.Builder
	for _, pa := range user.PanelAccounts {
		totalPanelBytes := pa.ArchivedUsedBytes + pa.LastSyncedUsedBytes
		syncLabel := pa.SyncStatus
		syncColor := "#10b981"
		if !pa.IsActive {
			syncLabel = "archived"
			syncColor = "#94a3b8"
		} else if pa.SyncStatus != "synced" {
			syncColor = "#f59e0b"
		}
		detail := ""
		if pa.ArchivedUsedBytes > 0 && pa.IsActive {
			detail = fmt.Sprintf(" (Current: %s + Prev: %s)", formatBytesHuman(pa.LastSyncedUsedBytes), formatBytesHuman(pa.ArchivedUsedBytes))
		}
		panelsHTML.WriteString(fmt.Sprintf(
			`<div class="panel-row"><div><div class="node-title">%s <span class="ptype">%s</span></div><div class="stat-label" style="margin-top:2px;">Status: <span style="color:%s;font-weight:600;">%s</span>%s</div></div><div class="stat-val" style="margin-top:0;">%s</div></div>`,
			html.EscapeString(pa.PanelName),
			html.EscapeString(pa.PanelType),
			syncColor,
			html.EscapeString(syncLabel),
			html.EscapeString(detail),
			formatBytesHuman(totalPanelBytes),
		))
	}

	var nodesHTML strings.Builder
	for i, lnk := range links {
		label := fmt.Sprintf("Node #%d", i+1)
		if idx := strings.LastIndex(lnk, "#"); idx != -1 && idx < len(lnk)-1 {
			if unesc, err := url.PathUnescape(lnk[idx+1:]); err == nil {
				label = unesc
			}
		}
		nodesHTML.WriteString(fmt.Sprintf(
			`<div class="node"><div><div class="node-title">%s</div><div class="node-uri">%s</div></div><button onclick="copyText('%s', this)">Copy</button></div>`,
			html.EscapeString(label),
			html.EscapeString(lnk),
			html.EscapeString(lnk),
		))
	}

	escapedURL := html.EscapeString(fullSubURL)
	encodedParam := url.QueryEscape(fullSubURL)

	page := fmt.Sprintf(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>MixPanels — %s</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #020617; color: #f1f5f9; padding: 24px 16px; }
    .wrap { max-width: 720px; margin: 0 auto; }
    .card { background: #0f172a; border: 1px solid #1e293b; border-radius: 18px; padding: 22px; margin-bottom: 16px; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
    .brand { font-size: 12px; color: #818cf8; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
    h1 { margin: 4px 0 0; font-size: 22px; }
    .badge { padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: %s22; color: %s; border: 1px solid %s55; text-transform: uppercase; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-top: 18px; }
    .stat { background: #020617; border: 1px solid #1e293b; border-radius: 12px; padding: 12px; }
    .stat-label { font-size: 11px; color: #94a3b8; }
    .stat-val { font-size: 15px; font-weight: 700; margin-top: 4px; }
    .bar-bg { height: 8px; background: #1e293b; border-radius: 999px; overflow: hidden; margin-top: 14px; }
    .bar-fill { height: 100%%; background: linear-gradient(90deg, #6366f1, #10b981); width: %.1f%%; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 16px; }
    button, .btn { background: #4f46e5; color: #fff; border: none; border-radius: 10px; padding: 9px 14px; font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
    .btn-sec { background: #1e293b; color: #e2e8f0; }
    .url-box { margin-top: 12px; background: #020617; border: 1px solid #1e293b; border-radius: 10px; padding: 10px 12px; font-family: monospace; font-size: 12px; word-break: break-all; color: #94a3b8; }
    .node { display: flex; justify-content: space-between; align-items: center; gap: 12px; background: #020617; border: 1px solid #1e293b; border-radius: 12px; padding: 10px 12px; margin-top: 8px; }
    .panel-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; background: #020617; border: 1px solid #1e293b; border-radius: 12px; padding: 10px 14px; margin-top: 8px; }
    .ptype { font-size: 10px; text-transform: uppercase; background: #1e293b; color: #a5b4fc; padding: 2px 6px; border-radius: 6px; margin-left: 6px; }
    .node-title { font-size: 13px; font-weight: 600; color: #e2e8f0; }
    .node-uri { font-size: 11px; color: #64748b; max-width: 520px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: monospace; margin-top: 2px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <div class="top">
        <div>
          <div class="brand">MixPanels Unified Subscription</div>
          <h1>%s</h1>
        </div>
        <span class="badge">%s</span>
      </div>
      <div class="stats">
        <div class="stat"><div class="stat-label">Current Cycle Used</div><div class="stat-val">%s</div></div>
        <div class="stat"><div class="stat-label">Total Limit</div><div class="stat-val">%s</div></div>
        <div class="stat"><div class="stat-label">Lifetime Used</div><div class="stat-val">%s</div></div>
        <div class="stat"><div class="stat-label">Expires At</div><div class="stat-val">%s</div></div>
        <div class="stat"><div class="stat-label">Aggregated Nodes</div><div class="stat-val">%d</div></div>
      </div>
      <div class="bar-bg"><div class="bar-fill"></div></div>
      <div class="url-box">%s</div>
      <div class="actions">
        <button onclick="copyText('%s', this)">Copy Subscription Link</button>
        <a class="btn btn-sec" href="v2rayng://install-sub?url=%s">Open in v2rayNG</a>
        <a class="btn btn-sec" href="hiddify://import/%s">Open in Hiddify</a>
        <a class="btn btn-sec" href="streisand://import/%s">Open in Streisand</a>
        <a class="btn btn-sec" href="%s?raw=1">Raw Base64</a>
      </div>
    </div>

    <div class="card">
      <div class="top">
        <h2 style="margin:0;font-size:16px;">Panel Usage Breakdown (%d)</h2>
      </div>
      %s
    </div>

    <div class="card">
      <div class="top">
        <h2 style="margin:0;font-size:16px;">Nodes (%d)</h2>
      </div>
      %s
    </div>
  </div>
  <script>
    function copyText(txt, btn) {
      navigator.clipboard.writeText(txt);
      var orig = btn.innerText;
      btn.innerText = 'Copied!';
      setTimeout(function(){ btn.innerText = orig; }, 1500);
    }
  </script>
</body>
</html>`,
		html.EscapeString(user.Username),
		statusColor, statusColor, statusColor,
		pct,
		html.EscapeString(user.Username),
		html.EscapeString(user.Status),
		formatBytesHuman(user.UsedBytes),
		limitStr,
		formatBytesHuman(user.LifetimeUsedBytes),
		expireStr,
		len(links),
		escapedURL,
		escapedURL,
		encodedParam,
		encodedParam,
		encodedParam,
		escapedURL,
		len(user.PanelAccounts),
		panelsHTML.String(),
		len(links),
		nodesHTML.String(),
	)

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(page))
}
