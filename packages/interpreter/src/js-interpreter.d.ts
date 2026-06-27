declare module "js-interpreter" {
  export default class Interpreter {
    constructor(code: string, initFunc?: (interpreter: Interpreter, globalObject: unknown) => void);
    globalObject: PseudoObject;
    stateStack: InterpreterState[];
    step(): boolean;
    getProperty(obj: PseudoObject, name: string | number): unknown;
    setProperty(obj: PseudoObject, name: string | number, value: unknown, descriptor?: unknown): unknown;
    setValueToScope(name: string, value: unknown): unknown;
  }

  export interface PseudoObject {
    class?: string;
    properties: Record<string, unknown>;
  }

  export interface InterpreterState {
    node?: AstNode;
  }

  export interface AstNode {
    type?: string;
    loc?: { start?: { line?: number } };
  }
}
