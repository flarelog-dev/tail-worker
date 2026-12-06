/**
 * Configuration loader for Tail Worker
 */
import type { TailWorkerConfig, Env } from "./types";
import { parseLevel } from "./filter";

const DEFAULT_OTLP_ENDPOINT = "https://flarelog.dev/api/v1/logs";
const DEFAULT_TRPC_ENDPOINT = "https://flarelog.dev/api/trpc/log.ingest";

export function loadConfig(env: Env): TailWorkerConfig {
  const apiKey = env.FLARELOG_API_KEY;

  if (!apiKey) {
    throw new Error(
      "FLARELOG_API_KEY is required. Set it via: wrangler secret put FLARELOG_API_KEY"
    );
  }

  // Protocol selection — default to OTLP for new deployments.
  const rawProtocol = (env.FLARELOG_PROTOCOL ?? "otlp").toLowerCase();
  const protocol: "otlp" | "trpc" =
    rawProtocol === "trpc" ? "trpc" : "otlp";

  // If endpoint is not explicitly set, pick the correct default per protocol.
  const endpoint =
    env.FLARELOG_ENDPOINT ??
    (protocol === "otlp" ? DEFAULT_OTLP_ENDPOINT : DEFAULT_TRPC_ENDPOINT);

  // Sanity check: if user is on the OTLP protocol but the endpoint looks like
  // the old tRPC path, warn (this is almost certainly a stale wrangler.toml).
  if (
    protocol === "otlp" &&
    endpoint.includes("/trpc/log.ingest")
  ) {
    console.warn(
      "[FlareLog] FLARELOG_PROTOCOL=otlp but FLARELOG_ENDPOINT points to /api/trpc/log.ingest. " +
        "Update wrangler.toml to use https://flarelog.dev/api/v1/logs, or set FLARELOG_PROTOCOL=trpc."
    );
  }
  if (
    protocol === "trpc" &&
    endpoint.includes("/v1/logs")
  ) {
    console.warn(
      "[FlareLog] FLARELOG_PROTOCOL=trpc but FLARELOG_ENDPOINT points to /api/v1/logs. " +
        "Set FLARELOG_PROTOCOL=otlp, or update FLARELOG_ENDPOINT to https://flarelog.dev/api/trpc/log.ingest."
    );
  }

  return {
    apiKey,
    endpoint,
    protocol,
    minLogLevel: parseLevel(env.MIN_LOG_LEVEL),
    forwardConsoleLogs: env.FORWARD_CONSOLE_LOGS !== "false",
    forwardExceptions: env.FORWARD_EXCEPTIONS !== "false",
    forwardOutcomes: env.FORWARD_OUTCOMES !== "false",
    batchSize: parseInt(env.BATCH_SIZE ?? "10", 10),
    batchTimeoutMs: parseInt(env.BATCH_TIMEOUT_MS ?? "5000", 10),
    trackCost: env.TRACK_COST !== "false",
    pricingTier: (env.PRICING_TIER as "free" | "paid" | "enterprise") ?? "paid",
  };
}
