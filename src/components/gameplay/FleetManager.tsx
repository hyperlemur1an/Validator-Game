'use client';

import React from 'react';
import {
  FAR_FUTURE_EPOCH,
  formatGweiToEth,
  getRequiredCustodyCount,
  MIN_ACTIVATION_BALANCE,
  type PlayerAction,
  type SimulatorSnapshot,
} from '@/engine';
import { TermTooltip } from '../learning/TermTooltip';

interface FleetManagerProps {
  snapshot: SimulatorSnapshot;
  onSelectValidator: (index: number) => void;
  onAction: (action: PlayerAction) => void;
  onOpenManual: (termId: string) => void;
}

export function FleetManager({
  snapshot,
  onSelectValidator,
  onAction,
  onOpenManual,
}: FleetManagerProps) {
  const { state, infra, selectedPlayerValidatorIndex } = snapshot;
  const playerValidators = state.validators.filter((v) => v.isPlayer);
  const activeValidators = playerValidators.filter(
    (v) => v.exitEpoch === FAR_FUTURE_EPOCH && !v.slashed
  );
  const primary =
    state.validators[selectedPlayerValidatorIndex] ?? playerValidators[0];

  const consolidatableSources = activeValidators.filter(
    (pv) => pv.index !== primary.index
  );

  return (
    <div className="border border-crt-border bg-crt-canvas p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-bold text-crt-phosphor">
          OPERATOR VALIDATOR FLEET ({activeValidators.length}/5 ACTIVE)
        </div>
        <button
          id="btn-spawn-validator"
          type="button"
          disabled={
            activeValidators.length >= 5 ||
            state.playerWalletGwei < MIN_ACTIVATION_BALANCE
          }
          onClick={() => onAction({ type: 'SPAWN_VALIDATOR' })}
          className="terminal-btn-primary px-2.5 py-1 text-[11px] font-bold"
        >
          [+ DEPLOY 32 ETH VALIDATOR]
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {playerValidators.map((pv) => {
          const isSelected = pv.index === primary.index;
          const custodyCols = getRequiredCustodyCount(
            pv.effectiveBalance,
            infra.supernodeMode
          );
          const isExited = pv.exitEpoch <= state.epoch;
          return (
            <div
              key={pv.index}
              onClick={() => onSelectValidator(pv.index)}
              className={`p-2.5 border cursor-pointer transition-colors ${
                isSelected
                  ? 'border-crt-phosphor bg-crt-phosphor/10'
                  : 'border-crt-border bg-crt-panel hover:border-crt-borderBright'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-crt-phosphor">{pv.label}</span>
                <span className="text-[10px] text-crt-cyan">
                  {pv.withdrawalCredentials} | {custodyCols} DAS COLS
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px]">
                <span>BAL: {formatGweiToEth(pv.balance, 4)} ETH</span>
                <span className="font-bold text-crt-phosphor">
                  EB: {formatGweiToEth(pv.effectiveBalance, 0)} ETH
                </span>
              </div>
              {isExited && (
                <div className="text-[10px] text-crt-bodyDim mt-0.5">
                  [CONSOLIDATED / EXITED]
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* EIP-7251 Consolidation Action */}
      {consolidatableSources.length > 0 && (
        <div className="pt-2 border-t border-crt-border flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-crt-bodyDim">
            <TermTooltip term="eip_7251" onOpenManual={onOpenManual}>
              CONSOLIDATE FLEET (EIP-7251)
            </TermTooltip>
            :{' '}
            {primary.withdrawalCredentials === '0x02'
              ? `Merge another active validator into ${primary.label} for compounding EB.`
              : `Upgrade ${primary.label} to 0x02 first to consolidate into it.`}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {consolidatableSources.map((src) => (
              <button
                key={src.index}
                id={`btn-consolidate-${src.index}-to-${primary.index}`}
                type="button"
                disabled={primary.withdrawalCredentials !== '0x02'}
                onClick={() =>
                  onAction({
                    type: 'CONSOLIDATE_VALIDATORS',
                    sourceIndex: src.index,
                    targetIndex: primary.index,
                  })
                }
                className="terminal-btn-primary px-2.5 py-1 text-[11px] font-bold"
              >
                [MERGE {src.label.split(' ')[0]} -&gt; {primary.label.split(' ')[0]}]
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
