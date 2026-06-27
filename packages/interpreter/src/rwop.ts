/**
 * RWOp —— interpreter 内部的低层读写事件流（非跨模块契约）。
 *
 * 设计要点：身份追踪与事件提升都是对 RWOp[] 的纯函数，
 * 与"这条流怎么产生"解耦。MVP 阶段测试用手写 RWOp[]，
 * 后续由 JS-Interpreter 插桩（instrument.ts）产出同样的流。
 *
 * `stmt` 是单调递增的语句计数器：同一条源码语句内的多个读/写共享同一个 stmt，
 * swap / compare 识别器据此在"语句粒度"做模式匹配。
 */
export type RWOp =
  | { kind: "init"; container: string; values: number[]; line: number; scope: string }
  | { kind: "read"; container: string; index: number; line: number; stmt: number }
  | {
      kind: "write";
      container: string;
      index: number;
      value: number;
      line: number;
      stmt: number;
      scope: string;
    }
  | { kind: "scalar"; name: string; value: number; line: number; stmt: number; scope: string };
