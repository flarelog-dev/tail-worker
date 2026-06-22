/**
 * OTLP/JSON encoder for FlareLog log entries.
 *
 * Converts the internal `FlareLogEntry[]` (flat list of log rows) into the OTLP
 * Logs data model shape expected by the FlareLog `/api/v1/logs` endpoint:
 *
 *   {
 *     resourceLogs: [
 *       {
 *         resource: { attributes: [...] },            // service.name, env, etc.
 *         scopeLogs: [
 *           {
 *             scope: { name: "flarelog-tail-worker" },
 *             logRecords: [ OtlpLogRecord, ... ]
 *           }
 *         ]
 *       }
 *     ]
 *   }
 *
 * Grouping strategy: one `resourceLogs[]` entry per producer-worker script
 * (derived from the FlareLog `source` field — `"my-worker:console"` → service
 * name `"my-worker"`). This matches OTel's resource model where service.name
 * identifies the emitting service.
 *
 * Spec refs:
 *  - https://opentelemetry.io/docs/specs/otel/logs/data-model/
 *  - https://opentelemetry.io/docs/specs/otlp/#json-encoding
 */
import type { FlareLogEntry } from "./types";

// ─── OTLP severity mapping ────────────────────────────────────────────────────
// OTLP severity number ranges (spec):
//   1–4   TRACE
//   5–8   DEBUG
//   9–12  INFO
//   13–16 WARN
//   17–20 ERROR
//   21–24 FATAL
const SEVERITY: Record<FlareLogEntry["level"], { number: number; text: string }> = {
  TRACE: { number: 1, text: "TRACE" },
  DEBUG: { number: 5, text: "DEBUG" },
  INFO: { number: 9, text: "INFO" },
  WARN: { number: 13, text: "WARN" },
  ERROR: { number: 17, text: "ERROR" },
  FATAL: { number: 21, text: "FATAL" },
};

// ─── OTLP AnyValue encoding ───────────────────────────────────────────────────
export type OtlpAnyValue =
  | { stringValue: string }
  | { intValue: string }
  | { doubleValue: number }
  | { boolValue: boolean }
  | { arrayValue: { values: OtlpAnyValue[] } }
  | { kvlistValue: { values: OtlpKeyValue[] } }
  | { bytesValue: string };

export interface OtlpKeyValue {
  key: string;
  value: OtlpAnyValue;
}

/** Encode any JS value as an OTLP AnyValue. Recursive for arrays and objects. */
function encodeAnyValue(value: unknown): OtlpAnyValue {
  if (value === null || value === undefined) {
    return { stringValue: "" };
  }
  if (typeof value === "string") {
    return { stringValue: value };
  }
  if (typeof value === "boolean") {
    return { boolValue: value };
  }
  if (typeof value === "number") {
    // Integers → intValue (per OTLP spec, intValue is a string-encoded int64).
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      return { intValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(encodeAnyValue) } };
  }
  if (typeof value === "object") {
    return { kvlistValue: { values: encodeAttributes(value as Record<string, unknown>) } };
  }
  // Fallback: stringify
  try {
    return { stringValue: JSON.stringify(value) };
  } catch {
    return { stringValue: String(value) };
  }
}

/** Encode a flat (or nested) JS object as an OTLP attributes array. */
export function encodeAttributes(obj: Record<string, unknown>): OtlpKeyValue[] {
  const out: OtlpKeyValue[] = [];
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue; // OTLP spec: undefined values are omitted
    out.push({ key, value: encodeAnyValue(value) });
  }
  return out;
}

// ─── OTLP log record shape ────────────────────────────────────────────────────
export interface OtlpLogRecord {
  timeUnixNano: string;
  observedTimeUnixNano: string;
  severityNumber: number;
  severityText: string;
  body: { stringValue: string };
  attributes: OtlpKeyValue[];
  traceId?: string;
  spanId?: string;
  flags?: number;
}

export interface OtlpScopeLogs {
  scope: { name: string; version?: string };
  logRecords: OtlpLogRecord[];
}

export interface OtlpResourceLogs {
  resource: { attributes: OtlpKeyValue[] };
  scopeLogs: OtlpScopeLogs[];
}

export interface OtlpLogsPayload {
  resourceLogs: OtlpResourceLogs[];
}

// ─── ISO timestamp → Unix nanoseconds ─────────────────────────────────────────
function isoToUnixNano(iso: string): string {
  try {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return String(Date.now() * 1_000_000);
    return String(ms * 1_000_000);
  } catch {
    return String(Date.now() * 1_000_000);
  }
}

// ─── Service name extraction ──────────────────────────────────────────────────
/**
 * The FlareLog `source` field uses the convention `<scriptName>:<kind>` (e.g.
 * `"checkout-api:console"`, `"checkout-api:exception"`). Split on the first `:`
 * to recover the producer worker's script name, which becomes the OTLP
 * `service.name` resource attribute.
 */
function extractServiceName(source: string): string {
  if (!source) return "unknown";
  const colonIdx = source.indexOf(":");
  if (colonIdx <= 0) return source;
  return source.slice(0, colonIdx);
}

// ─── Resource-level attributes ────────────────────────────────────────────────
/**
 * Extract attributes that should be hoisted to the OTLP resource level (they
 * describe the emitting service, not a single log record).
 *
 * We pull a small known set out of the FlareLog metadata:
 *   - deployment.environment → resource.deployment.environment (OTel convention)
 *   - colo → resource.cloud.region (approximation — colo is the CF datacenter)
 *   - pricingTier → resource.flarelog.pricing_tier
 */
function extractResourceAttrs(
  metadata: Record<string, unknown>
): { resource: OtlpKeyValue[]; remaining: Record<string, unknown> } {
  const resource: OtlpKeyValue[] = [];
  const remaining: Record<string, unknown> = { ...metadata };

  // environment
  for (const [from, to] of [
    ["environment", "deployment.environment"],
    ["env", "deployment.environment"],
  ] as const) {
    const v = remaining[from];
    if (typeof v === "string" && v) {
      resource.push({ key: to, value: { stringValue: v } });
      delete remaining[from];
      break;
    }
  }

  // colo → cloud.region
  if (typeof remaining.colo === "string" && remaining.colo) {
    resource.push({ key: "cloud.region", value: { stringValue: remaining.colo } });
    // keep `colo` in remaining too — FlareLog dashboard may rely on it
  }

  // pricing tier (FlareLog-specific)
  if (typeof remaining.pricingTier === "string" && remaining.pricingTier) {
    resource.push({
      key: "flarelog.pricing_tier",
      value: { stringValue: remaining.pricingTier },
    });
  }

  return { resource, remaining };
}

// ─── Main encoder ─────────────────────────────────────────────────────────────
const SCOPE_NAME = "flarelog-tail-worker";
const SCOPE_VERSION = "1.1.0";

export interface EncodeOptions {
  /**
   * If true, the original FlareLog `source` field is preserved as a log-record
   * attribute (`flarelog.source`) so the dashboard can still distinguish
   * `:console` vs `:exception` vs `:outcome` vs `:performance` rows.
   */
  preserveFlareLogSource?: boolean;
}

export function encodeOtlpLogs(
  entries: FlareLogEntry[],
  options: EncodeOptions = {}
): OtlpLogsPayload {
  const { preserveFlareLogSource = true } = options;

  // Group entries by service name (derived from `source`).
  // Within each service, all log records share a single scopeLogs[] entry.
  const byService = new Map<
    string,
    { resourceAttrs: OtlpKeyValue[]; records: OtlpLogRecord[] }
  >();

  for (const entry of entries) {
    const serviceName = extractServiceName(entry.source);

    // Hoist resource-level attributes from metadata
    const { resource: resourceAttrsFromMeta, remaining: recordMetadata } =
      extractResourceAttrs(entry.metadata ?? {});

    // Get or create the bucket for this service
    let bucket = byService.get(serviceName);
    if (!bucket) {
      // Build resource attributes: service.name (always present) + hoisted attrs
      const resourceAttrs: OtlpKeyValue[] = [
        { key: "service.name", value: { stringValue: serviceName } },
        ...resourceAttrsFromMeta,
      ];
      bucket = { resourceAttrs, records: [] };
      byService.set(serviceName, bucket);
    }

    // Build log-record attributes
    const recordAttrs: OtlpKeyValue[] = encodeAttributes(recordMetadata);
    if (preserveFlareLogSource) {
      recordAttrs.unshift({
        key: "flarelog.source",
        value: { stringValue: entry.source },
      });
    }

    const sev = SEVERITY[entry.level] ?? SEVERITY.INFO;
    const timeNano = isoToUnixNano(entry.timestamp);

    const record: OtlpLogRecord = {
      timeUnixNano: timeNano,
      observedTimeUnixNano: timeNano,
      severityNumber: sev.number,
      severityText: sev.text,
      body: { stringValue: entry.message || "(empty body)" },
      attributes: recordAttrs,
    };

    if (entry.traceId) record.traceId = entry.traceId;
    if (entry.spanId) record.spanId = entry.spanId;

    bucket.records.push(record);
  }

  // Assemble the OTLP payload
  const resourceLogs: OtlpResourceLogs[] = [];
  for (const { resourceAttrs, records } of byService.values()) {
    resourceLogs.push({
      resource: { attributes: resourceAttrs },
      scopeLogs: [
        {
          scope: { name: SCOPE_NAME, version: SCOPE_VERSION },
          logRecords: records,
        },
      ],
    });
  }

  return { resourceLogs };
}
