/**
 * Cloudflare Tail Worker types
 * Based on: https://developers.cloudflare.com/workers/runtime-apis/handlers/tail/
 */

export interface TailEvent {
  type: "tail";
  traces: TailItem[];
}

export interface TailItem {
  /** Name of the producer Worker script */
  scriptName: string;
  /** Event timestamp (epoch time in ms) */
  eventTimestamp: number;
  /** Event information (fetch request details) */
  event: {
    /** For fetch events */
    request?: TailRequest;
    /** For fetch events */
    response?: TailResponse;
  } | null;
  /** Console logs from the producer */
  logs: TailLog[];
  /** Unhandled exceptions */
  exceptions: TailException[];
  /** Outcome of the Worker invocation */
  outcome: TailOutcome;
  /** CPU time used (in milliseconds) */
  cpuTime?: number;
  /** Memory used (in bytes) */
  memoryUsage?: number;
  /** Wall clock duration (in milliseconds) */
  duration?: number;
  /** Colo region */
  colo?: string;
  /** Subrequests made */
  subrequests?: number;
  /** Estimated cost in USD (based on CPU time) */
  estimatedCost?: number;
}

export type TailOutcome =
  | "unknown"
  | "ok"
  | "exception"
  | "exceededCpu"
  | "exceededMemory"
  | "scriptNotFound"
  | "canceled"
  | "responseStreamDisconnected";

export interface TailRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  cf?: {
    colo: string;
    [key: string]: unknown;
  };
  getUnredacted(): TailRequest;
}

export interface TailResponse {
  status: number;
}

export interface TailLog {
  timestamp: number;
  level: "debug" | "info" | "log" | "warn" | "error";
  message: unknown[];
  /**
   * One entry per console argument: the error's details when that argument was
   * an Error (e.g. `console.error("failed:", err)`), otherwise `null`.
   */
  errorInfo?: (TailErrorInfo | null)[];
}

export interface TailErrorInfo {
  name: string;
  message: string;
  /** Source-mapped by Cloudflare when the Worker is deployed with source maps. */
  stack?: string;
}

export interface TailException {
  timestamp: number;
  name: string;
  message: string;
  /** Source-mapped by Cloudflare when the Worker is deployed with source maps. */
  stack?: string;
}

export interface FlareLogEntry {
  timestamp: string;
  level: "TRACE" | "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL";
  message: string;
  source: string;
  metadata: Record<string, unknown>;
  traceId?: string;
  spanId?: string;
}

export interface TailWorkerConfig {
  apiKey: string;
  endpoint: string;
  /**
   * Wire protocol to use when shipping logs to FlareLog.
   * - `otlp` (default): OTLP/HTTP JSON to /api/v1/logs — the OpenTelemetry standard.
   * - `trpc` (legacy):   the original tRPC envelope to /api/trpc/log.ingest.
   *
   * `otlp` is recommended for any FlareLog backend deployed on or after 2026-06-22.
   * `trpc` is kept as a fallback for older backends that don't yet expose /api/v1/*.
   */
  protocol: "otlp" | "trpc";
  /** Entries below this level are not sent. Default WARN. */
  minLogLevel: FlareLogEntry["level"];
  forwardConsoleLogs: boolean;
  forwardExceptions: boolean;
  forwardOutcomes: boolean;
  batchSize: number;
  batchTimeoutMs: number;
  /** Track and estimate cost per request */
  trackCost: boolean;
  /** Cloudflare Workers pricing tier (free, paid, enterprise) */
  pricingTier: "free" | "paid" | "enterprise";
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

export interface Env {
  FLARELOG_API_KEY: string;
  /**
   * Wire protocol: "otlp" (default) or "trpc".
   * - otlp → POST /api/v1/logs (OTLP/HTTP JSON)
   * - trpc → POST /api/trpc/log.ingest (legacy FlareLog envelope)
   */
  FLARELOG_PROTOCOL?: string;
  FLARELOG_ENDPOINT?: string;
  TRACK_COST?: string;
  PRICING_TIER?: string;
  MIN_LOG_LEVEL?: string;
  FORWARD_CONSOLE_LOGS?: string;
  FORWARD_EXCEPTIONS?: string;
  FORWARD_OUTCOMES?: string;
  BATCH_SIZE?: string;
  BATCH_TIMEOUT_MS?: string;
}
