# VALIDATOR_LIFE // Ethereum Protocol Simulator & Game

A **100% local-only**, browser-based Ethereum Proof-of-Stake protocol game and interactive simulator. Operate an Ethereum validator slot-by-slot across modern **Pectra (`Electra`)** and **Fusaka (`Fulu`)** rules with classic black-and-green hacker terminal craft and plain-English tooltips for complete beginners.

> **New to Ethereum or staring at the screen wondering if it's a rocket ship?**  
> Read the **[Complete Beginner's Starter Guide (`STARTER_GUIDE.md`)](STARTER_GUIDE.md)** — a friendly 5-minute primer explaining the underlying tech, every panel on the screen, and your first 60 seconds of play. *(You can also click **`[★ STARTER GUIDE]`** or press **`G`** anytime inside the game!)*

---

## Option 1: Instant Play in Your Browser (Zero Installs — Safest & Easiest)

Play directly via GitHub Pages (once Pages is enabled in repository settings):
- **URL:** `https://hyperlemur1an.github.io/Validator-Game/`
- **No downloads, no Node.js, no terminal commands.**
- Runs 100% locally inside your browser's built-in security sandbox with a strict Content-Security-Policy (`connect-src 'self'`), **zero external network calls**, and private on-device `localStorage` saving.

---

## Option 2: Offline Local PC Edition (Double-Click Launchers + SQLite)

If you want to run completely offline from your own hard drive with local SQLite persistence (`./data/validator-life.db`):

1. **Install Node.js once** (free, takes 1 minute): download the **LTS** installer from [nodejs.org](https://nodejs.org) if you don't already have it.
2. **Download the game**: click the green **`<> Code`** button on GitHub -> **`Download ZIP`**, then unzip the folder.
3. **Double-click to play**:
   - **Windows:** double-click **`PLAY_WINDOWS.bat`**
   - **Mac:** double-click **`PLAY_MAC.command`** *(if macOS asks for permission on first open: right-click -> **Open**)*
   - **Linux:** run **`./PLAY_LINUX.sh`**

The launcher automatically sets up the game on first run (about 30–60 seconds, once only), starts the private local server on your computer, and **automatically opens your web browser straight into Slot 1**.

When you're done playing, simply close the launcher window. Your progress, mastery badges, and replays stay saved locally on your machine in `./data/validator-life.db`.

---

## For Developers (Command Line)

```bash
git clone https://github.com/hyperlemur1an/Validator-Game.git
cd Validator-Game
npm run play       # Auto-sets up, starts on 127.0.0.1:3000, and opens browser
```

Other scripts:
- `npm run test` — Run Vitest consensus math, persistence & zero-network security audit suite
- `npm run build` — Verify TypeScript + Next.js production build
- `npm run dev` — Run development server strictly bound to `127.0.0.1:3000`

---

## Local-Only & Privacy Guarantees
- **Zero Outbound Internet Traffic While Playing:** No external APIs, no Ethereum RPCs, no remote databases, no Google Fonts, no CDN assets, no analytics, and `NEXT_TELEMETRY_DISABLED=1`.
- **Strict Localhost Binding:** Runs exclusively on `127.0.0.1:3000`.
- **Strict Content-Security-Policy (CSP):** `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self';`.
- **Pure TypeScript Consensus Engine (No Python Required):** All Ethereum consensus math runs locally in `src/engine/` using exact `bigint` Gwei precision (<5ms per turn).
- **Local-First Persistence (Neon-Ready):** Auto-creates `./data/validator-life.db` via Drizzle ORM + `better-sqlite3` (`STORAGE_MODE=local`). A strictly gated dormant Neon Postgres + Neon Auth stub lives in `src/db/adapters/neon-stub.ts`.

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
- `[G]` Beginner Starter Guide (zero-jargon primer & screen tour)
- `[?]` Searchable Ethereum Field Manual
