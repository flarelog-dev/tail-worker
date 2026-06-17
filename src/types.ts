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
}

export interface TailException {
  timestamp: number;
  name: string;
  message: string;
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

export interface AlertConfig {
  webhookUrl?: string;
  onCpuExceeded: boolean;
  onMemoryExceeded: boolean;
  onException: boolean;
  onExceededCpu: boolean;
  cpuThresholdMs: number;
  durationThresholdMs: number;
  /** Cost threshold in USD per request */
  costThresholdUsd: number;
  /** Alert on cost spikes */
  onCostSpike: boolean;
  /** Cost spike threshold (multiplier above average) */
  costSpikeMultiplier: number;
}

export interface TailWorkerConfig {
  apiKey: string;
  project: string;
  endpoint: string;
  alertConfig: AlertConfig;
  minLogLevel: string;
  forwardConsoleLogs: boolean;
  forwardExceptions: boolean;
  forwardOutcomes: boolean;
  batchSize: number;
  batchTimeoutMs: number;
  /** Track and alert on cost */
  trackCost: boolean;
  /** Cloudflare Workers pricing tier (free, paid, enterprise) */
  pricingTier: "free" | "paid" | "enterprise";
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}
