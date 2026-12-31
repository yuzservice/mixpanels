FROM golang:1.24-alpine AS builder

WORKDIR /app
ENV GOPROXY=https://proxy.golang.org,https://goproxy.io,direct
RUN apk add --no-cache git ca-certificates

COPY go.mod go.sum* ./
RUN --mount=type=cache,target=/go/pkg/mod \
    go mod download || true

COPY . .
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    (GOPROXY=off CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /mixpanels-server ./cmd/server || (go mod tidy && CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /mixpanels-server ./cmd/server))

FROM alpine:3.21
WORKDIR /app
RUN apk add --no-cache ca-certificates tzdata curl unzip postgresql16-client && \
    ARCH=$(uname -m) && \
    if [ "$ARCH" = "aarch64" ]; then XRAY_ARCH="arm64-v8a"; else XRAY_ARCH="64"; fi && \
    curl -fsSL -o /tmp/xray.zip "https://github.com/XTLS/Xray-core/releases/latest/download/Xray-linux-${XRAY_ARCH}.zip" && \
    unzip -o /tmp/xray.zip xray -d /usr/local/bin/ && \
    chmod +x /usr/local/bin/xray && \
    rm -f /tmp/xray.zip
COPY --from=builder /mixpanels-server /app/mixpanels-server

EXPOSE 8080
ENTRYPOINT ["/app/mixpanels-server"]
