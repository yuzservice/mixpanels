package service

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"log"
	"net"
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
		return nil, -1 // xray not installed
	}

	results, ok := xrayPingBatch(ctx, xrayBin, items)
	if !ok {
		// If a single malformed outbound broke the full batch, isolate in smaller chunks
		results = make([]CachedConfig, len(items))
		const chunkSize = 10
		anySucceeded := false
		for start := 0; start < len(items); start += chunkSize {
			end := start + chunkSize
			if end > len(items) {
				end = len(items)
			}
			chunkRes, chunkOK := xrayPingBatch(ctx, xrayBin, items[start:end])
			if chunkOK {
				copy(results[start:end], chunkRes)
				anySucceeded = true
				continue
			}
			// Fallback to 1-by-1 inside the failing chunk so 1 bad config never breaks others
			for idx := start; idx < end; idx++ {
				singleRes, singleOK := xrayPingBatch(ctx, xrayBin, items[idx:idx+1])
				if singleOK && len(singleRes) == 1 {
					results[idx] = singleRes[0]
					anySucceeded = true
				} else {
					c := items[idx].Config
					c.LatencyMS = -1
					results[idx] = c
				}
			}
		}
		if !anySucceeded {
			return nil, -1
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

		obCopy := make(map[string]any, len(it.Outbound)+1)
		for k, v := range it.Outbound {
			obCopy[k] = v
		}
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

	runCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()

	var stderrBuf bytes.Buffer
	cmd := exec.CommandContext(runCtx, xrayBin, "run", "-c", tmpPath)
	cmd.Stderr = &stderrBuf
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
		log.Printf("[xray-probe] xray failed to listen on port %d: %s", firstPort, strings.TrimSpace(stderrBuf.String()))
		return nil, false
	}

	results := make([]CachedConfig, len(items))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 8)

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

			cfgItem.LatencyMS = socksHTTP204Ping(runCtx, socksPort, 5*time.Second)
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

func socksHTTP204Ping(ctx context.Context, socksPort int, timeout time.Duration) int {
	dialer := net.Dialer{Timeout: timeout}
	conn, err := dialer.DialContext(ctx, "tcp", fmt.Sprintf("127.0.0.1:%d", socksPort))
	if err != nil {
		return -1
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(timeout))

	// SOCKS5 greeting: no auth
	if _, err := conn.Write([]byte{0x05, 0x01, 0x00}); err != nil {
		return -1
	}
	resp := make([]byte, 2)
	if _, err := conn.Read(resp); err != nil || resp[0] != 0x05 || resp[1] != 0x00 {
		return -1
	}

	// SOCKS5 CONNECT to cp.cloudflare.com:80
	host := "cp.cloudflare.com"
	req := make([]byte, 0, 7+len(host))
	req = append(req, 0x05, 0x01, 0x00, 0x03, byte(len(host)))
	req = append(req, host...)
	portBytes := make([]byte, 2)
	binary.BigEndian.PutUint16(portBytes, 80)
	req = append(req, portBytes...)

	start := time.Now()
	if _, err := conn.Write(req); err != nil {
		return -1
	}
	connResp := make([]byte, 10)
	if _, err := conn.Read(connResp); err != nil || connResp[1] != 0x00 {
		return -1
	}

	httpReq := "GET /generate_204 HTTP/1.1\r\nHost: cp.cloudflare.com\r\nConnection: close\r\n\r\n"
	if _, err := conn.Write([]byte(httpReq)); err != nil {
		return -1
	}
	statusLine, err := bufio.NewReader(conn).ReadString('\n')
	if err != nil || (!strings.Contains(statusLine, "204") && !strings.Contains(statusLine, "200")) {
		return -1
	}
	ms := int(time.Since(start).Milliseconds())
	if ms < 1 {
		ms = 1
	}
	return ms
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
			tlsSet := map[string]any{}
			if v.SNI != "" {
				tlsSet["serverName"] = v.SNI
			}
			if v.Fp != "" {
				tlsSet["fingerprint"] = v.Fp
			}
			stream["security"] = "tls"
			stream["tlsSettings"] = tlsSet
		}
		if netType == "ws" {
			ws := map[string]any{"path": v.Path}
			if v.Host != "" {
				ws["headers"] = map[string]string{"Host": v.Host}
			}
			stream["wsSettings"] = ws
		}
		return map[string]any{
			"protocol": "vmess",
			"settings": map[string]any{
				"vnext": []map[string]any{{
					"address": cfg.Address,
					"port":    cfg.Port,
					"users":   []map[string]any{{"id": v.ID, "alterId": 0, "security": "auto"}},
				}},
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
		stream["security"] = "reality"
		stream["realitySettings"] = map[string]any{
			"serverName":  q.Get("sni"),
			"fingerprint": q.Get("fp"),
			"publicKey":   q.Get("pbk"),
			"shortId":     q.Get("sid"),
			"spiderX":     q.Get("spx"),
		}
	}
	if netType == "ws" {
		ws := map[string]any{"path": q.Get("path")}
		if h := q.Get("host"); h != "" {
			ws["headers"] = map[string]string{"Host": h}
		}
		stream["wsSettings"] = ws
	} else if netType == "grpc" {
		stream["grpcSettings"] = map[string]any{"serviceName": q.Get("serviceName")}
	} else if netType == "xhttp" {
		stream["xhttpSettings"] = map[string]any{"path": q.Get("path"), "mode": q.Get("mode")}
	}

	switch strings.ToLower(u.Scheme) {
	case "vless":
		userMap := map[string]any{
			"id":         u.User.Username(),
			"encryption": q.Get("encryption"),
		}
		if userMap["encryption"] == "" {
			userMap["encryption"] = "none"
		}
		if flow := q.Get("flow"); flow != "" {
			userMap["flow"] = flow
		}
		return map[string]any{
			"protocol": "vless",
			"settings": map[string]any{
				"vnext": []map[string]any{{
					"address": cfg.Address,
					"port":    cfg.Port,
					"users":   []map[string]any{userMap},
				}},
			},
			"streamSettings": stream,
		}
	case "trojan":
		return map[string]any{
			"protocol": "trojan",
			"settings": map[string]any{
				"servers": []map[string]any{{
					"address":  cfg.Address,
					"port":     cfg.Port,
					"password": u.User.Username(),
				}},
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
				"servers": []map[string]any{{
					"address":  cfg.Address,
					"port":     cfg.Port,
					"method":   method,
					"password": pass,
				}},
			},
		}
	}
	_ = strconv.Itoa(0)
	return nil
}
