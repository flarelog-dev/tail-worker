/**
 * Main Tail Worker entry point
 * Receives tail events from producer Workers and forwards to FlareLog
 */
import type { TailItem, ExecutionContext, FlareLogEntry } from "./types";
import { loadConfig } from "./config";
import { transformTailEvent } from "./transformer";
import { FlareLogClient } from "./flarelog-client";
import { AlertManager } from "./alerts";

// Cloudflare Workers pricing (per million requests)
const PRICING_RATES = {
  free: 0, // Free tier
  paid: 0.30, // $0.30 per million requests + $12.50 per million GB-seconds
  enterprise: 0.25, // Custom pricing, using $0.25 as estimate
};

// CPU time to cost conversion (approximate)
// Workers are billed by CPU time (ms) and memory (GB)
function estimateCost(
  cpuTimeMs: number | undefined,
  memoryBytes: number | undefined,
  pricingTier: "free" | "paid" | "enterprise"
): number | undefined {
  if (!cpuTimeMs || pricingTier === "free") return undefined;

  // Convert CPU time to GB-seconds
  // Assuming average memory usage of 128MB (0.128 GB)
  const memoryGB = (memoryBytes || 128 * 1024 * 1024) / (1024 * 1024 * 1024);
  const cpuSeconds = cpuTimeMs / 1000;
  const gbSeconds = memoryGB * cpuSeconds;

  // Calculate cost
  const requestCost = PRICING_RATES[pricingTier] / 1_000_000; // Cost per request
  const computeCost = (gbSeconds / 1_000_000) * 12.50; // $12.50 per million GB-seconds

  return requestCost + computeCost;
}

export default {
  async tail(
    events: TailItem[],
    env: Record<string, string>,
    ctx: ExecutionContext
  ): Promise<void> {
    try {
      const config = loadConfig(env);
      const client = new FlareLogClient(
        config.apiKey,
        config.project,
        config.endpoint
      );
      const alertManager = new AlertManager(config.alertConfig);

      const allLogs: ReturnType<typeof transformTailEvent> = [];
      const alertLogs: FlareLogEntry[] = [];

      for (const event of events) {
        // Estimate cost if tracking is enabled
        if (config.trackCost) {
          event.estimatedCost = estimateCost(
            event.cpuTime,
            event.memoryUsage,
            config.pricingTier
          );
        }

        // Check for alerts on critical events and collect ERROR-level alert logs
        const alerts = alertManager.checkAndAlert(event);
        alertLogs.push(...alerts);

        // Transform and collect logs
        const logs = transformTailEvent(event);
        allLogs.push(...logs);
      }

      // Send all logs + alert entries to FlareLog
      const logsToSend = [...allLogs, ...alertLogs];
      if (logsToSend.length > 0) {
        ctx.waitUntil(client.sendLogs(logsToSend));
      }
    } catch (err) {
      console.error("[FlareLog Tail Worker] Error processing tail events:", err);
    }
  },
};
