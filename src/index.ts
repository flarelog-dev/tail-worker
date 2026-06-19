/**
 * Main Tail Worker entry point
 * Receives tail events from producer Workers and forwards to FlareLog.
 * Alerting (cooldown, cost spikes, thresholds) is handled server-side
 * by the FlareLog.dev platform — the tail-worker is a thin forwarder.
 */
import type { TailItem, ExecutionContext, Env } from "./types";
import { loadConfig } from "./config";
import { transformTailEvent } from "./transformer";
import { FlareLogClient } from "./flarelog-client";

// Cloudflare Workers pricing (per million requests / CPU-ms)
const PRICING_RATES = {
  free: 0, // Free tier
  paid: 0.30, // $0.30 per million requests
  enterprise: 0.25, // Custom pricing, using $0.25 as estimate
};

// Cloudflare Workers bills by CPU time (ms), not GB-seconds (that's AWS Lambda).
// Memory (fixed 128 MB) is not a billing dimension.
function estimateCost(
  cpuTimeMs: number | undefined,
  pricingTier: "free" | "paid" | "enterprise"
): number | undefined {
  if (!cpuTimeMs || pricingTier === "free") return undefined;

  const requestCost = PRICING_RATES[pricingTier] / 1_000_000; // Cost per request
  const computeCost = (cpuTimeMs / 1_000_000) * 12.50; // $12.50 per million CPU-ms

  return requestCost + computeCost;
}

export default {
  async tail(
    events: TailItem[],
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    try {
      const config = loadConfig(env);
      const client = new FlareLogClient(config.apiKey, config.endpoint);

      const allLogs: ReturnType<typeof transformTailEvent> = [];

      for (const event of events) {
        // Estimate cost if tracking is enabled
        if (config.trackCost) {
          event.estimatedCost = estimateCost(
            event.cpuTime,
            config.pricingTier
          );
        }

        // Transform and collect logs
        const logs = transformTailEvent(event);
        allLogs.push(...logs);
      }

      // Send all logs to FlareLog — the platform handles alerting server-side
      if (allLogs.length > 0) {
        ctx.waitUntil(client.sendLogs(allLogs));
      }
    } catch (err) {
      console.error("[FlareLog Tail Worker] Error processing tail events:", err);
    }
  },
};
