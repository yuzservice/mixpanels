package service

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
)

type probedItem struct {
	Config   CachedConfig
	Outbound map[string]any
}

// xrayPingAll runs a single temporary Xray-core instance with one SOCKS5 inbound per config
// and measures real end-to-end V2Ray HTTP 204 delay (cp.cloudflare.com/generate_204).
func xrayPingAll(ctx context.Context, items []probedItem) ([]CachedConfig, int) {
	if len(items) == 0 {
		return nil, 0
	}
	xrayBin, err := exec.LookPath("xray")
	if err != nil || xrayBin == "" {
		return nil, -2 // xray not installed
	}

	results, ok := xrayPingBatch(ctx, xrayBin, items)
	if !ok {
		// If a single malformed outbound broke the full batch, isolate in smaller chunks
		results = make([]CachedConfig, len(items))
		const chunkSize = 10
		for start := 0; start < len(items); start += chunkSize {
			end := start + chunkSize
			if end > len(items) {
				end = len(items)
			}
			chunkRes, chunkOK := xrayPingBatch(ctx, xrayBin, items[start:end])
			if chunkOK {
				copy(results[start:end], chunkRes)
				continue
			}
			// Fallback to 1-by-1 inside the failing chunk so 1 bad config never breaks others
			for idx := start; idx < end; idx++ {
				singleRes, singleOK := xrayPingBatch(ctx, xrayBin, items[idx:idx+1])
				if singleOK && len(singleRes) == 1 {
					results[idx] = singleRes[0]
				} else {
					c := items[idx].Config
					c.LatencyMS = -1
					results[idx] = c
				}
			}
		}
	}

	totalMS := 0
	okCount := 0
	for _, r := range results {
		if r.LatencyMS > 0 {
			totalMS += r.LatencyMS
			okCount++
		}
	}
	avg := 0
	if okCount > 0 {
		avg = totalMS / okCount
	}
	return results, avg
}

func xrayPingBatch(ctx context.Context, xrayBin string, items []probedItem) ([]CachedConfig, bool) {
	var inbounds []map[string]any
	var outbounds []map[string]any
	var rules []map[string]any
	ports := make([]int, len(items))

	for i, it := range items {
		if it.Outbound == nil || it.Config.Address == "" || it.Config.Port <= 0 || DynamicRemarkKey(it.Config.Remark) != "" {
			continue
		}
		port, err := freeLocalPort()
		if err != nil {
			continue
		}
		ports[i] = port
		inTag := fmt.Sprintf("in_%d", i)
		outTag := fmt.Sprintf("out_%d", i)

		inbounds = append(inbounds, map[string]any{
			"tag":      inTag,
			"listen":   "127.0.0.1",
			"port":     port,
			"protocol": "socks",
			"settings": map[string]any{"auth": "noauth", "udp": false},
		})

		obCopy := flattenOutboundSettings(it.Outbound)
		obCopy["tag"] = outTag
		outbounds = append(outbounds, obCopy)

		rules = append(rules, map[string]any{
			"type":        "field",
			"inboundTag":  []string{inTag},
			"outboundTag": outTag,
		})
	}

	if len(inbounds) == 0 {
		out := make([]CachedConfig, len(items))
		for i, it := range items {
			c := it.Config
			c.LatencyMS = -1
			out[i] = c
		}
		return out, true
	}

	cfg := map[string]any{
		"log":       map[string]any{"loglevel": "error"},
		"inbounds":  inbounds,
		"outbounds": outbounds,
		"routing": map[string]any{
			"domainStrategy": "AsIs",
			"rules":          rules,
		},
	}

	tmpFile, err := os.CreateTemp("", "mixpanels-xray-*.json")
	if err != nil {
		return nil, false
	}
	tmpPath := tmpFile.Name()
	_ = json.NewEncoder(tmpFile).Encode(cfg)
	_ = tmpFile.Close()
	defer os.Remove(tmpPath)

	runCtx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()

	var outBuf bytes.Buffer
	cmd := exec.CommandContext(runCtx, xrayBin, "run", "-c", tmpPath)
	cmd.Stdout = &outBuf
	cmd.Stderr = &outBuf
	if err := cmd.Start(); err != nil {
		log.Printf("[xray-probe] start failed: %v", err)
		return nil, false
	}
	defer func() {
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		_ = cmd.Wait()
	}()

	// Wait for first SOCKS port to accept connections
	firstPort := 0
	for _, p := range ports {
		if p > 0 {
			firstPort = p
			break
		}
	}
	ready := false
	deadline := time.Now().Add(4 * time.Second)
	for firstPort > 0 && time.Now().Before(deadline) {
		if c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", firstPort), 100*time.Millisecond); err == nil {
			_ = c.Close()
			ready = true
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if !ready {
		log.Printf("[xray-probe] xray failed to listen on port %d: %s", firstPort, strings.TrimSpace(outBuf.String()))
		return nil, false
	}

	results := make([]CachedConfig, len(items))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 6)

	for i, it := range items {
		c := it.Config
		if ports[i] == 0 {
			c.LatencyMS = -1
			results[i] = c
			continue
		}
		wg.Add(1)
		go func(idx, socksPort int, cfgItem CachedConfig) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			cfgItem.LatencyMS = socksHTTP204Ping(runCtx, socksPort, 7*time.Second)
			results[idx] = cfgItem
		}(i, ports[i], c)
	}
	wg.Wait()
	return results, true
}

func freeLocalPort() (int, error) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port, nil
}

func dialSocks5(ctx context.Context, socksPort int, targetHost string, targetPort int, timeout time.Duration) (net.Conn, error) {
	dialer := net.Dialer{Timeout: timeout}
	conn, err := dialer.DialContext(ctx, "tcp", fmt.Sprintf("127.0.0.1:%d", socksPort))
	if err != nil {
		return nil, err
	}
	_ = conn.SetDeadline(time.Now().Add(timeout))

	if _, err := conn.Write([]byte{0x05, 0x01, 0x00}); err != nil {
		_ = conn.Close()
		return nil, err
	}
	resp := make([]byte, 2)
	if _, err := io.ReadFull(conn, resp); err != nil || resp[0] != 0x05 || resp[1] != 0x00 {
		_ = conn.Close()
		return nil, fmt.Errorf("socks5 auth failed")
	}

	req := make([]byte, 0, 7+len(targetHost))
	req = append(req, 0x05, 0x01, 0x00, 0x03, byte(len(targetHost)))
	req = append(req, targetHost...)
	portBytes := make([]byte, 2)
	binary.BigEndian.PutUint16(portBytes, uint16(targetPort))
	req = append(req, portBytes...)

	if _, err := conn.Write(req); err != nil {
		_ = conn.Close()
		return nil, err
	}
	connResp := make([]byte, 10)
	if _, err := io.ReadFull(conn, connResp); err != nil || connResp[1] != 0x00 {
		_ = conn.Close()
		return nil, fmt.Errorf("socks5 connect failed")
	}
	_ = conn.SetDeadline(time.Time{})
	return conn, nil
}

func socksHTTP204Ping(ctx context.Context, socksPort int, timeout time.Duration) int {
	probeURL := func(rawURL string) int {
		u, err := url.Parse(rawURL)
		if err != nil {
			return -1
		}
		host := u.Hostname()
		port := 443
		if u.Scheme == "http" {
			port = 80
		}

		tr := &http.Transport{
			DisableKeepAlives: true,
			TLSClientConfig:   &tls.Config{ServerName: host},
			DialContext: func(dCtx context.Context, _, _ string) (net.Conn, error) {
				return dialSocks5(dCtx, socksPort, host, port, timeout)
			},
		}
		defer tr.CloseIdleConnections()

		client := &http.Client{
			Transport: tr,
			Timeout:   timeout,
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
		if err != nil {
			return -1
		}
		start := time.Now()
		res, err := client.Do(req)
		if err != nil {
			return -1
		}
		_, _ = io.Copy(io.Discard, res.Body)
		_ = res.Body.Close()
		if res.StatusCode != http.StatusNoContent && res.StatusCode != http.StatusOK {
			return -1
		}
		ms := int(time.Since(start).Milliseconds())
		if ms < 1 {
			ms = 1
		}
		return ms
	}

	if ms := probeURL("https://www.gstatic.com/generate_204"); ms > 0 {
		return ms
	}
	return probeURL("https://cp.cloudflare.com/generate_204")
}

func applyTransportSettings(stream map[string]any, netType, host, path, headerType, serviceName, mode, authority string) {
	switch netType {
	case "ws":
		ws := map[string]any{"path": path}
		if host != "" {
			ws["headers"] = map[string]string{"Host": host}
		}
		stream["wsSettings"] = ws
	case "httpupgrade":
		hu := map[string]any{"path": path}
		if host != "" {
			hu["host"] = host
		}
		stream["httpupgradeSettings"] = hu
	case "xhttp", "splithttp":
		xh := map[string]any{"path": path}
		if host != "" {
			xh["host"] = host
		}
		if mode != "" {
			xh["mode"] = mode
		}
		if netType == "splithttp" {
			stream["splithttpSettings"] = xh
		} else {
			stream["xhttpSettings"] = xh
		}
	case "grpc":
		g := map[string]any{"serviceName": serviceName}
		if mode == "multi" {
			g["multiMode"] = true
		}
		if authority != "" {
			g["authority"] = authority
		}
		stream["grpcSettings"] = g
	case "tcp":
		if strings.EqualFold(headerType, "http") {
			reqHeaders := map[string]any{}
			if host != "" {
				reqHeaders["Host"] = strings.Split(host, ",")
			}
			pList := []string{"/"}
			if path != "" {
				pList = strings.Split(path, ",")
			}
			stream["tcpSettings"] = map[string]any{
				"header": map[string]any{
					"type": "http",
					"request": map[string]any{
						"path":    pList,
						"headers": reqHeaders,
					},
				},
			}
		}
	}
}

// flattenOutboundSettings migrates legacy Xray outbound settings (vnext / servers arrays)
// to flat settings required by Xray-core 26.x+.
func flattenOutboundSettings(ob map[string]any) map[string]any {
	out := make(map[string]any, len(ob)+1)
	for k, v := range ob {
		out[k] = v
	}
	settings, ok := out["settings"].(map[string]any)
	if !ok || settings == nil {
		return out
	}
	if vnext, ok := settings["vnext"].([]any); ok && len(vnext) > 0 {
		if first, ok := vnext[0].(map[string]any); ok {
			flat := map[string]any{
				"address": first["address"],
				"port":    first["port"],
			}
			if users, ok := first["users"].([]any); ok && len(users) > 0 {
				if u0, ok := users[0].(map[string]any); ok {
					for uk, uv := range u0 {
						if uk != "alterId" {
							flat[uk] = uv
						}
					}
				}
			}
			out["settings"] = flat
		}
	} else if servers, ok := settings["servers"].([]any); ok && len(servers) > 0 {
		if first, ok := servers[0].(map[string]any); ok {
			flat := make(map[string]any, len(first))
			for sk, sv := range first {
				flat[sk] = sv
			}
			out["settings"] = flat
		}
	}
	return out
}

func buildURIOutbound(line string, cfg CachedConfig) map[string]any {
	if strings.HasPrefix(line, "vmess://") {
		b64 := strings.TrimPrefix(line, "vmess://")
		decoded, err := decodeBase64Any(b64)
		if err != nil {
			return nil
		}
		var v struct {
			Add  string `json:"add"`
			Port any    `json:"port"`
			ID   string `json:"id"`
			Aid  any    `json:"aid"`
			Net  string `json:"net"`
			Type string `json:"type"`
			Host string `json:"host"`
			Path string `json:"path"`
			TLS  string `json:"tls"`
			SNI  string `json:"sni"`
			Fp   string `json:"fp"`
			Alpn string `json:"alpn"`
			Scy  string `json:"scy"`
		}
		if json.Unmarshal(decoded, &v) != nil || v.Add == "" || v.ID == "" {
			return nil
		}
		netType := v.Net
		if netType == "" {
			netType = "tcp"
		}
		stream := map[string]any{"network": netType}
		if v.TLS == "tls" {
			tlsSet := map[string]any{"allowInsecure": true}
			if v.SNI != "" {
				tlsSet["serverName"] = v.SNI
			} else if v.Host != "" {
				tlsSet["serverName"] = v.Host
			}
			if v.Fp != "" {
				tlsSet["fingerprint"] = v.Fp
			}
			if v.Alpn != "" {
				tlsSet["alpn"] = strings.Split(v.Alpn, ",")
			}
			stream["security"] = "tls"
			stream["tlsSettings"] = tlsSet
		}
		applyTransportSettings(stream, netType, v.Host, v.Path, v.Type, v.Path, v.Type, "")
		sec := v.Scy
		if sec == "" {
			sec = "auto"
		}
		return map[string]any{
			"protocol": "vmess",
			"settings": map[string]any{
				"address":  cfg.Address,
				"port":     cfg.Port,
				"id":       v.ID,
				"security": sec,
			},
			"streamSettings": stream,
		}
	}

	u, err := url.Parse(line)
	if err != nil {
		return nil
	}
	q := u.Query()
	netType := q.Get("type")
	if netType == "" {
		netType = "tcp"
	}
	security := q.Get("security")
	stream := map[string]any{"network": netType}
	if security == "tls" {
		tlsSet := map[string]any{}
		if sni := q.Get("sni"); sni != "" {
			tlsSet["serverName"] = sni
		}
		if fp := q.Get("fp"); fp != "" {
			tlsSet["fingerprint"] = fp
		}
		if alpn := q.Get("alpn"); alpn != "" {
			tlsSet["alpn"] = strings.Split(alpn, ",")
		}
		if q.Get("allowInsecure") == "1" || strings.EqualFold(q.Get("allowInsecure"), "true") {
			tlsSet["allowInsecure"] = true
		}
		stream["security"] = "tls"
		stream["tlsSettings"] = tlsSet
	} else if security == "reality" {
		if q.Get("pbk") == "" {
			return nil
		}
		fp := q.Get("fp")
		if fp == "" {
			fp = "chrome"
		}
		stream["security"] = "reality"
		stream["realitySettings"] = map[string]any{
			"serverName":  q.Get("sni"),
			"fingerprint": fp,
			"publicKey":   q.Get("pbk"),
			"shortId":     q.Get("sid"),
			"spiderX":     q.Get("spx"),
		}
	}
	applyTransportSettings(stream, netType, q.Get("host"), q.Get("path"), q.Get("headerType"), q.Get("serviceName"), q.Get("mode"), q.Get("authority"))

	switch strings.ToLower(u.Scheme) {
	case "vless":
		enc := q.Get("encryption")
		if enc == "" {
			enc = "none"
		}
		settingsMap := map[string]any{
			"address":    cfg.Address,
			"port":       cfg.Port,
			"id":         u.User.Username(),
			"encryption": enc,
		}
		if flow := q.Get("flow"); flow != "" {
			settingsMap["flow"] = flow
		}
		return map[string]any{
			"protocol":       "vless",
			"settings":       settingsMap,
			"streamSettings": stream,
		}
	case "trojan":
		return map[string]any{
			"protocol": "trojan",
			"settings": map[string]any{
				"address":  cfg.Address,
				"port":     cfg.Port,
				"password": u.User.Username(),
			},
			"streamSettings": stream,
		}
	case "ss":
		method, pass := "", ""
		if u.User != nil {
			if decoded, err := decodeBase64Any(u.User.Username()); err == nil {
				parts := strings.SplitN(string(decoded), ":", 2)
				if len(parts) == 2 {
					method, pass = parts[0], parts[1]
				}
			} else if p, ok := u.User.Password(); ok {
				method, pass = u.User.Username(), p
			}
		}
		if method == "" {
			return nil
		}
		return map[string]any{
			"protocol": "shadowsocks",
			"settings": map[string]any{
				"address":  cfg.Address,
				"port":     cfg.Port,
				"method":   method,
				"password": pass,
			},
		}
	}
	_ = strconv.Itoa(0)
	return nil
}
