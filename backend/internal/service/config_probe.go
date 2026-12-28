package service

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type CachedConfig struct {
	Remark    string `json:"remark"`
	Protocol  string `json:"protocol"`
	Address   string `json:"address"`
	Port      int    `json:"port"`
	LatencyMS int    `json:"latency_ms"`
}

// ParseAndPingConfigs extracts individual VPN configs from raw subscription links/JSON
// and measures real V2Ray HTTP 204 delay via Xray-core (with TCP fallback if xray binary is unavailable).
func ParseAndPingConfigs(ctx context.Context, rawLinks []string) ([]CachedConfig, int) {
	var items []probedItem
	for _, raw := range rawLinks {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "[") || strings.HasPrefix(line, "{") {
			items = append(items, parseXrayJSONItems(line)...)
			continue
		}
		if cfg, ok := parseURIConfig(line); ok {
			items = append(items, probedItem{
				Config:   cfg,
				Outbound: buildURIOutbound(line, cfg),
			})
		}
	}

	if len(items) == 0 {
		return nil, 0
	}

	if res, avg := xrayPingAll(ctx, items); avg != -2 && res != nil {
		return res, avg
	}

	parsed := make([]CachedConfig, len(items))
	for i, it := range items {
		parsed[i] = it.Config
	}

	// Fallback if xray binary is missing outside Docker
	type target struct {
		host string
		port int
	}
	uniqueTargets := make(map[string]target)
	for _, c := range parsed {
		if c.Address != "" && c.Port > 0 {
			key := net.JoinHostPort(c.Address, strconv.Itoa(c.Port))
			uniqueTargets[key] = target{host: c.Address, port: c.Port}
		}
	}

	latencies := make(map[string]int, len(uniqueTargets))
	var mu sync.Mutex
	var wg sync.WaitGroup
	sem := make(chan struct{}, 10)

	for key := range uniqueTargets {
		wg.Add(1)
		go func(addr string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			ms := tcpPing(ctx, addr, 2500*time.Millisecond)
			mu.Lock()
			latencies[addr] = ms
			mu.Unlock()
		}(key)
	}
	wg.Wait()

	totalMS := 0
	reachableCount := 0
	for i := range parsed {
		if parsed[i].Address != "" && parsed[i].Port > 0 {
			key := net.JoinHostPort(parsed[i].Address, strconv.Itoa(parsed[i].Port))
			if ms, ok := latencies[key]; ok {
				parsed[i].LatencyMS = ms
				if ms > 0 {
					totalMS += ms
					reachableCount++
				}
			}
		} else {
			parsed[i].LatencyMS = -1
		}
	}

	avgMS := 0
	if reachableCount > 0 {
		avgMS = totalMS / reachableCount
	}
	return parsed, avgMS
}

func tcpPing(ctx context.Context, addr string, timeout time.Duration) int {
	dialer := net.Dialer{Timeout: timeout}
	start := time.Now()
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return -1
	}
	_ = conn.Close()
	ms := int(time.Since(start).Milliseconds())
	if ms < 1 {
		ms = 1
	}
	return ms
}

type xrayOutbound struct {
	Protocol string `json:"protocol"`
	Tag      string `json:"tag"`
	Settings struct {
		Vnext []struct {
			Address string `json:"address"`
			Port    int    `json:"port"`
		} `json:"vnext"`
		Servers []struct {
			Address string `json:"address"`
			Port    int    `json:"port"`
		} `json:"servers"`
	} `json:"settings"`
}

type xrayProfile struct {
	Remarks   string         `json:"remarks"`
	Outbounds []xrayOutbound `json:"outbounds"`
}

func parseXrayJSONItems(raw string) []probedItem {
	var rawProfiles []json.RawMessage
	if strings.HasPrefix(raw, "[") {
		if err := json.Unmarshal([]byte(raw), &rawProfiles); err != nil {
			return nil
		}
	} else {
		rawProfiles = append(rawProfiles, json.RawMessage(raw))
	}

	var out []probedItem
	for _, rp := range rawProfiles {
		var prof struct {
			Remarks   string            `json:"remarks"`
			Outbounds []json.RawMessage `json:"outbounds"`
		}
		if json.Unmarshal(rp, &prof) != nil {
			continue
		}
		remark := strings.TrimSpace(prof.Remarks)
		for _, obRaw := range prof.Outbounds {
			var obMeta xrayOutbound
			if json.Unmarshal(obRaw, &obMeta) != nil {
				continue
			}
			if obMeta.Protocol == "freedom" || obMeta.Protocol == "blackhole" || obMeta.Protocol == "dns" {
				continue
			}
			var obMap map[string]any
			if json.Unmarshal(obRaw, &obMap) != nil {
				continue
			}
			addr, port := "", 0
			if len(obMeta.Settings.Vnext) > 0 {
				addr = obMeta.Settings.Vnext[0].Address
				port = obMeta.Settings.Vnext[0].Port
			} else if len(obMeta.Settings.Servers) > 0 {
				addr = obMeta.Settings.Servers[0].Address
				port = obMeta.Settings.Servers[0].Port
			}
			if remark == "" {
				remark = addr
			}
			out = append(out, probedItem{
				Config: CachedConfig{
					Remark:   remark,
					Protocol: obMeta.Protocol,
					Address:  addr,
					Port:     port,
				},
				Outbound: obMap,
			})
			break
		}
	}
	return out
}

func parseXrayJSONConfigs(raw string) []CachedConfig {
	var profiles []xrayProfile
	if strings.HasPrefix(raw, "[") {
		if err := json.Unmarshal([]byte(raw), &profiles); err != nil {
			return nil
		}
	} else {
		var single xrayProfile
		if err := json.Unmarshal([]byte(raw), &single); err != nil {
			return nil
		}
		profiles = append(profiles, single)
	}

	var out []CachedConfig
	for _, prof := range profiles {
		remark := strings.TrimSpace(prof.Remarks)
		var chosen *xrayOutbound
		for i := range prof.Outbounds {
			ob := &prof.Outbounds[i]
			if ob.Protocol == "freedom" || ob.Protocol == "blackhole" || ob.Protocol == "dns" {
				continue
			}
			chosen = ob
			break
		}
		if chosen == nil {
			continue
		}
		addr, port := "", 0
		if len(chosen.Settings.Vnext) > 0 {
			addr = chosen.Settings.Vnext[0].Address
			port = chosen.Settings.Vnext[0].Port
		} else if len(chosen.Settings.Servers) > 0 {
			addr = chosen.Settings.Servers[0].Address
			port = chosen.Settings.Servers[0].Port
		}
		if remark == "" {
			remark = addr
		}
		out = append(out, CachedConfig{
			Remark:   remark,
			Protocol: chosen.Protocol,
			Address:  addr,
			Port:     port,
		})
	}
	return out
}

func parseURIConfig(line string) (CachedConfig, bool) {
	if strings.HasPrefix(line, "vmess://") {
		b64 := strings.TrimPrefix(line, "vmess://")
		decoded, err := decodeBase64Any(b64)
		if err != nil {
			return CachedConfig{}, false
		}
		var v struct {
			Add  string `json:"add"`
			Port any    `json:"port"`
			PS   string `json:"ps"`
		}
		if json.Unmarshal(decoded, &v) != nil || v.Add == "" {
			return CachedConfig{}, false
		}
		port := 0
		switch p := v.Port.(type) {
		case float64:
			port = int(p)
		case string:
			port, _ = strconv.Atoi(p)
		}
		remark := strings.TrimSpace(v.PS)
		if remark == "" {
			remark = v.Add
		}
		return CachedConfig{Remark: remark, Protocol: "vmess", Address: v.Add, Port: port}, true
	}

	u, err := url.Parse(line)
	if err != nil || u.Scheme == "" {
		return CachedConfig{}, false
	}
	remark, _ := url.QueryUnescape(u.Fragment)
	remark = strings.TrimSpace(remark)
	host := u.Hostname()
	port, _ := strconv.Atoi(u.Port())

	// Handle ss://base64#remark where host/port is inside base64
	if u.Scheme == "ss" && host == "" && u.User != nil {
		if decoded, err := decodeBase64Any(u.User.Username()); err == nil {
			parts := strings.SplitN(string(decoded), "@", 2)
			if len(parts) == 2 {
				if h, pStr, err := net.SplitHostPort(parts[1]); err == nil {
					host = h
					port, _ = strconv.Atoi(pStr)
				}
			}
		}
	}

	if host == "" {
		return CachedConfig{}, false
	}
	if remark == "" {
		remark = host
	}
	return CachedConfig{
		Remark:   remark,
		Protocol: strings.ToLower(u.Scheme),
		Address:  host,
		Port:     port,
	}, true
}

func decodeBase64Any(s string) ([]byte, error) {
	s = strings.TrimSpace(s)
	if b, err := base64.StdEncoding.DecodeString(s); err == nil {
		return b, nil
	}
	if b, err := base64.RawStdEncoding.DecodeString(s); err == nil {
		return b, nil
	}
	return base64.RawURLEncoding.DecodeString(s)
}

type HostOverride struct {
	CustomRemark string
	IsEnabled    bool
	SortOrder    int
	UpdatedAt    time.Time
}

type PanelLinkItem struct {
	PanelID   string
	PanelCode string
	RawLink   string
}

// ApplyHostOverrides filters, renames (supporting {USERNAME}, {DATA_LEFT}, {DAYS_LEFT}),
// and sorts subscription configs according to the reseller's host overrides.
// DynamicRemarkKey normalizes dynamic panel info remarks (username, traffic, days, version)
// so disabling e.g. "👤 reza_a8fb · v4.1.5" or "☘️ 49.96 GB · 🗓️ 30" keeps matching
// across all users and as remaining traffic/days change.
func DynamicRemarkKey(remark string) string {
	r := strings.TrimSpace(remark)
	if r == "" {
		return ""
	}
	// Pattern 1: "👤 <username> · v<version>" or "👤 <username> ⚡ <GB>"
	if strings.HasPrefix(r, "👤") && (strings.Contains(r, "·") || strings.Contains(r, "⚡")) {
		return "info:user_header"
	}
	// Pattern 2: "☘️ <num> GB · 🗓️ <num>" (or MB/TB/KB/Unlimited)
	if strings.Contains(r, "🗓") || (strings.HasPrefix(r, "☘") && strings.Contains(r, "·")) {
		return "info:traffic_days"
	}
	// Pattern 3: "✅ <username> |🆚V10-5🔋<GB>|⌛️<days>"
	if strings.HasPrefix(r, "✅") && (strings.Contains(r, "🔋") || strings.Contains(r, "⌛")) {
		return "info:check_status_bar"
	}
	return ""
}

func isUsernameSuffix(suf string) bool {
	if len(suf) < 4 || strings.ContainsAny(suf, " \t") {
		return false
	}
	if strings.Contains(suf, "_") || strings.HasPrefix(strings.ToLower(suf), "mxp") {
		return true
	}
	digits := 0
	for _, ch := range suf {
		if ch >= '0' && ch <= '9' {
			digits++
		}
	}
	return digits >= 3
}

// BuildHiddenConfigMatcher builds a predicate that matches exact hidden remarks
// as well as any dynamic info-line remark sharing the same DynamicRemarkKey.
func BuildHiddenConfigMatcher(hiddenList []string) func(string) bool {
	exact := make(map[string]bool, len(hiddenList))
	dyn := make(map[string]bool)
	prefixes := make(map[string]bool)
	for _, rm := range hiddenList {
		t := strings.TrimSpace(rm)
		if t == "" {
			continue
		}
		exact[t] = true
		if dk := DynamicRemarkKey(t); dk != "" {
			dyn[dk] = true
		} else if dash := strings.LastIndex(t, "-"); dash > 0 {
			suf := t[dash+1:]
			if isUsernameSuffix(suf) {
				prefixes[t[:dash]] = true
			}
		}
	}
	return func(remark string) bool {
		t := strings.TrimSpace(remark)
		if t == "" {
			return false
		}
		if exact[t] {
			return true
		}
		if dk := DynamicRemarkKey(t); dk != "" && dyn[dk] {
			return true
		}
		if dash := strings.LastIndex(t, "-"); dash > 0 {
			suf := t[dash+1:]
			if isUsernameSuffix(suf) && prefixes[t[:dash]] {
				return true
			}
		}
		return false
	}
}

// FilterRawLinksByConfigFilters keeps only raw subscription links whose remark matches
// the panel group's config_filters[panel_id] list (when non-empty). Panels omitted or
// having an empty list keep all links.
func FilterRawLinksByConfigFilters(items []PanelLinkItem, filters map[string][]string) []PanelLinkItem {
	return filterRawLinksByMap(items, filters, true)
}

// FilterOutHiddenLinks removes any raw subscription links whose remark matches
// the panel's hidden_configs list (for both JSON profiles and URI links).
func FilterOutHiddenLinks(items []PanelLinkItem, hiddenByPanel map[string][]string) []PanelLinkItem {
	return filterRawLinksByMap(items, hiddenByPanel, false)
}

func extractRawURIRemark(line string) string {
	if idx := strings.Index(line, "#"); idx != -1 {
		frag := strings.TrimSpace(line[idx+1:])
		if dec, err := url.QueryUnescape(frag); err == nil {
			return strings.TrimSpace(dec)
		}
		if dec, err := url.PathUnescape(frag); err == nil {
			return strings.TrimSpace(dec)
		}
		return frag
	}
	return ""
}

func filterRawLinksByMap(items []PanelLinkItem, listByPanel map[string][]string, keepOnMatch bool) []PanelLinkItem {
	if len(listByPanel) == 0 {
		return items
	}
	matchers := make(map[string]func(string) bool)
	for pid, remarks := range listByPanel {
		if len(remarks) > 0 {
			matchers[pid] = BuildHiddenConfigMatcher(remarks)
		}
	}
	if len(matchers) == 0 {
		return items
	}

	out := make([]PanelLinkItem, 0, len(items))
	for _, it := range items {
		matchFn, hasFilter := matchers[it.PanelID]
		if !hasFilter {
			out = append(out, it)
			continue
		}
		line := strings.TrimSpace(it.RawLink)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "[") || strings.HasPrefix(line, "{") {
			var profiles []map[string]any
			if strings.HasPrefix(line, "[") {
				if json.Unmarshal([]byte(line), &profiles) != nil {
					continue
				}
			} else {
				var single map[string]any
				if json.Unmarshal([]byte(line), &single) != nil {
					continue
				}
				profiles = append(profiles, single)
			}
			var kept []map[string]any
			for _, prof := range profiles {
				rm, _ := prof["remarks"].(string)
				if matchFn(rm) == keepOnMatch {
					kept = append(kept, prof)
				}
			}
			if len(kept) > 0 {
				if b, err := json.Marshal(kept); err == nil {
					out = append(out, PanelLinkItem{PanelID: it.PanelID, RawLink: string(b)})
				}
			}
			continue
		}
		if cfg, ok := parseURIConfig(line); ok {
			if matchFn(cfg.Remark) == keepOnMatch {
				out = append(out, it)
			}
		} else if rm := extractRawURIRemark(line); rm != "" {
			if matchFn(rm) == keepOnMatch {
				out = append(out, it)
			}
		} else if !keepOnMatch {
			out = append(out, it)
		}
	}
	return out
}

// ResolveResellerProfitRate resolves the effective markup rate for a panel:
// 1) specific panel override ("panel:<id>"), 2) group baseRate.
func ResolveResellerProfitRate(baseRate float64, overrides map[string]float64, panelID string) float64 {
	if len(overrides) > 0 {
		if v, ok := overrides["panel:"+panelID]; ok && v >= 0 {
			return v
		}
	}
	return baseRate
}

func ApplyHostOverrides(items []PanelLinkItem, overrides map[string]HostOverride, username, dataLeft, daysLeft string) []string {
	// Build secondary lookup for dynamic info lines per panel (applies both enabled/disabled and sort_order)
	// and prefix lookup for 3x-ui per-user remarks (e.g. "🇩🇪 المان-MIXuser_2128_0933" -> prefix "🇩🇪 المان").
	dynamicByKey := make(map[string]HostOverride)
	prefixByKey := make(map[string]HostOverride)
	for k, ov := range overrides {
		parts := strings.SplitN(k, "|", 2)
		if len(parts) != 2 {
			continue
		}
		if dk := DynamicRemarkKey(parts[1]); dk != "" {
			fullKey := parts[0] + "|" + dk
			prev, exists := dynamicByKey[fullKey]
			// Prefer the lowest sort_order if multiple historical rows exist
			if !exists || ov.SortOrder < prev.SortOrder {
				dynamicByKey[fullKey] = ov
			}
		} else if dashIdx := strings.LastIndex(parts[1], "-"); dashIdx > 0 {
			suffix := parts[1][dashIdx+1:]
			if len(suffix) >= 3 && !strings.ContainsAny(suffix, " \t") {
				prefKey := parts[0] + "|" + parts[1][:dashIdx]
				prev, exists := prefixByKey[prefKey]
				if !exists || ov.UpdatedAt.After(prev.UpdatedAt) {
					prefixByKey[prefKey] = ov
				}
			}
		}
	}
	lookupOverride := func(panelID, remark string) (HostOverride, bool, bool) {
		if ov, ok := overrides[panelID+"|"+remark]; ok {
			return ov, true, false
		}
		if dk := DynamicRemarkKey(remark); dk != "" {
			if ov, ok := dynamicByKey[panelID+"|"+dk]; ok {
				return ov, true, true
			}
		}
		if username != "" && strings.HasSuffix(remark, "-"+username) {
			prefix := strings.TrimSuffix(remark, "-"+username)
			if ov, ok := prefixByKey[panelID+"|"+prefix]; ok {
				return ov, true, false
			}
		}
		return HostOverride{}, false, false
	}

	type outItem struct {
		text  string
		order int
		idx   int
	}
	replaceVars := func(s string) string {
		r := strings.NewReplacer(
			"{USERNAME}", username,
			"{DATA_LEFT}", dataLeft,
			"{DAYS_LEFT}", daysLeft,
		)
		return r.Replace(s)
	}
	withSupplierCode := func(remark, code string) string {
		c := strings.TrimSpace(code)
		if c == "" {
			return remark
		}
		prefix := "[" + c + "]"
		if strings.HasPrefix(strings.TrimSpace(remark), prefix) {
			return remark
		}
		return prefix + " " + remark
	}

	var results []outItem
	seq := 0
	for _, it := range items {
		line := strings.TrimSpace(it.RawLink)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "[") || strings.HasPrefix(line, "{") {
			var profiles []map[string]any
			if strings.HasPrefix(line, "[") {
				if json.Unmarshal([]byte(line), &profiles) != nil {
					results = append(results, outItem{text: line, order: 100000 + seq, idx: seq})
					seq++
					continue
				}
			} else {
				var single map[string]any
				if json.Unmarshal([]byte(line), &single) != nil {
					results = append(results, outItem{text: line, order: 100000 + seq, idx: seq})
					seq++
					continue
				}
				profiles = append(profiles, single)
			}
			for _, prof := range profiles {
				origRemark, _ := prof["remarks"].(string)
				origRemark = strings.TrimSpace(origRemark)
				order := 100000 + seq
				isDyn := false
				if ov, ok, dyn := lookupOverride(it.PanelID, origRemark); ok {
					isDyn = dyn
					if !ov.IsEnabled {
						seq++
						continue
					}
					if !isDyn {
						prof["remarks"] = withSupplierCode(replaceVars(ov.CustomRemark), it.PanelCode)
					}
					order = ov.SortOrder
				} else if it.PanelCode != "" && DynamicRemarkKey(origRemark) == "" {
					prof["remarks"] = withSupplierCode(origRemark, it.PanelCode)
				}
				if b, err := json.Marshal(prof); err == nil {
					results = append(results, outItem{text: string(b), order: order, idx: seq})
				}
				seq++
			}
			continue
		}

		// URI links: vless://, trojan://, ss://, vmess://
		if cfg, ok := parseURIConfig(line); ok {
			order := 100000 + seq
			if ov, hasOv, isDyn := lookupOverride(it.PanelID, cfg.Remark); hasOv {
				if !ov.IsEnabled {
					seq++
					continue
				}
				if !isDyn {
					newRemark := withSupplierCode(replaceVars(ov.CustomRemark), it.PanelCode)
					line = rewriteURIRemark(line, newRemark)
				}
				order = ov.SortOrder
			} else if it.PanelCode != "" && DynamicRemarkKey(cfg.Remark) == "" {
				line = rewriteURIRemark(line, withSupplierCode(cfg.Remark, it.PanelCode))
			}
			results = append(results, outItem{text: line, order: order, idx: seq})
			seq++
			continue
		}

		results = append(results, outItem{text: line, order: 100000 + seq, idx: seq})
		seq++
	}

	sort.SliceStable(results, func(i, j int) bool {
		if results[i].order != results[j].order {
			return results[i].order < results[j].order
		}
		return results[i].idx < results[j].idx
	})

	out := make([]string, len(results))
	for i, r := range results {
		out[i] = r.text
	}
	return out
}

func rewriteURIRemark(line, newRemark string) string {
	if strings.HasPrefix(line, "vmess://") {
		b64 := strings.TrimPrefix(line, "vmess://")
		decoded, err := decodeBase64Any(b64)
		if err != nil {
			return line
		}
		var m map[string]any
		if json.Unmarshal(decoded, &m) != nil {
			return line
		}
		m["ps"] = newRemark
		b, err := json.Marshal(m)
		if err != nil {
			return line
		}
		return "vmess://" + base64.StdEncoding.EncodeToString(b)
	}
	if idx := strings.Index(line, "#"); idx != -1 {
		return line[:idx] + "#" + url.PathEscape(newRemark)
	}
	return line + "#" + url.PathEscape(newRemark)
}
