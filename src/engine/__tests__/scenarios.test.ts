import { describe, expect, it } from 'vitest';
import { GWEI_PER_ETH } from '../constants';
import { ValidatorSimulator } from '../simulator';

describe('ValidatorSimulator Campaign Scenarios, Endless & Sandbox', () => {
  it('completes Scenario 01 (Genesis Boot) with first proposal, finality, and sub-5ms turns', () => {
    const sim = new ValidatorSimulator({
      mode: 'campaign',
      scenarioId: 'scenario_01_genesis_boot',
      seed: 101,
    });

    const startMs = performance.now();
    let steps = 0;

    while (sim.getSnapshot().outcome.status === 'RUNNING' && steps < 40) {
      const snap = sim.stepSlot();
      if (snap.pendingInterrupt) {
        expect(snap.pendingInterrupt.kind).toBe('PROPOSAL_DUTY');
        sim.applyAction(snap.pendingInterrupt.choices[0].action);
      }
      steps++;
    }

    const elapsedMs = performance.now() - startMs;
    const finalSnap = sim.getSnapshot();

    expect(finalSnap.outcome.status).toBe('VICTORY');
    expect(finalSnap.outcome.unlockedBadge?.code).toBe('GENESIS_OPERATOR');
    expect(finalSnap.state.finalizedCheckpoint.epoch).toBeGreaterThan(0);
    expect(elapsedMs / Math.max(1, steps)).toBeLessThan(5);
  });

  it('triggers Scenario 05 Backup Trap slashing when skipping slashing_protection.db, and wins when importing it', () => {
    // Unsafe path -> Slashed
    const unsafeSim = new ValidatorSimulator({
      mode: 'campaign',
      scenarioId: 'scenario_05_backup_trap',
      seed: 202,
    });
    for (let i = 0; i < 10; i++) {
      const snap = unsafeSim.stepSlot();
      if (snap.pendingInterrupt?.kind === 'BACKUP_FAILOVER') {
        unsafeSim.applyAction({ type: 'FAILOVER_BACKUP', importSlashingDb: false });
        break;
      }
    }
    expect(unsafeSim.getSnapshot().outcome.status).toBe('SLASHED');
    expect(unsafeSim.getSnapshot().outcome.slashingRecord?.offense).toBe('DOUBLE_VOTE');

    // Safe path -> Victory
    const safeSim = new ValidatorSimulator({
      mode: 'campaign',
      scenarioId: 'scenario_05_backup_trap',
      seed: 202,
    });
    let guard = 0;
    while (safeSim.getSnapshot().outcome.status === 'RUNNING' && guard < 40) {
      const snap = safeSim.stepSlot();
      if (snap.pendingInterrupt) {
        safeSim.applyAction(snap.pendingInterrupt.choices[0].action);
      }
      guard++;
    }
    expect(safeSim.getSnapshot().outcome.status).toBe('VICTORY');
    expect(safeSim.getSnapshot().outcome.unlockedBadge?.code).toBe('ANTI_SLASHER');
  });

  it('completes Scenario 06 (Supermajority Bug & Inactivity Leak) by switching to minority client until finality heals', () => {
    const sim = new ValidatorSimulator({
      mode: 'campaign',
      scenarioId: 'scenario_06_supermajority_leak',
      seed: 303,
    });

    let sawLeak = false;
    let guard = 0;
    while (sim.getSnapshot().outcome.status === 'RUNNING' && guard < 180) {
      const snap = sim.stepSlot();
      if (snap.state.inInactivityLeak) sawLeak = true;
      if (snap.pendingInterrupt) {
        sim.applyAction(snap.pendingInterrupt.choices[0].action);
      }
      guard++;
    }

    const endSnap = sim.getSnapshot();
    expect(sawLeak).toBe(true);
    expect(endSnap.outcome.status).toBe('VICTORY');
    expect(endSnap.state.inInactivityLeak).toBe(false);
    expect(endSnap.state.finalizedCheckpoint.epoch).toBeGreaterThan(0);
  });

  it('completes Scenario 07 (Pectra Compounding) with 0x02 upgrade, consolidation to 64 ETH, and hysteresis bump to 65 ETH', () => {
    const sim = new ValidatorSimulator({
      mode: 'campaign',
      scenarioId: 'scenario_07_pectra_compounding',
      seed: 404,
    });

    let consolidated = false;
    let guard = 0;
    while (sim.getSnapshot().outcome.status === 'RUNNING' && guard < 50) {
      const snap = sim.stepSlot();
      if (snap.pendingInterrupt) {
        sim.applyAction(snap.pendingInterrupt.choices[0].action);
        if (!consolidated) {
          sim.applyAction({
            type: 'CONSOLIDATE_VALIDATORS',
            sourceIndex: 1,
            targetIndex: 0,
          });
          sim.applyAction({
            type: 'TOP_UP_DEPOSIT',
            validatorIndex: 0,
            amountGwei: 1_500_000_000n, // +1.5 ETH crosses +1.25 ETH hysteresis -> 65 ETH EB
          });
          consolidated = true;
        }
      }
      guard++;
    }

    const endSnap = sim.getSnapshot();
    expect(endSnap.outcome.status).toBe('VICTORY');
    expect(endSnap.state.validators[0].effectiveBalance).toBeGreaterThanOrEqual(
      65n * GWEI_PER_ETH
    );
    expect(sim.getCustodySummary().required).toBeGreaterThanOrEqual(8);
  });

  it('handles Scenario 08 (Fusaka PeerDAS Crisis) by detecting and rejecting withheld data columns', () => {
    const sim = new ValidatorSimulator({
      mode: 'campaign',
      scenarioId: 'scenario_08_peerdas_crisis',
      seed: 505,
    });

    let sawPeerDasInterrupt = false;
    let guard = 0;
    while (sim.getSnapshot().outcome.status === 'RUNNING' && guard < 40) {
      const snap = sim.stepSlot();
      if (snap.pendingInterrupt) {
        if (snap.pendingInterrupt.kind === 'PEERGAS_UNAVAILABLE') {
          sawPeerDasInterrupt = true;
        }
        sim.applyAction(snap.pendingInterrupt.choices[0].action);
      }
      guard++;
    }

    const endSnap = sim.getSnapshot();
    expect(sawPeerDasInterrupt).toBe(true);
    expect(endSnap.outcome.status).toBe('VICTORY');
    expect(endSnap.state.healthMetrics.invalidBlocksRejected).toBeGreaterThanOrEqual(1);
  });

  it('runs Sandbox Correlated Slashing at 35% with 100% wipeout and Fast-Forward Exit Queue', () => {
    const sim = new ValidatorSimulator({
      mode: 'sandbox',
      sandboxConfig: { correlatedSlashingPct: 35 },
      seed: 606,
    });

    const preview = sim.previewCorrelatedSlashing(35);
    expect(preview.wipeoutPct).toBe(100);
    expect(preview.finalWithdrawableGwei).toBe(0n);

    sim.applyAction({
      type: 'TRIGGER_EQUIVOCATION',
      offense: 'SURROUND_VOTE',
      correlatedPct: 35,
    });
    const afterSlash = sim.fastForwardExitQueue();
    expect(afterSlash.outcome.status).toBe('SLASHED');
    expect(afterSlash.state.validators[0].balance).toBe(0n);
  });
});
