# SubMix

**B2B VPN Marketplace & Multi-Panel Unified Subscription Engine**

SubMix connects VPN Suppliers (`3x-ui`, `Marzban`, `PasarGuard`) with Resellers, providing concurrent multi-panel user creation, real-time traffic aggregation, pay-as-you-go wallet billing, and a single unified subscription link (`/sub/{token}`).

## Quick Start (Local MacBook / Docker)

```bash
cp .env.example .env
docker compose up -d --build
```

- **Dashboard:** http://localhost:3000
- **API Health:** http://localhost:8080/api/health

## Ubuntu 24.04 One-Command Install

```bash
curl -sSL https://raw.githubusercontent.com/<YOUR_GITHUB_USER>/submix/main/install.sh | sudo bash
```

Update anytime with:
```bash
submix update
```

See [HANDOFF.md](./HANDOFF.md) for full architecture, business rules, and developer documentation.
