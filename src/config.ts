/**
 * Configuration loader for Tail Worker
 */
import type { TailWorkerConfig, Env } from "./types";

export function loadConfig(env: Env): TailWorkerConfig {
  const apiKey = env.FLARELOG_API_KEY;

  if (!apiKey) {
    throw new Error("FLARELOG_API_KEY is required. Set it via: wrangler secret put FLARELOG_API_KEY");
  }

  return {
    apiKey,
    endpoint: env.FLARELOG_ENDPOINT ?? "https://flarelog.dev/api/trpc/log.ingest",
    minLogLevel: env.MIN_LOG_LEVEL ?? "warn",
    forwardConsoleLogs: env.FORWARD_CONSOLE_LOGS !== "false",
    forwardExceptions: env.FORWARD_EXCEPTIONS !== "false",
    forwardOutcomes: env.FORWARD_OUTCOMES !== "false",
    batchSize: parseInt(env.BATCH_SIZE ?? "10", 10),
    batchTimeoutMs: parseInt(env.BATCH_TIMEOUT_MS ?? "5000", 10),
    trackCost: env.TRACK_COST !== "false",
    pricingTier: (env.PRICING_TIER as "free" | "paid" | "enterprise") ?? "paid",
  };
}
