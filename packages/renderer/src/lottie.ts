import type {
  Action,
  ComponentRegistry,
  DrawOp,
  LayoutResult,
  RenderResult,
  Snapshot,
  SnapshotLog,
  StageIR,
  StageNode,
  TimelineEntry,
} from "@onda/contracts";

const FRAME_STEP = 15;

interface CellPosition {
  frame: number;
  x: number;
  y: number;
}

interface RectTrackFrame {
  frame: number;
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
  stroke?: string;
}

interface TextTrackFrame {
  frame: number;
  x: number;
  y: number;
  text: string;
  size?: number;
  fill?: string;
  align?: "left" | "center" | "right";
  baseline?: "top" | "middle" | "bottom";
}

interface LineTrackFrame {
  frame: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke?: string;
}

interface PathTrackFrame {
  frame: number;
  d: string;
  fill?: string;
  stroke?: string;
}

interface ResolvedTimelineEntry {
  activationBeat: number;
  actions: Action[];
  order: number;
}

export function renderLottie(
  snapshots: SnapshotLog,
  stage: StageIR,
  layout: LayoutResult | LayoutResult[],
  registry: ComponentRegistry,
): RenderResult {
  const cellPositions = new Map<string, CellPosition[]>();
  const rectTracks = new Map<string, RectTrackFrame[]>();
  const textTracks = new Map<string, TextTrackFrame[]>();
  const lineTracks = new Map<string, LineTrackFrame[]>();
  const pathTracks = new Map<string, PathTrackFrame[]>();
  const unsupportedPaths: PathTrackFrame[] = [];
  const snapshotBeats = snapshotBeatsFor(stage, snapshots.length);
  const timeline = resolveTimeline(stage.timeline, snapshots, snapshotBeats);

  snapshots.forEach((snapshot, frame) => {
    const frameLayout = layoutForFrame(layout, frame);
    const beat = snapshotBeats[frame] ?? 0;

    for (const node of stage.nodes) {
      const component = registry.get(node.component);
      const rect = frameLayout.rects[node.id];
      if (!component || !rect) continue;
      const space = stage.spaces.find((item) => item.id === node.space);
      const drawable = component.render(readNodeData(node, snapshot, timeline, beat), node.style, rect, space);
      drawable.ops.forEach((op, opIndex) => {
        collectOp(node, op, opIndex, frame, cellPositions, rectTracks, textTracks, lineTracks, pathTracks);
      });
    }
  });

  const layers: object[] = [];
  let layerIndex = 1;
  for (const [trackId, frames] of rectTracks) {
    layers.push(createRectLayer(trackId, frames, layerIndex++, snapshots.length));
  }
  for (const [trackId, frames] of textTracks) {
    layers.push(createTextLayer(trackId, frames, layerIndex++, snapshots.length));
  }
  for (const [trackId, frames] of lineTracks) {
    layers.push(createLineLayer(trackId, frames, layerIndex++, snapshots.length));
  }
  for (const [trackId, frames] of pathTracks) {
    const parsedFrames = frames.map((frame) => ({ frame, vertices: parseSimplePath(frame.d) }));
    if (parsedFrames.some((item) => !item.vertices)) {
      unsupportedPaths.push(...frames);
      continue;
    }
    layers.push(createPathLayer(trackId, parsedFrames as Array<{ frame: PathTrackFrame; vertices: Array<[number, number]> }>, layerIndex++, snapshots.length));
  }

  const lottie = {
    v: "5.12.2",
    fr: 30,
    w: stage.canvas.width,
    h: stage.canvas.height,
    ip: 0,
    op: Math.max(1, snapshots.length * FRAME_STEP),
    bg: stage.canvas.background,
    layers,
  };

  return {
    frameCount: snapshots.length,
    durationMs: snapshots.length * 500,
    lottie,
    keyframeParams: {
      cellPositions: Object.fromEntries(cellPositions),
      rectTracks: Object.fromEntries(rectTracks),
      textTracks: Object.fromEntries(textTracks),
      lineTracks: Object.fromEntries(lineTracks),
      pathTracks: Object.fromEntries(pathTracks),
      unsupportedPaths,
    },
  };
}

function collectOp(
  node: StageNode,
  op: DrawOp,
  opIndex: number,
  frame: number,
  cellPositions: Map<string, CellPosition[]>,
  rectTracks: Map<string, RectTrackFrame[]>,
  textTracks: Map<string, TextTrackFrame[]>,
  lineTracks: Map<string, LineTrackFrame[]>,
  pathTracks: Map<string, PathTrackFrame[]>,
): void {
  if (op.op === "rect") {
    const trackId = op.cellId ?? `${node.id}:rect:${opIndex}`;
    pushTrack(rectTracks, trackId, {
      frame,
      x: op.x,
      y: op.y,
      w: op.w,
      h: op.h,
      fill: op.fill,
      stroke: op.stroke,
    });
    if (op.cellId) {
      pushTrack(cellPositions, op.cellId, { frame, x: op.x + op.w / 2, y: op.y + op.h / 2 });
    }
    return;
  }

  if (op.op === "text") {
    const trackId = op.cellId ? `${op.cellId}:text` : `${node.id}:text:${opIndex}`;
    pushTrack(textTracks, trackId, {
      frame,
      x: op.x,
      y: op.y,
      text: op.text,
      size: op.size,
      fill: op.fill,
      align: op.align,
      baseline: op.baseline,
    });
    return;
  }

  if (op.op === "line") {
    pushTrack(lineTracks, `${node.id}:line:${opIndex}`, { frame, x1: op.x1, y1: op.y1, x2: op.x2, y2: op.y2, stroke: op.stroke });
    return;
  }

  const pathFrame = { frame, d: op.d, fill: op.fill, stroke: op.stroke };
  pushTrack(pathTracks, `${node.id}:path:${opIndex}`, pathFrame);
}

function createRectLayer(trackId: string, frames: RectTrackFrame[], index: number, snapshotCount: number): object {
  const first = frames[0];
  return {
    ddd: 0,
    ind: index,
    ty: 4,
    nm: trackId,
    ks: transformKeyframes(
      frames.map((frame) => ({
        frame: frame.frame,
        x: frame.x + frame.w / 2,
        y: frame.y + frame.h / 2,
      })),
    ),
    shapes: [
      {
        ty: "rc",
        nm: `${trackId}-body`,
        s: {
          a: 1,
          k: frames.map((frame) => ({ t: frame.frame * FRAME_STEP, s: [round(frame.w), round(frame.h)] })),
        },
        p: { a: 0, k: [0, 0] },
        r: { a: 0, k: 4 },
      },
      { ty: "fl", c: { a: 0, k: colorToArray(first?.fill ?? "#38bdf8") }, o: { a: 0, k: 100 } },
      ...(first?.stroke ? [{ ty: "st", c: { a: 0, k: colorToArray(first.stroke) }, o: { a: 0, k: 100 }, w: { a: 0, k: 1 } }] : []),
    ],
    ip: 0,
    op: Math.max(1, snapshotCount * FRAME_STEP),
    st: 0,
    bm: 0,
  };
}

function createTextLayer(trackId: string, frames: TextTrackFrame[], index: number, snapshotCount: number): object {
  return {
    ddd: 0,
    ind: index,
    ty: 5,
    nm: trackId,
    ks: transformKeyframes(frames.map((frame) => ({ frame: frame.frame, x: frame.x, y: frame.y }))),
    t: {
      d: {
        k: frames.map((frame) => {
          const size = frame.size ?? 16;
          return {
            t: frame.frame * FRAME_STEP,
            s: {
              s: size,
              f: "Arial",
              t: frame.text,
              j: textJustification(frame.align),
              tr: 0,
              lh: size * 1.2,
              fc: colorToArray(frame.fill ?? "#ffffff").slice(0, 3),
            },
          };
        }),
      },
    },
    ip: 0,
    op: Math.max(1, snapshotCount * FRAME_STEP),
    st: 0,
    bm: 0,
  };
}

function createLineLayer(trackId: string, frames: LineTrackFrame[], index: number, snapshotCount: number): object {
  const first = frames[0];
  return {
    ddd: 0,
    ind: index,
    ty: 4,
    nm: trackId,
    ks: staticTransform(),
    shapes: [
      {
        ty: "sh",
        nm: `${trackId}-path`,
        ks: {
          a: 1,
          k: frames.map((frame) => ({
            t: frame.frame * FRAME_STEP,
            s: [{ i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]], v: [[round(frame.x1), round(frame.y1)], [round(frame.x2), round(frame.y2)]], c: false }],
          })),
        },
      },
      { ty: "st", c: { a: 0, k: colorToArray(first?.stroke ?? "#ffffff") }, o: { a: 0, k: 100 }, w: { a: 0, k: 2 } },
    ],
    ip: 0,
    op: Math.max(1, snapshotCount * FRAME_STEP),
    st: 0,
    bm: 0,
  };
}

function createPathLayer(
  trackId: string,
  frames: Array<{ frame: PathTrackFrame; vertices: Array<[number, number]> }>,
  index: number,
  snapshotCount: number,
): object {
  const first = frames[0]?.frame;
  return {
    ddd: 0,
    ind: index,
    ty: 4,
    nm: trackId,
    ks: staticTransform(),
    shapes: [
      {
        ty: "sh",
        nm: `${trackId}-path`,
        ks: {
          a: 1,
          k: frames.map(({ frame, vertices }) => ({
            t: frame.frame * FRAME_STEP,
            s: [
              {
                i: vertices.map(() => [0, 0]),
                o: vertices.map(() => [0, 0]),
                v: vertices.map(([x, y]) => [round(x), round(y)]),
                c: /z/i.test(frame.d),
              },
            ],
          })),
        },
      },
      ...(first?.fill ? [{ ty: "fl", c: { a: 0, k: colorToArray(first.fill) }, o: { a: 0, k: 100 } }] : []),
      ...(first?.stroke ? [{ ty: "st", c: { a: 0, k: colorToArray(first.stroke) }, o: { a: 0, k: 100 }, w: { a: 0, k: 2 } }] : []),
    ],
    ip: 0,
    op: Math.max(1, snapshotCount * FRAME_STEP),
    st: 0,
    bm: 0,
  };
}

function readNodeData(node: StageNode, snapshot: Snapshot, timeline: ResolvedTimelineEntry[], beat: number): unknown {
  const timelineText = narratorTextFor(node.id, timeline, beat);
  if (timelineText !== undefined) return timelineText;
  if (!node.channel) return undefined;
  return snapshot.points?.[node.channel] ?? snapshot.cells[node.channel] ?? snapshot.scalars[node.channel];
}

function layoutForFrame(layout: LayoutResult | LayoutResult[], index: number): LayoutResult {
  return Array.isArray(layout) ? layout[Math.min(index, layout.length - 1)] : layout;
}

function pushTrack<T>(tracks: Map<string, T[]>, trackId: string, frame: T): void {
  const list = tracks.get(trackId) ?? [];
  list.push(frame);
  tracks.set(trackId, list);
}

function transformKeyframes(frames: Array<{ frame: number; x: number; y: number }>): object {
  return {
    o: { a: 0, k: 100 },
    r: { a: 0, k: 0 },
    p: {
      a: 1,
      k: frames.map((frame) => ({
        t: frame.frame * FRAME_STEP,
        s: [round(frame.x), round(frame.y), 0],
      })),
    },
    a: { a: 0, k: [0, 0, 0] },
    s: { a: 0, k: [100, 100, 100] },
  };
}

function staticTransform(): object {
  return {
    o: { a: 0, k: 100 },
    r: { a: 0, k: 0 },
    p: { a: 0, k: [0, 0, 0] },
    a: { a: 0, k: [0, 0, 0] },
    s: { a: 0, k: [100, 100, 100] },
  };
}

function snapshotBeatsFor(stage: StageIR, snapshotCount: number): number[] {
  const durationBeats = Math.max(0, stage.clock?.durationBeats ?? Math.max(0, snapshotCount - 1));
  if (snapshotCount <= 1) return [0];
  return Array.from({ length: snapshotCount }, (_, index) => (durationBeats * index) / (snapshotCount - 1));
}

function resolveTimeline(entries: TimelineEntry[], snapshots: SnapshotLog, snapshotBeats: number[]): ResolvedTimelineEntry[] {
  return entries
    .flatMap((entry, order): ResolvedTimelineEntry[] => {
      if (entry.trigger.kind === "at") {
        return [{ activationBeat: entry.trigger.beat, actions: entry.actions, order }];
      }
      const triggerEvent = entry.trigger.event;
      const snapshotIndex = snapshots.findIndex((snapshot) => snapshot.events.some((event) => eventMatches(triggerEvent, snapshot, event.type)));
      if (snapshotIndex === -1) return [];
      return [{ activationBeat: snapshotBeats[snapshotIndex] ?? 0, actions: entry.actions, order }];
    })
    .sort((a, b) => a.activationBeat - b.activationBeat || a.order - b.order);
}

function eventMatches(trigger: string, snapshot: Snapshot, eventType: string): boolean {
  return trigger === eventType || trigger === `${snapshot.scope}.${eventType}`;
}

function narratorTextFor(nodeId: string, timeline: ResolvedTimelineEntry[], beat: number): string | undefined {
  let text: string | undefined;
  for (const entry of timeline) {
    if (entry.activationBeat > beat + 1e-9) continue;
    for (const action of entry.actions) {
      if (action.verb !== "say" || action.target !== nodeId) continue;
      text = actionText(action);
    }
  }
  return text;
}

function actionText(action: Action): string {
  const value = action.args?.text ?? action.args?.bubble ?? "";
  return typeof value === "string" ? value : String(value);
}

function textJustification(align: TextTrackFrame["align"]): number {
  if (align === "right") return 2;
  if (align === "center") return 1;
  return 0;
}

function parseSimplePath(d: string): Array<[number, number]> | undefined {
  const tokens = d.match(/[MLZmlz]|-?\d+(?:\.\d+)?/g);
  if (!tokens) return undefined;
  const vertices: Array<[number, number]> = [];
  let index = 0;
  while (index < tokens.length) {
    const command = tokens[index++];
    if (!command) return undefined;
    if (/z/i.test(command)) break;
    if (!/[ml]/i.test(command)) return undefined;
    const x = Number(tokens[index++]);
    const y = Number(tokens[index++]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
    vertices.push([x, y]);
  }
  return vertices.length >= 2 ? vertices : undefined;
}

function colorToArray(value: string): [number, number, number, number] {
  const match = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return [1, 1, 1, 1];
  const hex = match[1];
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((part) => `${part}${part}`)
          .join("")
      : hex;
  const numeric = Number.parseInt(full, 16);
  return [((numeric >> 16) & 255) / 255, ((numeric >> 8) & 255) / 255, (numeric & 255) / 255, 1];
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
