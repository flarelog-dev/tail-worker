/**
 * Standalone test for the tail-worker OTLP encoder.
 * Run with: npx tsx test/otlp-encoder.test.ts
 *
 * Verifies that the encoder produces OTLP/JSON that matches the shape
 * flarelog.dev's /api/v1/logs endpoint expects (per src/routes/otlp.ts in the
 * FlareLog backend).
 */
import { encodeOtlpLogs } from "../src/otlp-encoder";
import type { FlareLogEntry } from "../src/types";

// ─── Test 1: Basic encoding of a mixed set of entries ────────────────────────
const t1 = () => {
  const entries: FlareLogEntry[] = [
    {
      timestamp: "2026-06-22T10:00:00.000Z",
      level: "INFO",
      message: "Worker checkout-api completed with outcome: ok",
      source: "checkout-api:outcome",
      metadata: {
        source: "tail-worker",
        scriptName: "checkout-api",
        outcome: "ok",
        colo: "SFO",
        cpuTime: 5,
        memoryUsage: 134217728,
        duration: 12,
        estimatedCost: 0.0000128,
        estimatedCostUsd: 0.0000128,
        pricingTier: "paid",
        environment: "production",
      },
    },
    {
      timestamp: "2026-06-22T10:00:00.050Z",
      level: "ERROR",
      message: "TypeError: Cannot read property 'id' of undefined",
      source: "checkout-api:exception",
      metadata: {
        source: "tail-worker",
        scriptName: "checkout-api",
        outcome: "exception",
        exceptionName: "TypeError",
        exceptionMessage: "Cannot read property 'id' of undefined",
        colo: "SFO",
      },
    },
    {
      timestamp: "2026-06-22T10:00:00.080Z",
      level: "INFO",
      message: "Performance metrics for checkout-api",
      source: "checkout-api:performance",
      metadata: {
        source: "tail-worker",
        scriptName: "checkout-api",
        cpuTimeMs: 5,
        memoryUsageBytes: 134217728,
        durationMs: 12,
        estimatedCost: 0.0000128,
        estimatedCostUsd: 0.0000128,
        pricingTier: "paid",
      },
    },
  ];

  const payload = encodeOtlpLogs(entries);

  // Top-level shape
  if (!Array.isArray(payload.resourceLogs) || payload.resourceLogs.length !== 1) {
    throw new Error(`expected 1 resourceLogs entry, got ${payload.resourceLogs?.length}`);
  }

  const rl = payload.resourceLogs[0];

  // Resource attributes: service.name, deployment.environment, cloud.region, flarelog.pricing_tier
  const resourceAttrKeys = rl.resource.attributes.map((a) => a.key);
  for (const expected of [
    "service.name",
    "deployment.environment",
    "cloud.region",
    "flarelog.pricing_tier",
  ]) {
    if (!resourceAttrKeys.includes(expected)) {
      throw new Error(`missing resource attribute: ${expected} (got ${JSON.stringify(resourceAttrKeys)})`);
    }
  }

  // service.name value
  const serviceName = rl.resource.attributes.find((a) => a.key === "service.name");
  if (!serviceName || (serviceName.value as any).stringValue !== "checkout-api") {
    throw new Error(`wrong service.name: ${JSON.stringify(serviceName)}`);
  }

  // Scope
  if (rl.scopeLogs.length !== 1) throw new Error(`expected 1 scopeLogs, got ${rl.scopeLogs.length}`);
  if (rl.scopeLogs[0].scope.name !== "flarelog-tail-worker") {
    throw new Error(`wrong scope name: ${rl.scopeLogs[0].scope.name}`);
  }

  // Three log records
  if (rl.scopeLogs[0].logRecords.length !== 3) {
    throw new Error(`expected 3 logRecords, got ${rl.scopeLogs[0].logRecords.length}`);
  }

  // First record: INFO outcome
  const r0 = rl.scopeLogs[0].logRecords[0];
  if (r0.severityNumber !== 9) throw new Error(`r0 severityNumber wrong: ${r0.severityNumber}`);
  if (r0.severityText !== "INFO") throw new Error(`r0 severityText wrong: ${r0.severityText}`);
  if ((r0.body as any).stringValue !== "Worker checkout-api completed with outcome: ok") {
    throw new Error(`r0 body wrong: ${JSON.stringify(r0.body)}`);
  }
  if (r0.timeUnixNano !== "1782122400000000000") {
    throw new Error(`r0 timeUnixNano wrong: ${r0.timeUnixNano}`);
  }

  // r0 should preserve flarelog.source attribute
  const r0Source = r0.attributes.find((a) => a.key === "flarelog.source");
  if (!r0Source || (r0Source.value as any).stringValue !== "checkout-api:outcome") {
    throw new Error(`r0 flarelog.source missing/wrong: ${JSON.stringify(r0Source)}`);
  }

  // r0 should have estimatedCostUsd as a doubleValue
  const r0Cost = r0.attributes.find((a) => a.key === "estimatedCostUsd");
  if (!r0Cost || (r0Cost.value as any).doubleValue !== 0.0000128) {
    throw new Error(`r0 estimatedCostUsd wrong: ${JSON.stringify(r0Cost)}`);
  }

  // r0 cpuTime should be intValue (string-encoded int64)
  const r0Cpu = r0.attributes.find((a) => a.key === "cpuTime");
  if (!r0Cpu || (r0Cpu.value as any).intValue !== "5") {
    throw new Error(`r0 cpuTime wrong: ${JSON.stringify(r0Cpu)}`);
  }

  // Second record: ERROR exception
  const r1 = rl.scopeLogs[0].logRecords[1];
  if (r1.severityNumber !== 17) throw new Error(`r1 severityNumber wrong: ${r1.severityNumber}`);
  if (r1.severityText !== "ERROR") throw new Error(`r1 severityText wrong: ${r1.severityText}`);
  if ((r1.body as any).stringValue !== "TypeError: Cannot read property 'id' of undefined") {
    throw new Error(`r1 body wrong: ${JSON.stringify(r1.body)}`);
  }

  console.log("✓ Test 1: basic mixed-set encoding passed");
  console.log(`  → 1 resourceLogs entry, ${rl.scopeLogs[0].logRecords.length} log records`);
  console.log(`  → resource attrs: ${resourceAttrKeys.join(", ")}`);
};

// ─── Test 2: Grouping by service name ────────────────────────────────────────
const t2 = () => {
  const entries: FlareLogEntry[] = [
    { timestamp: "2026-06-22T10:00:00.000Z", level: "INFO", message: "a", source: "worker-a:outcome", metadata: {} },
    { timestamp: "2026-06-22T10:00:00.000Z", level: "INFO", message: "b", source: "worker-b:outcome", metadata: {} },
    { timestamp: "2026-06-22T10:00:00.000Z", level: "INFO", message: "c", source: "worker-a:console", metadata: {} },
    { timestamp: "2026-06-22T10:00:00.000Z", level: "INFO", message: "d", source: "worker-b:exception", metadata: {} },
  ];

  const payload = encodeOtlpLogs(entries);
  if (payload.resourceLogs.length !== 2) {
    throw new Error(`expected 2 resourceLogs (one per service), got ${payload.resourceLogs.length}`);
  }

  const services = payload.resourceLogs.map((rl) => {
    const sn = rl.resource.attributes.find((a) => a.key === "service.name");
    return (sn?.value as any)?.stringValue;
  }).sort();
  if (JSON.stringify(services) !== JSON.stringify(["worker-a", "worker-b"])) {
    throw new Error(`wrong services: ${JSON.stringify(services)}`);
  }

  // Each should have 2 log records
  for (const rl of payload.resourceLogs) {
    if (rl.scopeLogs[0].logRecords.length !== 2) {
      throw new Error(`expected 2 records per service, got ${rl.scopeLogs[0].logRecords.length}`);
    }
  }

  console.log("✓ Test 2: grouping by service name passed");
  console.log(`  → 2 resourceLogs entries: ${services.join(", ")}`);
};

// ─── Test 3: All severity levels map correctly ───────────────────────────────
const t3 = () => {
  const cases: [FlareLogEntry["level"], number, string][] = [
    ["TRACE", 1, "TRACE"],
    ["DEBUG", 5, "DEBUG"],
    ["INFO", 9, "INFO"],
    ["WARN", 13, "WARN"],
    ["ERROR", 17, "ERROR"],
    ["FATAL", 21, "FATAL"],
  ];

  for (const [level, num, text] of cases) {
    const entries: FlareLogEntry[] = [
      { timestamp: "2026-06-22T10:00:00.000Z", level, message: `test ${level}`, source: "svc:log", metadata: {} },
    ];
    const payload = encodeOtlpLogs(entries);
    const r = payload.resourceLogs[0].scopeLogs[0].logRecords[0];
    if (r.severityNumber !== num) throw new Error(`${level}: severityNumber ${r.severityNumber} != ${num}`);
    if (r.severityText !== text) throw new Error(`${level}: severityText ${r.severityText} != ${text}`);
  }
  console.log("✓ Test 3: severity mapping passed (TRACE=1, DEBUG=5, INFO=9, WARN=13, ERROR=17, FATAL=21)");
};

// ─── Test 4: AnyValue type dispatch ──────────────────────────────────────────
const t4 = () => {
  const entries: FlareLogEntry[] = [
    {
      timestamp: "2026-06-22T10:00:00.000Z",
      level: "INFO",
      message: "type test",
      source: "svc:log",
      metadata: {
        str: "hello",
        int: 42,
        float: 3.14,
        bool: true,
        arr: [1, "two", false],
        obj: { nested: "value" },
        nil: null,
        undef: undefined, // should be omitted
      },
    },
  ];

  const payload = encodeOtlpLogs(entries);
  const attrs = payload.resourceLogs[0].scopeLogs[0].logRecords[0].attributes;
  const get = (k: string) => attrs.find((a) => a.key === k)?.value;

  const str = get("str"); if (!str || (str as any).stringValue !== "hello") throw new Error(`str: ${JSON.stringify(str)}`);
  const int = get("int"); if (!int || (int as any).intValue !== "42") throw new Error(`int: ${JSON.stringify(int)}`);
  const float = get("float"); if (!float || (float as any).doubleValue !== 3.14) throw new Error(`float: ${JSON.stringify(float)}`);
  const bool = get("bool"); if (!bool || (bool as any).boolValue !== true) throw new Error(`bool: ${JSON.stringify(bool)}`);
  const arr = get("arr") as any;
  if (!arr || !arr.arrayValue || arr.arrayValue.values.length !== 3) throw new Error(`arr: ${JSON.stringify(arr)}`);
  if (arr.arrayValue.values[0].intValue !== "1") throw new Error(`arr[0]: ${JSON.stringify(arr.arrayValue.values[0])}`);
  if (arr.arrayValue.values[1].stringValue !== "two") throw new Error(`arr[1]: ${JSON.stringify(arr.arrayValue.values[1])}`);
  if (arr.arrayValue.values[2].boolValue !== false) throw new Error(`arr[2]: ${JSON.stringify(arr.arrayValue.values[2])}`);
  const obj = get("obj") as any;
  if (!obj || !obj.kvlistValue || obj.kvlistValue.values.length !== 1) throw new Error(`obj: ${JSON.stringify(obj)}`);
  if (obj.kvlistValue.values[0].key !== "nested") throw new Error(`obj.nested key wrong`);
  if (obj.kvlistValue.values[0].value.stringValue !== "value") throw new Error(`obj.nested value wrong`);
  const nil = get("nil"); if (!nil || (nil as any).stringValue !== "") throw new Error(`nil: ${JSON.stringify(nil)}`);
  const undef = get("undef"); if (undef !== undefined) throw new Error(`undef should be omitted: ${JSON.stringify(undef)}`);

  console.log("✓ Test 4: AnyValue type dispatch passed (string, int, double, bool, array, kvlist, null, undefined)");
};

// ─── Test 5: Trace/span ID propagation ───────────────────────────────────────
const t5 = () => {
  const entries: FlareLogEntry[] = [
    {
      timestamp: "2026-06-22T10:00:00.000Z",
      level: "INFO",
      message: "traced",
      source: "svc:log",
      metadata: {},
      traceId: "abcdef0123456789abcdef0123456789",
      spanId: "1234567890abcdef",
    },
  ];

  const payload = encodeOtlpLogs(entries);
  const r = payload.resourceLogs[0].scopeLogs[0].logRecords[0];
  if (r.traceId !== "abcdef0123456789abcdef0123456789") throw new Error(`traceId wrong: ${r.traceId}`);
  if (r.spanId !== "1234567890abcdef") throw new Error(`spanId wrong: ${r.spanId}`);

  // Empty traceId should be omitted entirely
  const entries2: FlareLogEntry[] = [
    { timestamp: "2026-06-22T10:00:00.000Z", level: "INFO", message: "no trace", source: "svc:log", metadata: {} },
  ];
  const payload2 = encodeOtlpLogs(entries2);
  const r2 = payload2.resourceLogs[0].scopeLogs[0].logRecords[0];
  if (r2.traceId !== undefined) throw new Error(`traceId should be undefined, got ${r2.traceId}`);
  if (r2.spanId !== undefined) throw new Error(`spanId should be undefined, got ${r2.spanId}`);

  console.log("✓ Test 5: traceId/spanId propagation passed");
};

// ─── Test 6: Cost data preserved as record attributes ────────────────────────
// This is what the FlareLog backend's extractCostFromMetadata() reads — it MUST
// end up in the merged metadata after the OTLP backend parses the payload.
const t6 = () => {
  const entries: FlareLogEntry[] = [
    {
      timestamp: "2026-06-22T10:00:00.000Z",
      level: "INFO",
      message: "Worker svc completed with outcome: ok",
      source: "svc:outcome",
      metadata: {
        estimatedCost: 0.00125,
        estimatedCostUsd: 0.00125,
        cpuTime: 100,
        cpuTimeMs: 100,
        memoryUsage: 134217728,
        duration: 50,
        durationMs: 50,
        scriptName: "svc",
      },
    },
  ];

  const payload = encodeOtlpLogs(entries);
  const r = payload.resourceLogs[0].scopeLogs[0].logRecords[0];

  // All these must survive as record-level attributes
  for (const key of ["estimatedCost", "estimatedCostUsd", "cpuTime", "cpuTimeMs", "memoryUsage", "duration", "durationMs"]) {
    const attr = r.attributes.find((a) => a.key === key);
    if (!attr) throw new Error(`missing attribute: ${key}`);
  }

  // estimatedCostUsd must be a number (doubleValue), not a string
  const cost = r.attributes.find((a) => a.key === "estimatedCostUsd")?.value as any;
  if (typeof cost?.doubleValue !== "number") {
    throw new Error(`estimatedCostUsd should be doubleValue, got ${JSON.stringify(cost)}`);
  }
  if (cost.doubleValue !== 0.00125) throw new Error(`estimatedCostUsd value wrong: ${cost.doubleValue}`);

  console.log("✓ Test 6: cost data preserved as record attributes passed");
  console.log("  → FlareLog backend's extractCostFromMetadata() will find: estimatedCost, estimatedCostUsd, cpuTime(Ms), memoryUsage(Bytes), duration(Ms)");
};

// Run all tests
let pass = 0, fail = 0;
for (const test of [t1, t2, t3, t4, t5, t6]) {
  try { test(); pass++; } catch (err) { console.error("✗ FAIL:", (err as Error).message); fail++; }
}
console.log(`\n${pass}/${pass + fail} tests passed`);
process.exit(fail > 0 ? 1 : 0);
