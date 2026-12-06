/**
 * Standalone test for filtering and cost estimation.
 * Run with: npx tsx test/filter-cost.test.ts
 */
import { loadConfig } from "../src/config";
import { estimateCost } from "../src/cost";
import { parseLevel, shouldForward } from "../src/filter";
import { transformTailEvent } from "../src/transformer";
import type { Env, TailItem } from "../src/types";

const env = (extra: Partial<Env> = {}): Env => ({ FLARELOG_API_KEY: "fl_test", ...extra });

const item = (overrides: Partial<TailItem> = {}): TailItem => ({
  scriptName: "api",
  eventTimestamp: 1781000000000,
  event: null,
  logs: [
    { timestamp: 1781000000001, level: "log", message: ["hello"] },
    { timestamp: 1781000000002, level: "warn", message: ["slow"] },
  ],
  exceptions: [],
  outcome: "ok",
  cpuTime: 4,
  memoryUsage: 1_000_000,
  duration: 9,
  ...overrides,
});

const forwarded = (config: ReturnType<typeof loadConfig>, t: TailItem) =>
  transformTailEvent(t).filter((e) => shouldForward(e, config));

// ─── Test 1: one outcome entry per invocation, no separate performance entry ─
const t1 = () => {
  const entries = transformTailEvent(item());
  const withCost = entries.filter((e) => "cpuTime" in e.metadata);
  if (withCost.length !== 1) throw new Error(`expected 1 entry with CPU data, got ${withCost.length}`);
  if (entries.some((e) => e.source.endsWith(":performance"))) throw new Error("performance entry should be gone");
  console.log("✓ Test 1: one entry per invocation carries CPU, memory and cost");
};

// ─── Test 2: default (WARN) skips successful requests and console.log ───────
const t2 = () => {
  const out = forwarded(loadConfig(env()), item());
  const sources = out.map((e) => `${e.source}/${e.level}`);
  if (JSON.stringify(sources) !== JSON.stringify(["api:console/WARN"])) {
    throw new Error(`default should forward only the warning, got ${JSON.stringify(sources)}`);
  }
  console.log("✓ Test 2: default sends warnings and errors only (0 logs for a clean request)");
};

// ─── Test 3: failures always get through at the default level ───────────────
const t3 = () => {
  const out = forwarded(
    loadConfig(env()),
    item({ outcome: "exception", logs: [], exceptions: [{ timestamp: 1, name: "Error", message: "boom", stack: "Error: boom" }] })
  );
  const kinds = out.map((e) => e.source).sort();
  if (JSON.stringify(kinds) !== JSON.stringify(["api:exception", "api:outcome"])) {
    throw new Error(`expected exception and outcome, got ${JSON.stringify(kinds)}`);
  }
  const cpu = forwarded(loadConfig(env()), item({ outcome: "exceededCpu", logs: [] }));
  if (cpu.length !== 1 || cpu[0].level !== "ERROR") throw new Error("exceededCpu should be sent as an error");
  console.log("✓ Test 3: exceptions and failed outcomes are sent at the default level");
};

// ─── Test 4: MIN_LOG_LEVEL=info sends every request, once ───────────────────
const t4 = () => {
  const out = forwarded(loadConfig(env({ MIN_LOG_LEVEL: "info" })), item());
  const outcomes = out.filter((e) => e.source === "api:outcome");
  if (outcomes.length !== 1) throw new Error(`expected 1 outcome entry, got ${outcomes.length}`);
  if (out.length !== 3) throw new Error(`expected log, warn and outcome, got ${out.length}`);
  console.log("✓ Test 4: MIN_LOG_LEVEL=info sends each request's outcome once");
};

// ─── Test 5: FORWARD_* switches ──────────────────────────────────────────────
const t5 = () => {
  const config = loadConfig(
    env({ MIN_LOG_LEVEL: "debug", FORWARD_CONSOLE_LOGS: "false", FORWARD_OUTCOMES: "false", FORWARD_EXCEPTIONS: "false" })
  );
  const out = forwarded(config, item({ exceptions: [{ timestamp: 1, name: "Error", message: "x" }] }));
  if (out.length !== 0) throw new Error(`all switches off should send nothing, got ${out.map((e) => e.source)}`);
  console.log("✓ Test 5: FORWARD_CONSOLE_LOGS, FORWARD_EXCEPTIONS and FORWARD_OUTCOMES are applied");
};

// ─── Test 6: level parsing ───────────────────────────────────────────────────
const t6 = () => {
  const cases: [string | undefined, string][] = [
    [undefined, "WARN"], ["warn", "WARN"], ["INFO", "INFO"], ["log", "INFO"], ["error", "ERROR"], ["nonsense", "WARN"],
  ];
  for (const [raw, want] of cases) {
    if (parseLevel(raw) !== want) throw new Error(`parseLevel(${raw}) = ${parseLevel(raw)}, want ${want}`);
  }
  console.log("✓ Test 6: MIN_LOG_LEVEL parsing (unknown values fall back to WARN)");
};

// ─── Test 7: cost uses Cloudflare's list price ($0.02 per million CPU-ms) ───
const t7 = () => {
  const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 1e-15;
  // 100 ms CPU: $0.30/1M requests + 100 × $0.02/1M CPU-ms = $0.0000003 + $0.000002
  if (!near(estimateCost(100, "paid"), 0.0000023)) throw new Error(`100ms: ${estimateCost(100, "paid")}`);
  if (!near(estimateCost(1, "paid"), 0.00000032)) throw new Error(`1ms: ${estimateCost(1, "paid")}`);
  if (estimateCost(100, "free") !== undefined) throw new Error("free tier should have no cost");
  if (estimateCost(undefined, "paid") !== undefined) throw new Error("no CPU time should have no cost");
  console.log("✓ Test 7: cost = $0.30 per million requests + $0.02 per million CPU-ms");
};

let pass = 0, fail = 0;
for (const test of [t1, t2, t3, t4, t5, t6, t7]) {
  try { test(); pass++; } catch (err) { console.error("✗ FAIL:", (err as Error).message); fail++; }
}
console.log(`\n${pass}/${pass + fail} tests passed`);
process.exit(fail > 0 ? 1 : 0);
