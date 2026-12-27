package api

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/yuzservice/mixpanels/backend/internal/models"
)

func toPersianDigits(s string) string {
	r := strings.NewReplacer(
		"0", "۰", "1", "۱", "2", "۲", "3", "۳", "4", "۴",
		"5", "۵", "6", "۶", "7", "۷", "8", "۸", "9", "۹",
	)
	return r.Replace(s)
}

func formatBytesHuman(b int64) string {
	if b <= 0 {
		return "۰ بایت"
	}
	units := []string{"بایت", "کیلوبایت", "مگابایت", "گیگ", "ترابایت"}
	v := float64(b)
	i := 0
	for v >= 1024 && i < len(units)-1 {
		v /= 1024
		i++
	}
	return fmt.Sprintf("%s %s", toPersianDigits(fmt.Sprintf("%.2f", v)), units[i])
}

func renderSubHTML(w http.ResponseWriter, r *http.Request, user *models.SubUser, encodedBase64 string, subTitle string) {
	if strings.TrimSpace(subTitle) == "" {
		subTitle = "MixPanels"
	}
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

	limitStr := "نامحدود"
	remainStr := "نامحدود"
	pct := 0.0
	if user.DataLimitBytes > 0 {
		limitStr = formatBytesHuman(user.DataLimitBytes)
		rem := user.DataLimitBytes - user.UsedBytes
		if rem < 0 {
			rem = 0
		}
		remainStr = formatBytesHuman(rem)
		pct = (float64(user.UsedBytes) / float64(user.DataLimitBytes)) * 100
		if pct > 100 {
			pct = 100
		}
	}

	statusLabel := "فعال"
	statusBg := "rgba(16,185,129,0.22)"
	statusBorder := "rgba(110,231,183,0.45)"
	if user.Status != "active" {
		statusLabel = "غیرفعال"
		if user.Status == "limited" {
			statusLabel = "اتمام حجم"
		} else if user.Status == "expired" {
			statusLabel = "منقضی شده"
		}
		statusBg = "rgba(244,63,94,0.25)"
		statusBorder = "rgba(253,164,175,0.45)"
	} else if user.ExpireAt != nil {
		days := int(time.Until(*user.ExpireAt).Hours() / 24)
		if days < 0 {
			days = 0
		}
		statusLabel = fmt.Sprintf("فعال • %s روز", toPersianDigits(fmt.Sprintf("%d", days)))
	} else if user.OnHoldDays > 0 {
		statusLabel = fmt.Sprintf("فعال • %s روز (از اولین اتصال)", toPersianDigits(fmt.Sprintf("%d", user.OnHoldDays)))
	}

	var totalPanelSum int64
	for _, pa := range user.PanelAccounts {
		totalPanelSum += pa.ArchivedUsedBytes + pa.LastSyncedUsedBytes
	}

	var panelsHTML strings.Builder
	for _, pa := range user.PanelAccounts {
		totalPanelBytes := pa.ArchivedUsedBytes + pa.LastSyncedUsedBytes
		pPct := 0.0
		if totalPanelSum > 0 {
			pPct = (float64(totalPanelBytes) / float64(totalPanelSum)) * 100
		}
		panelsHTML.WriteString(fmt.Sprintf(
			`<div class="panel-row"><div class="panel-top"><span class="panel-name">%s</span><span class="panel-val">%s</span></div><div class="mini-bar"><div class="mini-fill" style="width:%.1f%%"></div></div></div>`,
			html.EscapeString(pa.PanelName),
			formatBytesHuman(totalPanelBytes),
			pPct,
		))
	}

	qrSvg := `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z"/><path stroke-linecap="round" stroke-linejoin="round" d="M6.75 6.75h.75v.75h-.75v-.75zM6.75 16.5h.75v.75h-.75v-.75zM16.5 6.75h.75v.75h-.75v-.75zM13.5 13.5h.75v.75h-.75v-.75zM16.5 16.5h.75v.75h-.75v-.75z"/></svg>`

	var nodesHTML strings.Builder
	for i, lnk := range links {
		label := fmt.Sprintf("کانفیگ #%s", toPersianDigits(fmt.Sprintf("%d", i+1)))
		if strings.HasPrefix(lnk, "vmess://") {
			rawB64 := strings.TrimSpace(strings.TrimPrefix(lnk, "vmess://"))
			if decoded, err := base64.StdEncoding.DecodeString(rawB64); err == nil {
				var m struct {
					PS string `json:"ps"`
				}
				if json.Unmarshal(decoded, &m) == nil && strings.TrimSpace(m.PS) != "" {
					label = strings.TrimSpace(m.PS)
				}
			} else if decoded, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(rawB64, "=")); err == nil {
				var m struct {
					PS string `json:"ps"`
				}
				if json.Unmarshal(decoded, &m) == nil && strings.TrimSpace(m.PS) != "" {
					label = strings.TrimSpace(m.PS)
				}
			}
		} else if idx := strings.LastIndex(lnk, "#"); idx != -1 && idx < len(lnk)-1 {
			frag := lnk[idx+1:]
			if unesc, err := url.QueryUnescape(frag); err == nil && strings.TrimSpace(unesc) != "" {
				label = strings.TrimSpace(unesc)
			} else if unesc, err := url.PathUnescape(frag); err == nil && strings.TrimSpace(unesc) != "" {
				label = strings.TrimSpace(unesc)
			}
		}
		escLink := html.EscapeString(lnk)
		escLabel := html.EscapeString(label)
		nodesHTML.WriteString(fmt.Sprintf(
			`<div class="node" dir="ltr"><div class="node-info"><div class="node-title">%s</div><div class="node-uri">%s</div></div><div class="node-btns"><button class="btn-qr" title="QR Code" onclick="openQrPopup('%s', '%s')">%s</button><button class="btn-copy" onclick="copyText('%s', this)">کپی</button></div></div>`,
			escLabel,
			escLink,
			escLabel,
			escLink,
			qrSvg,
			escLink,
		))
	}

	escapedURL := html.EscapeString(fullSubURL)
	encodedParam := url.QueryEscape(fullSubURL)

	page := fmt.Sprintf(`<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>MixPanels — %s</title>
  <style>
    @font-face {
      font-family: 'Vazirmatn';
      src: url('/fonts/Vazirmatn-Variable.woff2') format('woff2 supports variations'),
           url('/fonts/Vazirmatn-Variable.woff2') format('woff2-variations'),
           url('/fonts/Vazirmatn-Variable.woff2') format('woff2');
      font-weight: 100 900;
      font-style: normal;
      font-display: swap;
    }
    * { box-sizing: border-box; font-family: 'Vazirmatn', -apple-system, BlinkMacSystemFont, sans-serif; }
    body { margin: 0; background: #EEF2F7; color: #0f172a; padding: 18px 14px 40px; }
    .wrap { max-width: 460px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
    .hero { background: linear-gradient(135deg, #3730a3 0%%, #4f46e5 45%%, #0284c7 85%%, #06b6d4 100%%); color: #fff; border-radius: 26px; padding: 20px; box-shadow: 0 18px 36px -12px rgba(79,70,229,0.45); }
    .hero-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .brand-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .logo { width: 40px; height: 40px; border-radius: 14px; background: rgba(255,255,255,0.16); border: 1px solid rgba(255,255,255,0.22); display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 16px; shrink: 0; }
    .uname { font-size: 15px; font-weight: 800; direction: ltr; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .usub { font-size: 10.5px; color: #e0f2fe; }
    .status-badge { padding: 4px 10px; border-radius: 999px; font-size: 10.5px; font-weight: 700; background: %s; border: 1px solid %s; color: #fff; white-space: nowrap; }
    .hero-box { margin-top: 16px; background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.18); border-radius: 18px; padding: 14px; }
    .remain-row { display: flex; align-items: baseline; justify-content: space-between; }
    .remain-label { font-size: 11px; color: #e0f2fe; }
    .remain-val { font-size: 20px; font-weight: 800; }
    .bar-bg { height: 8px; background: rgba(255,255,255,0.22); border-radius: 999px; overflow: hidden; margin-top: 8px; }
    .bar-fill { height: 100%%; background: #fff; width: %.1f%%; border-radius: 999px; }
    .usage-meta { display: flex; justify-content: space-between; font-size: 10.5px; color: #e0f2fe; margin-top: 8px; }
    .card { background: #fff; border: 1px solid #eef2f7; border-radius: 22px; padding: 16px; box-shadow: 0 2px 14px rgba(15,23,42,0.04); }
    .card-title { font-size: 13px; font-weight: 800; color: #0f172a; margin: 0 0 10px; display: flex; justify-content: space-between; align-items: center; }
    .badge-soft { background: #eef2ff; color: #4338ca; border-radius: 8px; padding: 2px 8px; font-size: 10.5px; font-weight: 700; }
    .panel-row { background: #f8fafc; border: 1px solid #f1f5f9; border-radius: 14px; padding: 10px 12px; margin-top: 8px; }
    .panel-top { display: flex; justify-content: space-between; font-size: 12px; font-weight: 700; margin-bottom: 6px; }
    .panel-val { color: #4338ca; }
    .mini-bar { height: 6px; background: #e2e8f0; border-radius: 999px; overflow: hidden; }
    .mini-fill { height: 100%%; background: #4f46e5; border-radius: 999px; }
    .apps-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 14px; }
    .app-btn { border-radius: 14px; padding: 10px 12px; text-decoration: none; border: 1px solid #e0e7ff; background: #eef2ff; color: #312e81; display: flex; align-items: center; justify-content: space-between; }
    .app-name { font-size: 11.5px; font-weight: 800; }
    .app-os { font-size: 9.5px; color: #6366f1; margin-top: 1px; }
    .qr-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 18px; padding: 14px; display: flex; flex-direction: column; align-items: center; gap: 12px; }
    .qr-frame { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 10px; }
    .qr-frame img { display: block; width: 176px; height: 176px; }
    .url-row { width: 100%%; display: flex; align-items: center; gap: 8px; }
    .url-input { flex: 1; border: 1px solid #e2e8f0; background: #fff; border-radius: 12px; padding: 8px 10px; font-size: 11px; color: #475569; min-width: 0; }
    .btn-primary { border: none; border-radius: 12px; padding: 9px 14px; font-size: 11.5px; font-weight: 700; color: #fff; cursor: pointer; background: linear-gradient(135deg, #4f46e5 0%%, #0284c7 100%%); white-space: nowrap; }
    .search-input { width: 100%%; border: 1px solid #e2e8f0; background: #f8fafc; border-radius: 12px; padding: 8px 12px; font-size: 11.5px; margin-bottom: 6px; outline: none; }
    .node { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: #f8fafc; border: 1px solid #f1f5f9; border-radius: 14px; padding: 10px 12px; margin-top: 6px; }
    .node-info { min-width: 0; flex: 1; }
    .node-title { font-size: 12px; font-weight: 700; color: #0f172a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .node-uri { font-size: 10px; color: #64748b; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: monospace; margin-top: 2px; }
    .node-btns { display: flex; align-items: center; gap: 6px; shrink: 0; }
    .btn-qr { border: 1px solid #e2e8f0; background: #fff; color: #475569; border-radius: 9px; padding: 6px; cursor: pointer; display: flex; align-items: center; justify-content: center; }
    .btn-copy { border: none; background: #eef2ff; color: #4338ca; border-radius: 9px; padding: 6px 10px; font-size: 11px; font-weight: 700; cursor: pointer; }
    .modal-bg { display: none; position: fixed; inset: 0; background: rgba(15,23,42,0.65); backdrop-filter: blur(4px); z-index: 50; align-items: center; justify-content: center; padding: 20px; }
    .modal-bg.open { display: flex; }
    .modal-card { width: 100%%; max-width: 320px; background: #fff; border-radius: 26px; padding: 20px; text-align: center; box-shadow: 0 25px 50px rgba(0,0,0,0.25); }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="hero">
      <div class="hero-top">
        <div class="brand-row">
          <div class="logo">M</div>
          <div>
            <div class="uname">%s</div>
            <div class="usub">اشتراک اختصاصی %s</div>
          </div>
        </div>
        <span class="status-badge">%s</span>
      </div>
      <div class="hero-box">
        <div class="remain-row">
          <span class="remain-label">حجم باقیمانده</span>
          <span class="remain-val">%s</span>
        </div>
        <div class="bar-bg"><div class="bar-fill"></div></div>
        <div class="usage-meta">
          <span>مصرف‌شده: %s از %s</span>
        </div>
      </div>
    </section>

    <section class="card">
      <h3 class="card-title"><span>اتصال سریع به اپلیکیشن</span><span class="badge-soft">۱ کلیک</span></h3>
      <div class="apps-grid">
        <a class="app-btn" href="v2rayng://install-sub?url=%s">
          <div><div class="app-name">V2rayNG</div><div class="app-os">اندروید</div></div><span>↗</span>
        </a>
        <a class="app-btn" href="hiddify://import/%s" style="background:#f0f9ff;border-color:#e0f2fe;color:#0c4a6e;">
          <div><div class="app-name">Hiddify</div><div class="app-os" style="color:#0284c7;">اندروید / آیفون / ویندوز</div></div><span>↗</span>
        </a>
        <a class="app-btn" href="streisand://import/%s" style="background:#ecfdf5;border-color:#d1fae5;color:#064e3b;">
          <div><div class="app-name">Streisand</div><div class="app-os" style="color:#059669;">آیفون / آیپد / مک</div></div><span>↗</span>
        </a>
        <a class="app-btn" href="shadowrocket://add/%s" style="background:#f5f3ff;border-color:#ede9fe;color:#4c1d95;">
          <div><div class="app-name">Shadowrocket</div><div class="app-os" style="color:#7c3aed;">آیفون / آیپد</div></div><span>↗</span>
        </a>
      </div>
      <div class="qr-box">
        <div class="qr-frame">
          <img src="https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=6&data=%s" alt="Sub QR" />
        </div>
        <div class="url-row">
          <input class="url-input" readonly dir="ltr" value="%s" />
          <button class="btn-primary" onclick="copyText('%s', this)">کپی لینک</button>
        </div>
      </div>
    </section>

    %s

    <section class="card">
      <h3 class="card-title"><span>کانفیگ‌های داخل اشتراک</span><span class="badge-soft">%s کانفیگ</span></h3>
      <input id="nodeSearch" class="search-input" type="text" placeholder="فیلتر لوکیشن یا نام کانفیگ..." oninput="filterNodes()" />
      <div id="nodesWrap">%s</div>
    </section>
  </div>

  <div id="qrModal" class="modal-bg" onclick="if(event.target===this)closeQrPopup()">
    <div class="modal-card">
      <div id="qrModalTitle" dir="ltr" style="font-size:12px;font-weight:700;color:#0f172a;margin-bottom:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></div>
      <div class="qr-frame" style="display:inline-block;margin-bottom:14px;">
        <img id="qrModalImg" src="" alt="Config QR" style="width:200px;height:200px;display:block;" />
      </div>
      <button class="btn-primary" style="width:100%%;" onclick="closeQrPopup()">بستن</button>
    </div>
  </div>

  <script>
    function copyText(txt, btn) {
      if (navigator.clipboard) navigator.clipboard.writeText(txt);
      var orig = btn.innerText;
      btn.innerText = 'کپی شد ✓';
      setTimeout(function(){ btn.innerText = orig; }, 1400);
    }
    function openQrPopup(title, uri) {
      document.getElementById('qrModalTitle').innerText = title;
      document.getElementById('qrModalImg').src = 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=6&data=' + encodeURIComponent(uri);
      document.getElementById('qrModal').classList.add('open');
    }
    function closeQrPopup() {
      document.getElementById('qrModal').classList.remove('open');
    }
    function filterNodes() {
      var q = (document.getElementById('nodeSearch').value || '').trim().toLowerCase();
      var rows = document.querySelectorAll('#nodesWrap .node');
      rows.forEach(function(el) {
        el.style.display = (!q || el.innerText.toLowerCase().indexOf(q) !== -1) ? 'flex' : 'none';
      });
    }
  </script>
</body>
</html>`,
		html.EscapeString(user.Username),
		statusBg, statusBorder,
		pct,
		html.EscapeString(user.Username),
		html.EscapeString(subTitle),
		html.EscapeString(statusLabel),
		remainStr,
		formatBytesHuman(user.UsedBytes), limitStr,
		encodedParam,
		escapedURL,
		escapedURL,
		"sub://"+base64.StdEncoding.EncodeToString([]byte(fullSubURL)),
		encodedParam,
		escapedURL,
		escapedURL,
		func() string {
			if panelsHTML.Len() == 0 {
				return ""
			}
			return `<section class="card"><h3 class="card-title"><span>مصرف به تفکیک سرور</span><span style="font-size:10px;color:#94a3b8;font-weight:500;">به‌روزرسانی خودکار</span></h3>` + panelsHTML.String() + `</section>`
		}(),
		toPersianDigits(fmt.Sprintf("%d", len(links))),
		func() string {
			if nodesHTML.Len() == 0 {
				return `<p style="font-size:12px;color:#64748b;text-align:center;">کانفیگی یافت نشد.</p>`
			}
			return nodesHTML.String()
		}(),
	)

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(page))
}
