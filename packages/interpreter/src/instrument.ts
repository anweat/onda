import Interpreter, { type AstNode, type PseudoObject } from "js-interpreter";
import type { SnapshotLog, WatchConfig } from "@onda/contracts";
import { traceWithPlan } from "./trace.js";
import type { RWOp } from "./rwop.js";
import {
  importLegacyTraceWatchPlan,
  type TraceWatchPlan,
} from "./watch-plan.js";

interface InstrumentedInterpreter extends Interpreter {
  __onda?: InstrumentState;
}

interface InstrumentState {
  ops: RWOp[];
  plan: TraceWatchPlan;
  arrayNames: WeakMap<PseudoObject, string>;
  arrayValues: Map<string, number[]>;
  statementIds: WeakMap<AstNode, number>;
  nextStmt: number;
  pendingWrite?: PendingWrite;
}

interface PendingWrite {
  op: Extract<RWOp, { kind: "write" }>;
  oldValue: number;
  oldValues: number[];
}

const MAX_STEPS = 100_000;

export class InterpreterStepLimitError extends Error {
  constructor() {
    super(`Interpreter exceeded ${MAX_STEPS} steps.`);
    this.name = "InterpreterStepLimitError";
  }
}

export function traceCode(code: string, watch: WatchConfig): SnapshotLog {
  return traceCodeWithPlan(code, importLegacyTraceWatchPlan(watch));
}

export function traceCodeOps(code: string, watch: WatchConfig): RWOp[] {
  return traceCodeOpsWithPlan(code, importLegacyTraceWatchPlan(watch));
}

export function traceCodeWithPlan(code: string, plan: TraceWatchPlan): SnapshotLog {
  return traceWithPlan(traceCodeOpsWithPlan(code, plan), plan);
}

export function traceCodeOpsWithPlan(code: string, plan: TraceWatchPlan): RWOp[] {
  const interpreter = new Interpreter(code) as InstrumentedInterpreter;
  installInstrumentation(interpreter, plan);

  let steps = 0;
  while (interpreter.step()) {
    steps++;
    if (steps > MAX_STEPS) {
      throw new InterpreterStepLimitError();
    }
  }

  flushPendingWrite(interpreter.__onda!);
  return interpreter.__onda!.ops;
}

function installInstrumentation(interpreter: InstrumentedInterpreter, plan: TraceWatchPlan): void {
  const state: InstrumentState = {
    ops: [],
    plan,
    arrayNames: new WeakMap(),
    arrayValues: new Map(),
    statementIds: new WeakMap(),
    nextStmt: 1,
  };
  interpreter.__onda = state;

  const originalSetValueToScope = interpreter.setValueToScope.bind(interpreter);
  interpreter.setValueToScope = (name: string, value: unknown): unknown => {
    const result = originalSetValueToScope(name, value);
    if (!isWatched(name, state.plan)) return result;

    const line = currentLine(interpreter);
    const scope = currentScope(state.plan);
    if (isPseudoArray(value)) {
      const values = pseudoArrayToNumbers(value);
      if (!state.arrayNames.has(value)) {
        state.arrayNames.set(value, name);
        state.arrayValues.set(name, values);
        state.ops.push({ kind: "init", container: name, values: [...values], line, scope });
      }
      return result;
    }

    if (typeof value === "number" && Number.isFinite(value)) {
      flushPendingWrite(state);
      state.ops.push({ kind: "scalar", name, value, line, stmt: currentStatementId(interpreter, state), scope });
    }
    return result;
  };

  const originalGetProperty = interpreter.getProperty.bind(interpreter);
  interpreter.getProperty = (obj: PseudoObject, name: string | number): unknown => {
    const value = originalGetProperty(obj, name);
    const container = state.arrayNames.get(obj);
    const index = numericIndex(name);
    if (container && index !== undefined) {
      flushPendingWrite(state);
      state.ops.push({ kind: "read", container, index, line: currentLine(interpreter), stmt: currentStatementId(interpreter, state) });
    }
    return value;
  };

  const originalSetProperty = interpreter.setProperty.bind(interpreter);
  interpreter.setProperty = (obj: PseudoObject, name: string | number, value: unknown, descriptor?: unknown): unknown => {
    if (typeof name === "string" && isWatched(name, state.plan) && isPseudoArray(value) && !state.arrayNames.has(value)) {
      const values = pseudoArrayToNumbers(value);
      state.arrayNames.set(value, name);
      state.arrayValues.set(name, values);
      state.ops.push({ kind: "init", container: name, values: [...values], line: currentLine(interpreter), scope: currentScope(state.plan) });
    }

    const container = state.arrayNames.get(obj);
    const index = numericIndex(name);
    if (container && index !== undefined && typeof value === "number" && Number.isFinite(value)) {
      recordArrayWrite(interpreter, state, container, index, value);
    }
    return originalSetProperty(obj, name, value, descriptor);
  };
}

function recordArrayWrite(
  interpreter: Interpreter,
  state: InstrumentState,
  container: string,
  index: number,
  value: number,
): void {
  const values = state.arrayValues.get(container);
  if (!values) return;

  const line = currentLine(interpreter);
  const scope = currentScope(state.plan);
  const oldValue = values[index];
  const stmt = currentStatementId(interpreter, state);
  const op: Extract<RWOp, { kind: "write" }> = { kind: "write", container, index, value, line, stmt, scope };

  if (state.pendingWrite) {
    const pending = state.pendingWrite;
    const oldValues = pending.oldValues;
    const sameContainer = pending.op.container === container;
    const differentIndex = pending.op.index !== index;
    const reciprocal =
      sameContainer &&
      differentIndex &&
      pending.op.value === oldValues[index] &&
      value === pending.oldValue;

    if (reciprocal) {
      const groupedStmt = pending.op.stmt;
      state.ops.push(pending.op, { ...op, stmt: groupedStmt });
      values[pending.op.index] = pending.op.value;
      values[index] = value;
      state.pendingWrite = undefined;
      return;
    }

    flushPendingWrite(state);
  }

  state.pendingWrite = { op, oldValue, oldValues: [...values] };
}

function flushPendingWrite(state: InstrumentState): void {
  const pending = state.pendingWrite;
  if (!pending) return;
  state.ops.push(pending.op);
  const values = state.arrayValues.get(pending.op.container);
  if (values) values[pending.op.index] = pending.op.value;
  state.pendingWrite = undefined;
}

function isWatched(name: string, plan: TraceWatchPlan): boolean {
  return Object.prototype.hasOwnProperty.call(plan.variables, name);
}

function isPseudoArray(value: unknown): value is PseudoObject {
  return typeof value === "object" && value !== null && (value as PseudoObject).class === "Array";
}

function pseudoArrayToNumbers(array: PseudoObject): number[] {
  const length = Number(array.properties.length ?? 0);
  const values: number[] = [];
  for (let i = 0; i < length; i++) {
    const value = array.properties[String(i)];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error("MVP interpreter only supports numeric watched arrays.");
    }
    values.push(value);
  }
  return values;
}

function numericIndex(name: string | number): number | undefined {
  if (typeof name === "number" && Number.isInteger(name) && name >= 0) return name;
  if (typeof name !== "string" || !/^(0|[1-9]\d*)$/.test(name)) return undefined;
  return Number(name);
}

function currentLine(interpreter: Interpreter): number {
  const node = currentStatementNode(interpreter) ?? interpreter.stateStack.at(-1)?.node;
  return node?.loc?.start?.line ?? 0;
}

function currentStatementId(interpreter: Interpreter, state: InstrumentState): number {
  const node = currentStatementNode(interpreter) ?? interpreter.stateStack.at(-1)?.node;
  if (!node) return state.nextStmt++;
  const existing = state.statementIds.get(node);
  if (existing) return existing;
  const id = state.nextStmt++;
  state.statementIds.set(node, id);
  return id;
}

function currentStatementNode(interpreter: Interpreter): AstNode | undefined {
  for (let i = interpreter.stateStack.length - 1; i >= 0; i--) {
    const node = interpreter.stateStack[i].node;
    if (!node?.type) continue;
    if (node.type.endsWith("Statement") || node.type === "VariableDeclaration") return node;
  }
  return undefined;
}

function currentScope(plan: TraceWatchPlan): string {
  return plan.scope.entry;
}
