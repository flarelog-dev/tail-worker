/**
 * Configuration loader for Tail Worker
 */
import type { TailWorkerConfig, AlertConfig } from "./types";

export function loadConfig(env: Record<string, string>): TailWorkerConfig {
  const apiKey = env.FLARELOG_API_KEY;
  const project = env.FLARELOG_PROJECT;

  if (!apiKey) {
    throw new Error("FLARELOG_API_KEY is required. Set it via: wrangler secret put FLARELOG_API_KEY");
  }

  if (!project) {
    throw new Error("FLARELOG_PROJECT is required. Set it via: wrangler secret put FLARELOG_PROJECT");
  }

  const alertConfig: AlertConfig = {
    webhookUrl: env.ALERT_WEBHOOK_URL,
    onCpuExceeded: env.ALERT_ON_CPU_EXCEEDED !== "false",
    onMemoryExceeded: env.ALERT_ON_MEMORY_EXCEEDED !== "false",
    onException: env.ALERT_ON_EXCEPTION !== "false",
    onExceededCpu: env.ALERT_ON_EXCEEDED_CPU !== "false",
    cpuThresholdMs: parseInt(env.CPU_THRESHOLD_MS ?? "50", 10),
    durationThresholdMs: parseInt(env.DURATION_THRESHOLD_MS ?? "1000", 10),
    costThresholdUsd: parseFloat(env.COST_THRESHOLD_USD ?? "0.001"),
    onCostSpike: env.ALERT_ON_COST_SPIKE !== "false",
    costSpikeMultiplier: parseFloat(env.COST_SPIKE_MULTIPLIER ?? "3"),
  };

  return {
    apiKey,
    project,
    endpoint: env.FLARELOG_ENDPOINT ?? "https://flarelog.dev/api/trpc/log.ingest",
    alertConfig,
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
