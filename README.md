# VALIDATOR_LIFE // Ethereum Protocol Simulator & Game

A **100% local-only**, browser-based Ethereum Proof-of-Stake protocol game and interactive simulator built in Next.js + TypeScript. Operate an Ethereum validator slot-by-slot across modern **Pectra (`Electra`)** and **Fusaka (`Fulu`)** protocol rules with classic phosphor-green-on-black CRT hacker terminal craft and plain-English beginner tooltips everywhere.

## Non-Negotiable Local-Only Guarantees
- **Zero Outbound Internet Traffic:** No external APIs, no Ethereum RPCs, no remote databases, no Google Fonts, no CDN assets, no analytics, and `NEXT_TELEMETRY_DISABLED=1`.
- **Strict Localhost Binding:** Dev and preview servers bind exclusively to `127.0.0.1:3000`.
- **Strict Content-Security-Policy (CSP):** `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self';`.
- **Pure TypeScript Engine (No Python Required):** All consensus math runs locally in `src/engine/` using exact `bigint` Gwei precision (<5ms per turn).
- **Local-First Persistence (Neon-Ready):** Automatically creates `./data/validator-life.db` via Drizzle ORM + `better-sqlite3` (`STORAGE_MODE=local`). A strictly gated dormant Neon Postgres + Neon Auth stub lives in `src/db/adapters/neon-stub.ts`.

## Quick Start

```bash
npm install
npm run test       # Run Vitest consensus math, persistence & security audit suite
npm run build      # Verify TypeScript + Next.js production build
npm run dev        # Launch strictly on http://127.0.0.1:3000
```

## Game Modes
1. **Guided Campaign (8 Progressive Chapters):**
   - `01 // GENESIS BOOT` — Slots, epochs, source/target/head attestations, finality, first proposal
   - `02 // THE 4-SECOND CLIFF` — LMD-GHOST fork choice, Proposer Boost, and 1-slot reorgs
   - `03 // THE MEV TEMPTATION` — Local block building vs MEV-Boost timing games
   - `04 // SYNC COMMITTEE SPOTLIGHT` — Per-slot sync rewards/penalties + NVMe disk pruning
   - `05 // THE BACKUP TRAP (SLASHING 101)` — Safe failover with `slashing_protection.db` vs hot-backup double-signing
   - `06 // SUPERMAJORITY BUG & THE LEAK` — Client diversity & quadratic Inactivity Leak finality recovery
   - `07 // PECTRA COMPOUNDING` — EIP-7251 `0x01 -> 0x02` upgrade, consolidation, `-0.25 / +1.25 ETH` hysteresis
   - `08 // FUSAKA PEERDAS CRISIS` — EIP-7594 128-column custody & rejecting data-withholding blocks
2. **Endless Operator (Ironman):** Manage a fleet of 1–5 validators indefinitely with local Net Yield & Protocol Health leaderboard.
3. **Attack & Slashing Lab (Sandbox):** Zero guardrails — inject Double Proposals, Double Votes, Surround Votes, slide Correlated Slashing (`1%–35%`), adjust Offline Peers %, Latency, Missing PeerDAS Columns, and Fast-Forward Exit Queues.

## Keyboard Shortcuts
- `[SPACE]` Auto-Pilot Play / Pause
- `[N]` Step +1 Slot
- `[1]..[4]` Select Tactical Decision Choice
- `[O]` Skip Duty / Stand Down
- `[M]` Node Ops (Client Diversity, Pectra EIP-7251/7002, Maintenance)
- `[T]` Toggle `"UNDER THE HOOD [SPEC MATH]"` Drawer
- `[R]` Saved Replays, Local Profiles & Leaderboard
- `[?]` Searchable Ethereum Field Manual
