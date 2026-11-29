/**
 * Comprehensive Plain-English Ethereum Protocol Glossary & Field Manual Dictionary
 * Every single entry includes:
 *  - whatItIs: 1-2 simple sentences, zero jargon
 *  - analogy: everyday real-world comparison
 *  - gameplayImpact: concrete operational advice for Validator Life
 */

export type GlossaryLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';

export interface GlossaryTerm {
  id: string;
  title: string;
  shortLabel: string;
  level: GlossaryLevel;
  whatItIs: string;
  analogy: string;
  gameplayImpact: string;
  specRef: string;
  relatedTerms: string[];
}

export const GLOSSARY_TERMS: Record<string, GlossaryTerm> = {
  slot: {
    id: 'slot',
    title: 'Slot (12 Seconds)',
    shortLabel: 'SLOT',
    level: 'BEGINNER',
    whatItIs:
      'A 12-second heartbeat of Ethereum. In every slot, one randomly selected validator gets a chance to propose a single new block, and committees vote on it.',
    analogy:
      'Like a 12-second metronome beat in an orchestra — one soloist plays a note (block) and the rest of the section confirms they heard it.',
    gameplayImpact:
      'Blocks must arrive before the 4.0-second mark inside each 12s slot to win Proposer Boost and avoid being orphaned.',
    specRef: 'SECONDS_PER_SLOT = 12',
    relatedTerms: ['epoch', 'proposer_boost', 'attestation'],
  },
  epoch: {
    id: 'epoch',
    title: 'Epoch (8 Minimal / 32 Mainnet Slots)',
    shortLabel: 'EPOCH',
    level: 'BEGINNER',
    whatItIs:
      'A bundle of consecutive slots after which Ethereum settles attestation rewards, updates effective balances, and checks Casper FFG finality checkpoints.',
    analogy:
      'Like a pay period at work: you do tasks every day (slots), and at the end of the week (epoch) payroll clears and bonuses post.',
    gameplayImpact:
      'Validator Life uses the official Ethereum Minimal Preset (8 slots/epoch) so you experience finality and leaks rapidly. 1 Minimal Epoch = 1 Mainnet Epoch (32 slots / 6.4 min).',
    specRef: 'SLOTS_PER_EPOCH = 8 (minimal) / 32 (mainnet)',
    relatedTerms: ['slot', 'finality', 'effective_balance'],
  },
  gwei: {
    id: 'gwei',
    title: 'Gwei (1 Billionth of 1 ETH)',
    shortLabel: 'GWEI',
    level: 'BEGINNER',
    whatItIs:
      'The exact integer accounting unit used inside Ethereum consensus. 1 ETH equals exactly 1,000,000,000 Gwei — never floating-point decimals.',
    analogy:
      'Like cents to a dollar, except split into one billion microscopic pennies so rounding errors can never break consensus.',
    gameplayImpact:
      'All rewards, penalties, and slashings in Validator Life run on pure BigInt Gwei math straight from the Ethereum consensus specification.',
    specRef: '1 ETH = 1_000_000_000n Gwei',
    relatedTerms: ['effective_balance', 'attestation'],
  },
  attestation: {
    id: 'attestation',
    title: 'Attestation (Validator Vote)',
    shortLabel: 'ATTESTATION',
    level: 'BEGINNER',
    whatItIs:
      'Your signed vote broadcast once per epoch confirming which block is the tip of the chain (Head) and which epoch checkpoints should finalize (Source & Target).',
    analogy:
      'Like signing a group receipt confirming both the latest page number and the chapter totals of a shared ledger.',
    gameplayImpact:
      'Consistent timely attestations are ~85% of a validator’s steady income. Missing them incurs small penalties unless an Inactivity Leak is active.',
    specRef: 'process_attestation / get_flag_index_deltas',
    relatedTerms: ['source_target_head', 'lmd_ghost', 'casper_ffg'],
  },
  source_target_head: {
    id: 'source_target_head',
    title: 'Source / Target / Head Flags',
    shortLabel: 'SRC/TGT/HEAD',
    level: 'BEGINNER',
    whatItIs:
      'The three graded components of every attestation: Source (14/64 weight, last justified epoch), Target (26/64 weight, current epoch checkpoint), and Head (14/64 weight, exact chain tip).',
    analogy:
      'Like a 3-part test where Part 1 & 2 deduct points if you skip them, while Part 3 (Head) is extra credit — missing Head pays 0 instead of subtracting ETH.',
    gameplayImpact:
      'Missing Head costs ZERO penalty (just missed reward). Missing Source or Target actively subtracts Gwei from your balance.',
    specRef: 'TIMELY_SOURCE=14, TIMELY_TARGET=26, TIMELY_HEAD=14 (/64)',
    relatedTerms: ['attestation', 'casper_ffg', 'finality'],
  },
  effective_balance: {
    id: 'effective_balance',
    title: 'Effective Balance (EB)',
    shortLabel: 'EFFECTIVE_BAL',
    level: 'BEGINNER',
    whatItIs:
      'Your stake rounded down to whole 1 ETH steps (e.g., 32 ETH, 64 ETH) that Ethereum actually uses to compute your rewards, penalties, voting weight, and proposal odds.',
    analogy:
      'Like airline status tiers calculated in whole 1,000-mile increments — having 32.8 ETH still earns at the 32 ETH tier until you cross the upgrade threshold.',
    gameplayImpact:
      'On 0x01 credentials, EB is capped at 32 ETH. Upgrade to Pectra 0x02 credentials to raise EB up to 2,048 ETH!',
    specRef: 'EFFECTIVE_BALANCE_INCREMENT = 1 ETH',
    relatedTerms: ['hysteresis', 'credentials_0x01_0x02', 'eip_7251'],
  },
  hysteresis: {
    id: 'hysteresis',
    title: 'Effective Balance Hysteresis (-0.25 / +1.25 ETH)',
    shortLabel: 'HYSTERESIS',
    level: 'INTERMEDIATE',
    whatItIs:
      'An asymmetric buffer preventing Effective Balance from flickering up and down every epoch. EB drops when balance falls below EB - 0.25 ETH, and rises only when balance exceeds EB + 1.25 ETH.',
    analogy:
      'Like a home thermostat that kicks AC on at 74°F and turns it off at 71°F so the compressor doesn’t rapidly click on and off every second.',
    gameplayImpact:
      'If your 32 ETH validator dips below 31.75 ETH, EB drops to 31 ETH — and you’ll need 32.25 ETH (not 32.00!) to climb back to 32 ETH EB.',
    specRef: 'DOWNWARD = 0.25 ETH, UPWARD = 1.25 ETH',
    relatedTerms: ['effective_balance', 'eip_7251'],
  },
  lmd_ghost: {
    id: 'lmd_ghost',
    title: 'LMD-GHOST Fork Choice',
    shortLabel: 'LMD-GHOST',
    level: 'INTERMEDIATE',
    whatItIs:
      'Latest Message Driven Greediest Heaviest Observed SubTree — the rule nodes use to pick the canonical chain tip by following whichever branch has the most active ETH voting for it.',
    analogy:
      'Like following the busiest path through a branching hiking trail where every hiker’s most recent footprint counts toward the path’s weight.',
    gameplayImpact:
      'Watch the Fork Tree Visualizer! Late blocks without Proposer Boost can lose the LMD-GHOST race and become orphaned forks.',
    specRef: 'get_head(store) / on_block / on_attestation',
    relatedTerms: ['proposer_boost', 'reorg', 'casper_ffg'],
  },
  casper_ffg: {
    id: 'casper_ffg',
    title: 'Casper FFG (Finality Gadget)',
    shortLabel: 'CASPER_FFG',
    level: 'INTERMEDIATE',
    whatItIs:
      'Ethereum’s checkpoint voting layer on top of LMD-GHOST. When >= 2/3 of active ETH votes for an epoch target, it becomes Justified; two justified epochs in a row Finalize the earlier one.',
    analogy:
      'Like pouring concrete over finished sections of a highway: traffic keeps building forward (LMD-GHOST), while Casper FFG hardens past epochs permanently.',
    gameplayImpact:
      'If > 1/3 of validators go offline, Casper FFG cannot reach 2/3, halting finality and eventually triggering the Inactivity Leak.',
    specRef: 'process_justification_and_finalization',
    relatedTerms: ['finality', 'inactivity_leak', 'slashing'],
  },
  proposer_boost: {
    id: 'proposer_boost',
    title: 'Proposer Boost (40% @ <4.0s)',
    shortLabel: 'PROPOSER_BOOST',
    level: 'INTERMEDIATE',
    whatItIs:
      'A temporary fork-choice weight bonus equal to 40% of a single slot’s committee weight, granted ONLY if a proposed block arrives strictly before the 4.0-second deadline.',
    analogy:
      'Like an early-bird tiebreaker advantage given to a runner who arrives before the whistle — miss the whistle by 0.1s and you get zero head start.',
    gameplayImpact:
      'Hold a block too long for MEV and cross 4.0s -> you lose Proposer Boost -> the next slot’s honest proposer can reorg your block out!',
    specRef: 'PROPOSER_SCORE_BOOST = 40 (< 4.0s)',
    relatedTerms: ['lmd_ghost', 'reorg', 'timing_game'],
  },
  reorg: {
    id: 'reorg',
    title: 'Reorg (Chain Reorganization / Orphaned Block)',
    shortLabel: 'REORG',
    level: 'INTERMEDIATE',
    whatItIs:
      'When a previously seen block is abandoned because a competing sibling branch accumulates heavier LMD-GHOST vote weight (often after a late proposal loses Proposer Boost).',
    analogy:
      'Like two authors drafting page 50 simultaneously — the editor publishes the on-time draft, tossing the late draft into the recycle bin.',
    gameplayImpact:
      'If your proposed block is reorged out, you earn 0 CL proposer reward and 0 EL/MEV fees. Always attest on time at 4.0s!',
    specRef: 'get_head() head switch',
    relatedTerms: ['proposer_boost', 'lmd_ghost', 'timing_game'],
  },
  finality: {
    id: 'finality',
    title: 'Economic Finality',
    shortLabel: 'FINALITY',
    level: 'BEGINNER',
    whatItIs:
      'The mathematical guarantee that a finalized block can NEVER be reverted unless an attacker burns at least 1/3 of all staked ETH via correlated slashing.',
    analogy:
      'Like engraving a contract in granite after a supermajority of witnesses co-signed — undoing it is economically ruinous.',
    gameplayImpact:
      'Normal Ethereum finalizes every 2 epochs. Watch the top telemetry badge: FINALIZED (green) means the chain is healthy!',
    specRef: 'state.finalized_checkpoint',
    relatedTerms: ['casper_ffg', 'inactivity_leak', 'slashing'],
  },
  inactivity_leak: {
    id: 'inactivity_leak',
    title: 'Inactivity Leak (Emergency Finality Healer)',
    shortLabel: 'INACTIVITY_LEAK',
    level: 'ADVANCED',
    whatItIs:
      'An emergency protocol mode triggered when > 4 epochs pass without finality. Online validators earn 0 (staying flat), while offline validators bleed stake quadratically until online stake regains >= 2/3 weight.',
    analogy:
      'Like an emergency ballast pump on a listing ship: if half the crew vanishes, the ship steadily reduces their voting weight until the active crew can steer again.',
    gameplayImpact:
      'Stay ONLINE on a minority client! You won’t earn rewards during the leak, but you won’t lose a single Gwei while offline peers lose huge ETH.',
    specRef: 'MIN_EPOCHS_TO_INACTIVITY_PENALTY = 4',
    relatedTerms: ['finality', 'casper_ffg', 'client_diversity'],
  },
  slashing: {
    id: 'slashing',
    title: 'Slashing (Provable Equivocation Penalty)',
    shortLabel: 'SLASHING',
    level: 'BEGINNER',
    whatItIs:
      'The severe punishment for signing two contradictory consensus messages: a Double Proposal, Double Vote, or Surround Vote. It burns stake and forcibly ejects your validator forever.',
    analogy:
      'Like a notary public notarizing two contradictory deeds for the exact same house — you lose your bond AND your license permanently.',
    gameplayImpact:
      'Simple downtime NEVER slashes you! Slashing ONLY happens from cryptographic double-signing (most commonly running the same keys on two machines at once).',
    specRef: 'slash_validator (Electra 1/4096 + 3x correlation)',
    relatedTerms: ['slashing_protection_db', 'correlation_penalty', 'whistleblower'],
  },
  correlation_penalty: {
    id: 'correlation_penalty',
    title: 'Correlated Slashing Penalty (3x Multiplier)',
    shortLabel: 'CORRELATION_3X',
    level: 'ADVANCED',
    whatItIs:
      'A second slashing deduction proportional to 3x the percentage of total network stake slashed within the same ~36-day window. At >= 33.3% slashed together, 100% of your Effective Balance is wiped out!',
    analogy:
      'Like a small parking ticket if you make a lone mistake, versus total vehicle confiscation if you join a coordinated blockade of a highway.',
    gameplayImpact:
      'Under Pectra, an isolated mistake costs ~1/4096 ETH initially, whereas a correlated bug on a supermajority client can wipe out 100% of stake. Test this live in the Sandbox slider!',
    specRef: 'PROPORTIONAL_SLASHING_MULTIPLIER_BELLATRIX = 3',
    relatedTerms: ['slashing', 'client_diversity', 'whistleblower'],
  },
  whistleblower: {
    id: 'whistleblower',
    title: 'Whistleblower Reward',
    shortLabel: 'WHISTLEBLOWER',
    level: 'INTERMEDIATE',
    whatItIs:
      'A protocol bounty paid from the slashed validator’s Effective Balance (1/4096 in Electra) to the peer who detects and includes cryptographic proof of an equivocation in a block.',
    analogy:
      'Like a bug-bounty reward paid instantly to the watchman who turns in photo evidence of a counterfeit check.',
    gameplayImpact:
      'Every honest beacon node automatically watches for double-signs, meaning equivocations are typically caught and slashed within 1–2 slots.',
    specRef: 'WHISTLEBLOWER_REWARD_QUOTIENT_ELECTRA = 4096',
    relatedTerms: ['slashing', 'correlation_penalty'],
  },
  slashing_protection_db: {
    id: 'slashing_protection_db',
    title: 'Slashing Protection Database (slashing_protection.db)',
    shortLabel: 'SLASH_PROT_DB',
    level: 'INTERMEDIATE',
    whatItIs:
      'A local ledger recording every slot and source/target epoch your validator key has ever signed, refusing to produce any signature that could violate slashing rules.',
    analogy:
      'Like an airplane cockpit checklist lock that physically prevents engaging reverse thrusters while mid-flight.',
    gameplayImpact:
      'ALWAYS export/import slashing_protection.db and verify the old machine is dead before starting a backup node. Never run active-active keys!',
    specRef: 'EIP-3076 Slashing Protection Interchange Format',
    relatedTerms: ['slashing', 'attestation'],
  },
  sync_committee: {
    id: 'sync_committee',
    title: 'Sync Committee',
    shortLabel: 'SYNC_CMTE',
    level: 'INTERMEDIATE',
    whatItIs:
      'A randomly chosen subset of validators who sign every single slot’s block header so lightweight wallets and bridges can verify Ethereum without downloading the full chain.',
    analogy:
      'Like jury duty that pays really well every hour you show up — but fines you the exact same high rate for every hour you skip.',
    gameplayImpact:
      'During Sync Committee duty, even 2 slots of downtime noticeably dent rewards. Keep disk space pruned and uptime near 100%!',
    specRef: 'SYNC_REWARD_WEIGHT = 2/64 (per-slot rewards/penalties)',
    relatedTerms: ['slot', 'effective_balance'],
  },
  mev_boost: {
    id: 'mev_boost',
    title: 'MEV-Boost & External Builders',
    shortLabel: 'MEV-BOOST',
    level: 'INTERMEDIATE',
    whatItIs:
      'Out-of-protocol software connecting your validator to specialized block builders who bid extra ETH (from DEX arbitrage & liquidations) for the right to assemble your proposed block’s transactions.',
    analogy:
      'Like auctioning off the prime ad slot in your newsletter to the highest bidder instead of writing your own ads — higher revenue, but dependent on the ad broker.',
    gameplayImpact:
      'MEV-Boost increases Execution Layer payouts, whereas Local Block Building maximizes censorship resistance and boosts your Protocol Health Score with zero relay-outage risk.',
    specRef: 'Builder API / Execution Payload Bidding',
    relatedTerms: ['timing_game', 'proposer_boost', 'reorg'],
  },
  timing_game: {
    id: 'timing_game',
    title: 'MEV Timing Game',
    shortLabel: 'TIMING_GAME',
    level: 'ADVANCED',
    whatItIs:
      'Deliberately delaying your block proposal by 1–2.5 seconds into the slot so MEV builders capture more price movements and raise their bids — at the risk of arriving after the 4.0s cliff.',
    analogy:
      'Like waiting until the last second to sprint onto a departing train to grab extra luggage — huge upside if you make it, total wipeout if the doors slam at 4.0s.',
    gameplayImpact:
      'Delaying +2.5s risks P2P propagation crossing 4.0s, forfeiting Proposer Boost and getting your entire block reorged out for 0 ETH.',
    specRef: 'arrival = delay + p2p_propagation vs 4.0s cliff',
    relatedTerms: ['mev_boost', 'proposer_boost', 'reorg'],
  },
  eip_7251: {
    id: 'eip_7251',
    title: 'EIP-7251 (Pectra MaxEB Compounding & Consolidation)',
    shortLabel: 'EIP-7251',
    level: 'INTERMEDIATE',
    whatItIs:
      'A landmark Pectra upgrade raising a validator’s Maximum Effective Balance from 32 ETH to 2,048 ETH, letting stakers auto-compound rewards and merge multiple validators into one.',
    analogy:
      'Like merging ten separate $32 checking accounts that never earn compound interest into one high-yield compounding savings account.',
    gameplayImpact:
      'Higher Effective Balance scales your attestation rewards, increases block proposal frequency proportionally, and scales up your PeerDAS column custody.',
    specRef: 'MAX_EFFECTIVE_BALANCE_ELECTRA = 2,048 ETH',
    relatedTerms: ['credentials_0x01_0x02', 'hysteresis', 'eip_7002', 'peerdas'],
  },
  credentials_0x01_0x02: {
    id: 'credentials_0x01_0x02',
    title: '0x01 vs 0x02 Withdrawal Credentials',
    shortLabel: '0x01/0x02',
    level: 'INTERMEDIATE',
    whatItIs:
      'A prefix byte on your validator’s withdrawal address: 0x01 caps Effective Balance at 32 ETH and auto-sweeps excess rewards to your wallet; 0x02 keeps rewards staked to compound up to 2,048 ETH.',
    analogy:
      'Like toggling Dividend Reinvestment (DRIP) on a brokerage account: 0x01 deposits dividends to cash, while 0x02 reinvests them automatically.',
    gameplayImpact:
      'Upgrade to 0x02 in the [STAKE/PECTRA] drawer to enable consolidation and compounding!',
    specRef: 'ETH1_ADDRESS_WITHDRAWAL_PREFIX (0x01) vs COMPOUNDING_PREFIX (0x02)',
    relatedTerms: ['eip_7251', 'effective_balance', 'eip_7002'],
  },
  eip_7002: {
    id: 'eip_7002',
    title: 'EIP-7002 (Execution-Layer Triggerable Withdrawals & Exits)',
    shortLabel: 'EIP-7002',
    level: 'ADVANCED',
    whatItIs:
      'A Pectra upgrade allowing your withdrawal wallet (Execution Layer) to directly request partial ETH withdrawals or full voluntary validator exits without needing the validator’s hot signing key.',
    analogy:
      'Like being able to pull funds out of a managed trust directly from your own bank vault even if the fund manager loses their password.',
    gameplayImpact:
      'Use [STAKE/PECTRA] to pull excess stake above 32 ETH straight to your wallet or cleanly exit a validator.',
    specRef: 'process_withdrawal_request (EIP-7002)',
    relatedTerms: ['eip_7251', 'credentials_0x01_0x02'],
  },
  peerdas: {
    id: 'peerdas',
    title: 'Fusaka PeerDAS (EIP-7594 Data Availability Sampling)',
    shortLabel: 'PEERDAS',
    level: 'INTERMEDIATE',
    whatItIs:
      'Ethereum’s Fusaka scaling upgrade that erasure-codes rollup blob data into 128 vertical columns so each validator only downloads and custodies a small subset (minimum 4 columns) while cryptographically verifying all data is available.',
    analogy:
      'Like a 128-piece jigsaw puzzle engineered so ANY 64 pieces can mathematically reconstruct the whole picture — each validator verifies 4 pieces to prove nobody hid the puzzle.',
    gameplayImpact:
      'If PeerDAS flashes UNAVAILABLE, a malicious proposer is withholding blob columns. Refuse to attest to that block!',
    specRef: 'EIP-7594 NUMBER_OF_COLUMNS = 128, MIN_CUSTODY = 4',
    relatedTerms: ['data_columns', 'supernode', 'lmd_ghost'],
  },
  data_columns: {
    id: 'data_columns',
    title: 'Data Columns (128 Erasure-Coded Slices)',
    shortLabel: 'DATA_COLS',
    level: 'ADVANCED',
    whatItIs:
      'The 128 vertical slices of extended blob data distributed across Ethereum peer-to-peer subnets. Standard 32 ETH validators custody 4 columns (+4 per 32 ETH tier), while Supernodes custody all 128.',
    analogy:
      'Like splitting a giant movie file into 128 redundant stripes across BitTorrent peers so every home connection stays fast while guaranteeing zero missing frames.',
    gameplayImpact:
      'As you compound to 64+ ETH via Pectra, your node custodies 8+ columns — keep an eye on your bandwidth cap!',
    specRef: 'custody_cols = max(4, floor(EB / 32 ETH) * 4)',
    relatedTerms: ['peerdas', 'supernode', 'eip_7251'],
  },
  supernode: {
    id: 'supernode',
    title: 'PeerDAS Supernode (128/128 Columns)',
    shortLabel: 'SUPERNODE',
    level: 'ADVANCED',
    whatItIs:
      'An optional high-bandwidth node mode that custodies and serves ALL 128 PeerDAS data columns, helping reconstruct missing columns for lighter peers across the network.',
    analogy:
      'Like volunteering to be a full library archive branch instead of only storing one shelf of books — uses more bandwidth, hugely strengthens the community.',
    gameplayImpact:
      'Enabling Supernode boosts your Protocol Health Score, but ensure your local Bandwidth Cap is high enough to avoid saturation!',
    specRef: 'PEERDAS_SUPERNODE_COLUMNS = 128',
    relatedTerms: ['peerdas', 'data_columns'],
  },
  client_diversity: {
    id: 'client_diversity',
    title: 'Client Diversity & Supermajority Risk',
    shortLabel: 'CLIENT_DIV',
    level: 'BEGINNER',
    whatItIs:
      'Ethereum has multiple independent Consensus & Execution software clients. If one client exceeds 33% or 66% share, a single software bug can halt finality or cause mass correlated slashing.',
    analogy:
      'Like not putting every airline passenger on one experimental aircraft model — if a flaw appears, diverse fleets keep flying.',
    gameplayImpact:
      'Running a minority client (Lighthouse, Teku, or Nimbus) protects your ETH from supermajority crashes and earns Protocol Health points!',
    specRef: '33% liveness threshold / 66% finality threshold',
    relatedTerms: ['inactivity_leak', 'correlation_penalty', 'finality'],
  },
};

export const GLOSSARY_LIST: GlossaryTerm[] = Object.values(GLOSSARY_TERMS);

export function getGlossaryTerm(termId: string): GlossaryTerm | undefined {
  return GLOSSARY_TERMS[termId];
}
