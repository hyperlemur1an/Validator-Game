'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatGweiToEth,
  getRecentForkNodes,
  getTotalActiveBalance,
  type ForkNode,
  type SimulatorSnapshot,
} from '@/engine';
import { TermTooltip } from '../learning/TermTooltip';

interface ForkTreeVisualizerProps {
  snapshot: SimulatorSnapshot;
  onAttestBranch?: (root: string) => void;
  onOpenManual: (termId: string) => void;
}

interface PositionedNode {
  node: ForkNode;
  x: number;
  y: number;
  lane: number;
}

export function ForkTreeVisualizer({
  snapshot,
  onAttestBranch,
  onOpenManual,
}: ForkTreeVisualizerProps) {
  const { forkStore, state } = snapshot;
  const [selectedRoot, setSelectedRoot] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const recentNodes = useMemo(
    () => getRecentForkNodes(forkStore, 11),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [forkStore, state.slot, snapshot.turnCount]
  );

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
    }
  }, [recentNodes.length, state.slot]);

  const totalActive = getTotalActiveBalance(state.validators, state.epoch);

  // Lay out nodes across columns by unique slot, branching vertically on forks
  const layout = useMemo(() => {
    const slots = Array.from(new Set(recentNodes.map((n) => n.slot))).sort(
      (a, b) => a - b
    );
    const slotToCol = new Map<number, number>();
    slots.forEach((s, idx) => slotToCol.set(s, idx));

    const nodesBySlot = new Map<number, ForkNode[]>();
    for (const n of recentNodes) {
      const list = nodesBySlot.get(n.slot) ?? [];
      list.push(n);
      nodesBySlot.set(n.slot, list);
    }

    const colWidth = 112;
    const laneHeight = 76;
    const padX = 24;
    const padY = 26;

    const positioned = new Map<string, PositionedNode>();
    let maxLanes = 1;

    for (const s of slots) {
      const group = (nodesBySlot.get(s) ?? []).sort((a, b) => {
        if (a.isCanonical !== b.isCanonical) return a.isCanonical ? -1 : 1;
        return a.root.localeCompare(b.root);
      });
      maxLanes = Math.max(maxLanes, group.length);
      const col = slotToCol.get(s) ?? 0;
      group.forEach((node, laneIdx) => {
        positioned.set(node.root, {
          node,
          x: padX + col * colWidth,
          y: padY + laneIdx * laneHeight,
          lane: laneIdx,
        });
      });
    }

    const width = Math.max(660, padX * 2 + Math.max(1, slots.length) * colWidth);
    const height = Math.max(158, padY * 2 + maxLanes * laneHeight);

    return { slots, positioned, width, height };
  }, [recentNodes]);

  const inspectedNode =
    (selectedRoot ? forkStore.nodes.get(selectedRoot) : null) ??
    recentNodes.find((n) => n.isCanonical && n.slot === Math.max(...recentNodes.map((x) => x.slot))) ??
    recentNodes[recentNodes.length - 1] ??
    null;

  const boxW = 92;
  const boxH = 54;

  return (
    <section className="terminal-panel flex flex-col">
      <div className="terminal-panel-header px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-bold text-crt-phosphor tracking-wider">
            &gt; LIVE_FORK_TREE
          </span>
          <TermTooltip term="lmd_ghost" onOpenManual={onOpenManual}>
            [LMD-GHOST]
          </TermTooltip>
          <TermTooltip term="proposer_boost" onOpenManual={onOpenManual}>
            [BOOST:40%]
          </TermTooltip>
        </div>
        <div className="flex items-center gap-3 text-[10px]">
          <span className="text-crt-phosphor">■ CANONICAL</span>
          <span className="text-crt-amber">■ LATE/ORPHAN</span>
          <span className="text-crt-red">■ DAS/EQ ERR</span>
        </div>
      </div>

      {/* Scrollable Monochrome SVG DAG */}
      <div
        ref={scrollRef}
        className="bg-crt-canvas overflow-x-auto border-b border-crt-border"
      >
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="block font-mono select-none"
          role="img"
          aria-label="LMD-GHOST Ethereum Fork Choice Tree"
        >
          {/* Subtle vertical slot gridlines */}
          {layout.slots.map((slotNum, idx) => {
            const x = 24 + idx * 112 + boxW / 2;
            return (
              <g key={`grid-${slotNum}`}>
                <line
                  x1={x}
                  y1={12}
                  x2={x}
                  y2={layout.height - 8}
                  stroke="#102916"
                  strokeDasharray="2 4"
                />
                <text
                  x={x}
                  y={14}
                  textAnchor="middle"
                  fill="#1E5C2B"
                  fontSize="9"
                >
                  S{String(slotNum).padStart(3, '0')}
                </text>
              </g>
            );
          })}

          {/* Parent -> Child Connector Edges */}
          {Array.from(layout.positioned.values()).map((pos) => {
            if (!pos.node.parentRoot) return null;
            const parentPos = layout.positioned.get(pos.node.parentRoot);
            if (!parentPos) return null;

            const x1 = parentPos.x + boxW;
            const y1 = parentPos.y + boxH / 2;
            const x2 = pos.x;
            const y2 = pos.y + boxH / 2;
            const midX = (x1 + x2) / 2;

            const isInvalid = !pos.node.peerDasAvailable || pos.node.isEquivocation;
            const stroke = isInvalid
              ? '#FF3333'
              : pos.node.isCanonical
              ? '#00FF41'
              : '#FFB000';

            return (
              <path
                key={`edge-${pos.node.root}`}
                d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                fill="none"
                stroke={stroke}
                strokeWidth={pos.node.isCanonical ? 2 : 1.3}
                strokeDasharray={pos.node.isCanonical ? undefined : '4 3'}
                opacity={pos.node.isCanonical ? 0.95 : 0.75}
              />
            );
          })}

          {/* Block Nodes */}
          {Array.from(layout.positioned.values()).map(({ node, x, y }) => {
            const isSelected = inspectedNode?.root === node.root;
            const isInvalid = !node.peerDasAvailable || node.isEquivocation;
            const isLate = node.arrivalTimeSec >= 4.0;
            const isPlayerBlock = state.validators[node.proposerIndex]?.isPlayer;

            const borderColor = isInvalid
              ? '#FF3333'
              : node.isCanonical
              ? '#00FF41'
              : isLate
              ? '#FFB000'
              : '#39B555';

            const fillBg = isSelected
              ? '#0F2915'
              : isInvalid
              ? '#1C0808'
              : node.isCanonical
              ? '#08180B'
              : '#0A1008';

            const weightPct = Math.min(
              100,
              Math.round(
                Number((node.subtreeWeight * 100n) / (totalActive > 0n ? totalActive : 1n))
              )
            );

            return (
              <g
                key={node.root}
                transform={`translate(${x}, ${y})`}
                onClick={() => setSelectedRoot(node.root)}
                className="cursor-pointer"
              >
                <rect
                  width={boxW}
                  height={boxH}
                  rx={1}
                  fill={fillBg}
                  stroke={borderColor}
                  strokeWidth={isSelected ? 2 : node.isCanonical ? 1.5 : 1}
                />

                {/* Top row: slot + badge */}
                <text
                  x={5}
                  y={13}
                  fill={borderColor}
                  fontSize="9.5"
                  fontWeight="bold"
                >
                  {node.slot === 0 ? 'GENESIS' : `S${node.slot}`}
                  {isPlayerBlock && node.slot > 0 ? ' ★YOU' : ''}
                </text>

                {node.hasProposerBoost && (
                  <text
                    x={boxW - 4}
                    y={13}
                    textAnchor="end"
                    fill="#00E5FF"
                    fontSize="8.5"
                    fontWeight="bold"
                  >
                    +BOOST
                  </text>
                )}

                {isInvalid && (
                  <text
                    x={boxW - 4}
                    y={13}
                    textAnchor="end"
                    fill="#FF3333"
                    fontSize="8.5"
                    fontWeight="bold"
                  >
                    {node.isEquivocation ? 'EQ!' : 'DAS!'}
                  </text>
                )}

                {/* Middle row: block root + arrival */}
                <text x={5} y={28} fill="#68D882" fontSize="8.5">
                  {node.root.slice(0, 9)}
                </text>
                <text
                  x={boxW - 4}
                  y={28}
                  textAnchor="end"
                  fill={isLate ? '#FFB000' : '#39B555'}
                  fontSize="8.5"
                >
                  {node.slot === 0 ? '0.0s' : `${node.arrivalTimeSec.toFixed(1)}s`}
                </text>

                {/* Bottom row: weight + checkpoint tag */}
                <text x={5} y={45} fill="#00FF41" fontSize="9">
                  WT:{weightPct}%
                </text>
                <text
                  x={boxW - 4}
                  y={45}
                  textAnchor="end"
                  fill={
                    node.isFinalized
                      ? '#00FF41'
                      : node.isJustified
                      ? '#00E5FF'
                      : '#1E5C2B'
                  }
                  fontSize="8.5"
                  fontWeight="bold"
                >
                  {node.isFinalized
                    ? 'FINAL'
                    : node.isJustified
                    ? 'JUST'
                    : node.isCanonical
                    ? 'HEAD'
                    : 'FORK'}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Block Inspector Bar */}
      {inspectedNode && (
        <div className="px-3 py-1.5 bg-crt-panelAlt flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-crt-phosphor font-bold">
              BLOCK {inspectedNode.root}
            </span>
            <span className="text-crt-bodyDim">
              PROPOSER: VAL_{String(inspectedNode.proposerIndex).padStart(3, '0')}
            </span>
            <span className="text-crt-bodyDim">
              ARRIVAL:{' '}
              <strong
                className={
                  inspectedNode.arrivalTimeSec >= 4.0
                    ? 'text-crt-amber'
                    : 'text-crt-phosphor'
                }
              >
                {inspectedNode.arrivalTimeSec.toFixed(2)}s
              </strong>
            </span>
            <span className="text-crt-bodyDim">
              SUBTREE: {formatGweiToEth(inspectedNode.subtreeWeight, 0)} ETH
            </span>
            <span
              className={
                inspectedNode.peerDasAvailable
                  ? 'text-crt-phosphor'
                  : 'text-crt-red font-bold'
              }
            >
              PEERDAS: {inspectedNode.peerDasAvailable ? 'AVAILABLE' : 'WITHHELD!'}
            </span>
          </div>

          {onAttestBranch &&
            snapshot.outcome.status === 'RUNNING' &&
            !snapshot.pendingInterrupt &&
            inspectedNode.slot > 0 && (
              <button
                type="button"
                onClick={() => onAttestBranch(inspectedNode.root)}
                className="terminal-btn px-2 py-0.5 text-[10px] text-crt-cyan border-crt-cyan/60"
              >
                [ATTEST TO THIS BRANCH]
              </button>
            )}
        </div>
      )}
    </section>
  );
}
