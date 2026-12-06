/**
 * Standalone test for the tail-event transformer.
 * Run with: npx tsx test/transformer.test.ts
 *
 * Verifies that stack traces from tail events (source-mapped by Cloudflare when
 * the Worker is deployed with source maps) reach FlareLog under the `stack`
 * key, which is where the FlareLog dashboard reads them from.
 */
import { transformTailEvent } from "../src/transformer";
import { encodeOtlpLogs } from "../src/otlp-encoder";
import type { TailItem } from "../src/types";

const STACK = "TypeError: Cannot read properties of undefined (reading 'id')\n    at getUser (src/users.ts:42:17)\n    at handler (src/index.ts:10:5)";

const baseItem = (overrides: Partial<TailItem>): TailItem => ({
  scriptName: "checkout-api",
  eventTimestamp: 1781000000000,
  event: null,
  logs: [],
  exceptions: [],
  outcome: "ok",
  ...overrides,
});

// ─── Test 1: uncaught exception keeps its stack ──────────────────────────────
const t1 = () => {
  const entries = transformTailEvent(
    baseItem({
      outcome: "exception",
      exceptions: [{ timestamp: 1781000000001, name: "TypeError", message: "Cannot read properties of undefined (reading 'id')", stack: STACK }],
    })
  );
  const ex = entries.find((e) => e.source === "checkout-api:exception");
  if (!ex) throw new Error("no exception entry");
  if (ex.metadata.stack !== STACK) throw new Error(`stack missing from exception metadata: ${JSON.stringify(ex.metadata)}`);
  if (ex.metadata.exceptionName !== "TypeError") throw new Error("exceptionName changed");
  console.log("✓ Test 1: exception stack forwarded as metadata.stack");
};

// ─── Test 2: exception without a stack adds no stack key ─────────────────────
const t2 = () => {
  const entries = transformTailEvent(
    baseItem({ outcome: "exception", exceptions: [{ timestamp: 1781000000001, name: "Error", message: "boom" }] })
  );
  const ex = entries.find((e) => e.source === "checkout-api:exception")!;
  if ("stack" in ex.metadata) throw new Error("stack key should be absent when the tail event has none");
  console.log("✓ Test 2: no stack key when the exception has no stack");
};

// ─── Test 3: console.error("msg", err) keeps the error's stack ───────────────
const t3 = () => {
  const entries = transformTailEvent(
    baseItem({
      logs: [
        {
          timestamp: 1781000000002,
          level: "error",
          message: ["checkout failed:", { name: "TypeError" }],
          errorInfo: [null, { name: "TypeError", message: "Cannot read properties of undefined (reading 'id')", stack: STACK }],
        },
        { timestamp: 1781000000003, level: "log", message: ["hello"] },
      ],
    })
  );
  const [errLog, plainLog] = entries.filter((e) => e.source === "checkout-api:console");
  if (errLog.metadata.stack !== STACK) throw new Error(`console.error stack missing: ${JSON.stringify(errLog.metadata)}`);
  if (errLog.metadata.errorName !== "TypeError") throw new Error("errorName missing");
  if (errLog.level !== "ERROR") throw new Error(`level should be ERROR, got ${errLog.level}`);
  for (const key of ["stack", "errorName", "errorMessage"]) {
    if (key in plainLog.metadata) throw new Error(`plain log should not have ${key}`);
  }
  console.log("✓ Test 3: console.error(err) stack forwarded; plain logs unchanged");
};

// ─── Test 4: the stack survives OTLP encoding as a `stack` attribute ─────────
const t4 = () => {
  const entries = transformTailEvent(
    baseItem({
      outcome: "exception",
      exceptions: [{ timestamp: 1781000000001, name: "TypeError", message: "x", stack: STACK }],
    })
  );
  const payload = encodeOtlpLogs(entries);
  const records = payload.resourceLogs.flatMap((rl) => rl.scopeLogs.flatMap((s) => s.logRecords));
  const withStack = records.filter((r) => r.attributes.some((a) => a.key === "stack"));
  if (withStack.length !== 1) throw new Error(`expected 1 record with a stack attribute, got ${withStack.length}`);
  const value = withStack[0].attributes.find((a) => a.key === "stack")!.value as { stringValue?: string };
  if (value.stringValue !== STACK) throw new Error(`stack attribute wrong: ${JSON.stringify(value)}`);
  console.log("✓ Test 4: stack encoded as an OTLP string attribute named `stack`");
};

let pass = 0, fail = 0;
for (const test of [t1, t2, t3, t4]) {
  try { test(); pass++; } catch (err) { console.error("✗ FAIL:", (err as Error).message); fail++; }
}
console.log(`\n${pass}/${pass + fail} tests passed`);
process.exit(fail > 0 ? 1 : 0);
