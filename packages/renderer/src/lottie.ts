import type {
  ComponentRegistry,
  DrawOp,
  LayoutResult,
  Rect,
  RenderResult,
  Snapshot,
  SnapshotLog,
  StageIR,
  StageNode,
} from "@onda/contracts";

interface CellPosition {
  frame: number;
  x: number;
  y: number;
}

export function renderLottie(
  snapshots: SnapshotLog,
  stage: StageIR,
  layout: LayoutResult,
  registry: ComponentRegistry,
): RenderResult {
  const positions = new Map<string, CellPosition[]>();

  snapshots.forEach((snapshot, frame) => {
    for (const node of stage.nodes) {
      const component = registry.get(node.component);
      const rect = layout.rects[node.id];
      if (!component || !rect) continue;
      const drawable = component.render(readNodeData(node, snapshot), node.style, rect);
      for (const op of drawable.ops) {
        if (!("cellId" in op) || !op.cellId) continue;
        const center = opCenter(op);
        if (!center) continue;
        const list = positions.get(op.cellId) ?? [];
        list.push({ frame, x: center.x, y: center.y });
        positions.set(op.cellId, list);
      }
    }
  });

  const layers = [...positions.entries()].map(([cellId, frames], index) => ({
    ddd: 0,
    ind: index + 1,
    ty: 4,
    nm: cellId,
    ks: {
      o: { a: 0, k: 100 },
      r: { a: 0, k: 0 },
      p: {
        a: 1,
        k: frames.map((position) => ({
          t: position.frame * 15,
          s: [round(position.x), round(position.y), 0],
        })),
      },
      a: { a: 0, k: [0, 0, 0] },
      s: { a: 0, k: [100, 100, 100] },
    },
    shapes: [
      {
        ty: "rc",
        nm: `${cellId}-body`,
        s: { a: 0, k: [36, 80] },
        p: { a: 0, k: [0, 0] },
        r: { a: 0, k: 4 },
      },
      { ty: "fl", c: { a: 0, k: [0.22, 0.74, 0.97, 1] }, o: { a: 0, k: 100 } },
    ],
    ip: 0,
    op: Math.max(1, snapshots.length * 15),
    st: 0,
    bm: 0,
  }));

  const lottie = {
    v: "5.12.2",
    fr: 30,
    w: stage.canvas.width,
    h: stage.canvas.height,
    ip: 0,
    op: Math.max(1, snapshots.length * 15),
    bg: stage.canvas.background,
    layers,
  };

  return {
    frameCount: snapshots.length,
    durationMs: snapshots.length * 500,
    lottie,
    keyframeParams: { cellPositions: Object.fromEntries(positions) },
  };
}

function readNodeData(node: StageNode, snapshot: Snapshot): unknown {
  if (!node.channel) return undefined;
  return snapshot.cells[node.channel] ?? snapshot.scalars[node.channel];
}

function opCenter(op: DrawOp): { x: number; y: number } | undefined {
  if (op.op === "rect") return { x: op.x + op.w / 2, y: op.y + op.h / 2 };
  return undefined;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
