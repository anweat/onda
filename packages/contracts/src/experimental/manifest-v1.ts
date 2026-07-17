import { parseAnchorRefV1, type AnchorRefV1 } from "./anchor-v1.js";
import {
  failedResultV1,
  okResultV1,
  type DiagnosticPathV1,
  type ErrorDiagnosticV1,
  type JsonValueV1,
  type ResultV1,
  type WarningDiagnosticV1,
} from "./diagnostic-v1.js";

export interface ManifestV1 {
  beat?: number;
  spaces?: SpaceNodeV1[];
  items: ManifestItemV1[];
  script?: ScriptStepV1[];
  canvas?: CanvasV1;
}

export interface CanvasV1 { width: number; height: number; background?: string }

export interface ManifestItemV1 {
  id: string;
  kind: string;
  role: RoleV1;
  space?: string;
  bind?: string;
  style?: Record<string, JsonValueV1>;
}

export type RoleV1 =
  | "subject"
  | "overlay"
  | { companion: string; comparison?: never; annotation?: never; indicator?: never }
  | { comparison: string; companion?: never; annotation?: never; indicator?: never }
  | { annotation: AnchorRefV1; companion?: never; comparison?: never; indicator?: never }
  | { indicator: AnchorRefV1; companion?: never; comparison?: never; annotation?: never };

export type SpaceNodeV1 =
  | { id: string; adapter: "pixel"; config?: never }
  | { id: string; adapter: "cartesian2d"; config?: { xRange?: [number, number]; yRange?: [number, number] } };

export type ScriptStepV1 =
  | { at: number; on?: never; do: SayActionV1[] }
  | { on: string; at?: never; do: SayActionV1[] };

export interface SayActionV1 { verb: "say"; target: string; args: { text: string } }
export interface ManifestParseContextV1 { readonly path?: DiagnosticPathV1 }

const ROOT_FIELDS = ["beat", "spaces", "items", "script", "canvas"] as const;
const ITEM_FIELDS = ["id", "kind", "role", "space", "bind", "style"] as const;
const ROLE_FIELDS = ["companion", "comparison", "annotation", "indicator"] as const;
const LEGACY_VERBS = ["appear", "disappear", "move", "morph", "highlight", "wait", "focus"] as const;

export function parseManifestV1(input: unknown, context: ManifestParseContextV1 = {}): ResultV1<ManifestV1> {
  const path = [...(context.path ?? [])];
  if (!isRecord(input)) return invalid(path, lastString(path) ?? "manifest", "object", input);
  if (!hasOwn(input, "items")) return required([...path, "items"], "items");
  const unknown = firstUnknown(input, ROOT_FIELDS);
  if (unknown !== undefined) return unknownField(path, unknown, ROOT_FIELDS);

  const warnings: WarningDiagnosticV1[] = [];
  let beat: number | undefined;
  if (hasOwn(input, "beat")) {
    if (!isFiniteNonNegative(input.beat)) return invalid([...path, "beat"], "beat", "finite-non-negative-number", input.beat);
    beat = input.beat;
  }

  let spaces: SpaceNodeV1[] | undefined;
  if (hasOwn(input, "spaces")) {
    const result = parseSpaces(input.spaces, [...path, "spaces"]);
    if (!result.ok) return result;
    spaces = result.value; warnings.push(...result.diagnostics);
  }

  const itemsResult = parseItems(input.items, [...path, "items"]);
  if (!itemsResult.ok) return itemsResult;
  warnings.push(...itemsResult.diagnostics);

  let script: ScriptStepV1[] | undefined;
  if (hasOwn(input, "script")) {
    const result = parseScript(input.script, [...path, "script"]);
    if (!result.ok) return result;
    script = result.value; warnings.push(...result.diagnostics);
  }

  let canvas: CanvasV1 | undefined;
  if (hasOwn(input, "canvas")) {
    const result = parseCanvas(input.canvas, [...path, "canvas"]);
    if (!result.ok) return result;
    canvas = result.value; warnings.push(...result.diagnostics);
  }

  return okResultV1({
    ...(beat === undefined ? {} : { beat }),
    ...(spaces === undefined ? {} : { spaces }),
    items: itemsResult.value,
    ...(script === undefined ? {} : { script }),
    ...(canvas === undefined ? {} : { canvas }),
  }, warnings);
}

function parseSpaces(input: unknown, path: DiagnosticPathV1): ResultV1<SpaceNodeV1[]> {
  if (!Array.isArray(input)) return invalid(path, "spaces", "array", input);
  const output: SpaceNodeV1[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const itemPath = [...path, index];
    const space = input[index];
    if (!isRecord(space)) return invalid(itemPath, "space", "object", space);
    for (const field of ["id", "adapter"] as const) if (!hasOwn(space, field)) return required([...itemPath, field], field);
    const adapter = space.adapter;
    if (typeof adapter !== "string") return invalid([...itemPath, "adapter"], "adapter", "known-adapter", adapter);
    if (adapter === "geometry2d") return failure({ code: "AV1_MFT_SPACE_UNSUPPORTED", severity: "error", source: "capability", message: "geometry2d is not supported in ManifestV1.", path: [...itemPath, "adapter"], details: { adapter, supportedAdapters: ["pixel", "cartesian2d"] }, roadmapId: "AV1-P3-GEOMETRY" });
    if (adapter !== "pixel" && adapter !== "cartesian2d") return invalid([...itemPath, "adapter"], "adapter", "known-adapter", adapter);
    const allowed = adapter === "pixel" ? ["id", "adapter"] : ["id", "adapter", "config"];
    const unknown = firstUnknown(space, allowed);
    if (unknown !== undefined) return unknownField(itemPath, unknown, allowed);
    if (!isNonWhitespace(space.id)) return invalid([...itemPath, "id"], "id", "non-empty-string", space.id);
    if (adapter === "pixel") { output.push({ id: space.id, adapter }); continue; }
    let config: { xRange?: [number, number]; yRange?: [number, number] } | undefined;
    if (hasOwn(space, "config")) {
      if (!isRecord(space.config)) return invalid([...itemPath, "config"], "config", "object", space.config);
      const configUnknown = firstUnknown(space.config, ["xRange", "yRange"]);
      if (configUnknown !== undefined) return unknownField([...itemPath, "config"], configUnknown, ["xRange", "yRange"]);
      config = {};
      for (const field of ["xRange", "yRange"] as const) if (hasOwn(space.config, field)) {
        const pair = space.config[field];
        if (!isFinitePair(pair)) return invalid([...itemPath, "config", field], field, "finite-number-pair", pair);
        config[field] = [pair[0], pair[1]];
      }
    }
    output.push({ id: space.id, adapter, ...(config === undefined ? {} : { config }) });
  }
  return okResultV1(output);
}

function parseItems(input: unknown, path: DiagnosticPathV1): ResultV1<ManifestItemV1[]> {
  if (!Array.isArray(input)) return invalid(path, "items", "array", input);
  if (input.length === 0) return invalid(path, "items", "non-empty-array", input);
  const output: ManifestItemV1[] = [];
  const warnings: WarningDiagnosticV1[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const itemPath = [...path, index]; const item = input[index];
    if (!isRecord(item)) return invalid(itemPath, "item", "object", item);
    for (const field of ["id", "kind", "role"] as const) if (!hasOwn(item, field)) return required([...itemPath, field], field);
    const unknown = firstUnknown(item, ITEM_FIELDS);
    if (unknown !== undefined) return unknownField(itemPath, unknown, ITEM_FIELDS);
    if (!isNonWhitespace(item.id)) return invalid([...itemPath, "id"], "id", "non-empty-string", item.id);
    if (!isNonWhitespace(item.kind)) return invalid([...itemPath, "kind"], "kind", "non-empty-string", item.kind);
    const roleResult = parseRole(item.role, [...itemPath, "role"]);
    if (!roleResult.ok) return roleResult;
    warnings.push(...roleResult.diagnostics);
    if (hasOwn(item, "space") && !isNonWhitespace(item.space)) return invalid([...itemPath, "space"], "space", "non-empty-string", item.space);
    if (hasOwn(item, "bind") && (!isNonWhitespace(item.bind) || item.bind.startsWith("snapshot."))) return invalid([...itemPath, "bind"], "bind", "direct-channel", item.bind);
    let style: Record<string, JsonValueV1> | undefined;
    if (hasOwn(item, "style")) {
      const result = cloneStyle(item.style, [...itemPath, "style"]);
      if (!result.ok) return result;
      style = result.value;
    }
    output.push({ id: item.id, kind: item.kind, role: roleResult.value, ...(hasOwn(item, "space") ? { space: item.space as string } : {}), ...(hasOwn(item, "bind") ? { bind: item.bind as string } : {}), ...(style === undefined ? {} : { style }) });
  }
  return okResultV1(output, warnings);
}

function parseRole(input: unknown, path: DiagnosticPathV1): ResultV1<RoleV1> {
  if (input === "subject" || input === "overlay") return okResultV1(input);
  if (!isRecord(input)) return invalid(path, "role", "known-role", input);
  const keys = Object.keys(input); const variants = keys.filter((key) => ROLE_FIELDS.includes(key as typeof ROLE_FIELDS[number]));
  if (variants.length === 0) return invalid(path, "role", "known-role", input);
  const unknown = keys.find((key) => !ROLE_FIELDS.includes(key as typeof ROLE_FIELDS[number]));
  if (unknown !== undefined) return unknownField(path, unknown, ROLE_FIELDS);
  if (variants.length !== 1) return invalid(path, "role", "known-role", input);
  const variant = variants[0] as typeof ROLE_FIELDS[number]; const value = input[variant];
  if (variant === "companion" || variant === "comparison") {
    if (!isNonWhitespace(value)) return invalid(path, "role", "known-role", input);
    return okResultV1(variant === "companion" ? { companion: value } : { comparison: value });
  }
  const anchor = parseAnchorRefV1(value, { path: [...path, variant] });
  if (!anchor.ok) return anchor;
  return okResultV1(variant === "annotation" ? { annotation: anchor.value } : { indicator: anchor.value }, anchor.diagnostics);
}

function parseScript(input: unknown, path: DiagnosticPathV1): ResultV1<ScriptStepV1[]> {
  if (!Array.isArray(input)) return invalid(path, "script", "array", input);
  const output: ScriptStepV1[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const stepPath = [...path, index]; const step = input[index];
    if (!isRecord(step)) return invalid(stepPath, "step", "object", step);
    if (!hasOwn(step, "do")) return required([...stepPath, "do"], "do");
    const hasAt = hasOwn(step, "at"); const hasOn = hasOwn(step, "on");
    if (!hasAt && !hasOn) return required(stepPath, "trigger", ["at", "on"]);
    if (hasAt && hasOn) return invalid(stepPath, "trigger", "exactly-one-trigger", step);
    const allowed = hasAt ? ["at", "do"] : ["on", "do"];
    const unknown = firstUnknown(step, allowed);
    if (unknown !== undefined) return unknownField(stepPath, unknown, allowed);
    if (hasAt && !isFiniteNonNegative(step.at)) return invalid([...stepPath, "at"], "at", "finite-non-negative-number", step.at);
    if (hasOn && !isNonWhitespace(step.on)) return invalid([...stepPath, "on"], "on", "non-empty-string", step.on);
    const actions = parseActions(step.do, [...stepPath, "do"]);
    if (!actions.ok) return actions;
    output.push(hasAt ? { at: step.at as number, do: actions.value } : { on: step.on as string, do: actions.value });
  }
  return okResultV1(output);
}

function parseActions(input: unknown, path: DiagnosticPathV1): ResultV1<SayActionV1[]> {
  if (!Array.isArray(input)) return invalid(path, "do", "array", input);
  const output: SayActionV1[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const actionPath = [...path, index]; const action = input[index];
    if (!isRecord(action)) return invalid(actionPath, "action", "object", action);
    for (const field of ["verb", "target", "args"] as const) if (!hasOwn(action, field)) return required([...actionPath, field], field);
    if (typeof action.verb !== "string") return invalid([...actionPath, "verb"], "verb", "known-verb", action.verb);
    if ((LEGACY_VERBS as readonly string[]).includes(action.verb)) return failure({ code: "AV1_MFT_ACTION_UNSUPPORTED", severity: "error", source: "capability", message: `${action.verb} is not supported in ManifestV1.`, path: [...actionPath, "verb"], details: { verb: action.verb as typeof LEGACY_VERBS[number], supportedVerbs: ["say"] }, roadmapId: "AV1-P4-RENDER-ACTIONS" });
    if (action.verb !== "say") return invalid([...actionPath, "verb"], "verb", "known-verb", action.verb);
    const unknown = firstUnknown(action, ["verb", "target", "args"]);
    if (unknown !== undefined) return unknownField(actionPath, unknown, ["verb", "target", "args"]);
    if (!isNonWhitespace(action.target)) return invalid([...actionPath, "target"], "target", "non-empty-string", action.target);
    if (!isRecord(action.args)) return invalid([...actionPath, "args"], "args", "object", action.args);
    if (!hasOwn(action.args, "text")) return required([...actionPath, "args", "text"], "text");
    const argsUnknown = firstUnknown(action.args, ["text"]);
    if (argsUnknown !== undefined) return unknownField([...actionPath, "args"], argsUnknown, ["text"]);
    if (typeof action.args.text !== "string") return invalid([...actionPath, "args", "text"], "text", "string", action.args.text);
    output.push({ verb: "say", target: action.target, args: { text: action.args.text } });
  }
  return okResultV1(output);
}

function parseCanvas(input: unknown, path: DiagnosticPathV1): ResultV1<CanvasV1> {
  if (!isRecord(input)) return invalid(path, "canvas", "object", input);
  for (const field of ["width", "height"] as const) if (!hasOwn(input, field)) return required([...path, field], field);
  const unknown = firstUnknown(input, ["width", "height", "background"]);
  if (unknown !== undefined) return unknownField(path, unknown, ["width", "height", "background"]);
  for (const field of ["width", "height"] as const) if (typeof input[field] !== "number" || !Number.isSafeInteger(input[field]) || input[field] <= 0) return invalid([...path, field], field, "positive-safe-integer", input[field]);
  if (hasOwn(input, "background") && !isNonWhitespace(input.background)) return invalid([...path, "background"], "background", "non-empty-string", input.background);
  return okResultV1({ width: input.width as number, height: input.height as number, ...(hasOwn(input, "background") ? { background: input.background as string } : {}) });
}

interface AncestorLink { value: object; parent?: AncestorLink }

function cloneStyle(input: unknown, path: DiagnosticPathV1): ResultV1<Record<string, JsonValueV1>> {
  if (!isPlainObject(input)) return invalid(path, "style", "json-object", input);
  interface Task {
    input: unknown;
    path: DiagnosticPathV1;
    ancestors?: AncestorLink;
    assign(value: JsonValueV1): void;
  }
  let root: JsonValueV1 | undefined;
  const tasks: Task[] = [{ input, path, assign: (value) => { root = value; } }];
  while (tasks.length > 0) {
    const task = tasks.pop()!;
    const value = task.input;
    if (value === null || typeof value === "string" || typeof value === "boolean") { task.assign(value); continue; }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return invalid(task.path, "style", "json-value", value);
      task.assign(value); continue;
    }
    if (typeof value !== "object") return invalid(task.path, "style", "json-value", value);
    if (hasAncestor(task.ancestors, value)) return invalid(task.path, "style", "json-value", value);
    if (!Array.isArray(value) && !isPlainObject(value)) return invalid(task.path, "style", "json-value", value);

    const children = jsonChildren(value, task.path);
    if (!children.ok) return children;
    const output: JsonValueV1[] | Record<string, JsonValueV1> = Array.isArray(value)
      ? new Array(value.length)
      : Object.create(Object.getPrototypeOf(value) === null ? null : Object.prototype);
    task.assign(output);
    const ancestors: AncestorLink = { value, parent: task.ancestors };
    for (let index = children.value.length - 1; index >= 0; index -= 1) {
      const child = children.value[index]!;
      tasks.push({
        input: child.value,
        path: child.path,
        ancestors,
        assign: (cloned) => {
          Object.defineProperty(output, child.key, {
            value: cloned,
            enumerable: true,
            configurable: true,
            writable: true,
          });
        },
      });
    }
  }
  return okResultV1(root as Record<string, JsonValueV1>);
}

function jsonChildren(
  value: object,
  path: DiagnosticPathV1,
): ResultV1<Array<{ key: string; value: unknown; path: DiagnosticPathV1 }>> {
  const ownKeys = Reflect.ownKeys(value);
  const keys = Array.isArray(value)
    ? ownKeys.filter((key) => key !== "length")
    : ownKeys;
  if (keys.some((key) => typeof key !== "string")) return invalid(path, "style", "json-value", undefined);
  if (Array.isArray(value)) {
    if (keys.length !== value.length || keys.some((key, index) => key !== String(index))) {
      return invalid(path, "style", "json-value", undefined);
    }
  }
  const children: Array<{ key: string; value: unknown; path: DiagnosticPathV1 }> = [];
  for (const key of keys as string[]) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    const segment = Array.isArray(value) ? Number(key) : key;
    const childPath = [...path, segment];
    if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) {
      return invalid(childPath, "style", "json-value", undefined);
    }
    children.push({ key, value: descriptor.value, path: childPath });
  }
  return okResultV1(children);
}

function hasAncestor(ancestor: AncestorLink | undefined, value: object): boolean {
  let current = ancestor;
  while (current) {
    if (current.value === value) return true;
    current = current.parent;
  }
  return false;
}

type MftConstraint = Extract<ErrorDiagnosticV1<"AV1_MFT_VALUE_INVALID">["details"], { constraint: unknown }>["constraint"];
function required(path: DiagnosticPathV1, field: string, oneOf?: ["at", "on"]): ResultV1<never> { return failure({ code: "AV1_MFT_FIELD_REQUIRED", severity: "error", source: "parser", message: `${field} is required.`, path: [...path], details: { field, ...(oneOf ? { oneOf } : {}) } }); }
function unknownField(path: DiagnosticPathV1, field: string, allowedFields: readonly string[]): ResultV1<never> { return failure({ code: "AV1_MFT_FIELD_UNKNOWN", severity: "error", source: "parser", message: `Unknown manifest field ${field}.`, path: [...path, field], details: { field, allowedFields: [...allowedFields] } }); }
function invalid(path: DiagnosticPathV1, field: string, constraint: MftConstraint, actual: unknown): ResultV1<never> { const normalized = optionalActual(actual); return failure({ code: "AV1_MFT_VALUE_INVALID", severity: "error", source: "parser", message: `${field} does not satisfy ${constraint}.`, path: [...path], details: { field, constraint, receivedType: receivedType(actual), ...(normalized === undefined ? {} : { actual: normalized }) } }); }
function failure<T>(diagnostic: ErrorDiagnosticV1): ResultV1<T> { return failedResultV1<T>(diagnostic); }
function firstUnknown(record: Record<string, unknown>, allowed: readonly string[]): string | undefined { return Object.keys(record).find((field) => !allowed.includes(field)); }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function isPlainObject(value: unknown): value is Record<string, unknown> { if (!isRecord(value)) return false; const prototype = Object.getPrototypeOf(value); return prototype === Object.prototype || prototype === null; }
function hasOwn(record: Record<string, unknown>, field: string): boolean { return Object.prototype.hasOwnProperty.call(record, field); }
function isNonWhitespace(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0; }
function isFiniteNonNegative(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value) && value >= 0; }
function isFinitePair(value: unknown): value is [number, number] {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 3 || keys[0] !== "0" || keys[1] !== "1" || keys[2] !== "length") return false;
  for (const key of ["0", "1"] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) return false;
    if (typeof descriptor.value !== "number" || !Number.isFinite(descriptor.value)) return false;
  }
  return true;
}
function lastString(path: DiagnosticPathV1): string | undefined { for (let index = path.length - 1; index >= 0; index -= 1) if (typeof path[index] === "string") return path[index] as string; return undefined; }
function receivedType(value: unknown): string { if (value === null) return "null"; if (Array.isArray(value)) return "array"; return typeof value; }
function optionalActual(value: unknown): JsonValueV1 | undefined { if (typeof value === "number" && !Number.isFinite(value)) return Number.isNaN(value) ? "NaN" : value > 0 ? "Infinity" : "-Infinity"; if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value; return undefined; }
