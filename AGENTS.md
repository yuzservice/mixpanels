# Agent Instructions for SubMix

Before making any architectural, database, or API changes:
1. Read `HANDOFF.md` in the repository root completely. It contains all locked-in business rules, multi-panel sync semantics, panel adapter quirks (`3x-ui`, `Marzban`, `PasarGuard`), and security invariants.
2. Always preserve **SubMix as the Source of Truth** for user limits and billing.
3. Never store panel credentials unencrypted—always use `internal/crypto` (AES-256-GCM).
4. Never update wallet balances without an atomic `wallet_ledger` entry inside a DB transaction.
5. Update `HANDOFF.md` (Section 5: Changelog & Current Status) after completing any feature or schema change.
