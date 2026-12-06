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
import { estimateCost } from "./cost";
import { shouldForward } from "./filter";

export default {
  async tail(
    events: TailItem[],
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    try {
      const config = loadConfig(env);
      const client = new FlareLogClient(config);

      const allLogs: ReturnType<typeof transformTailEvent> = [];

      for (const event of events) {
        // Estimate cost if tracking is enabled
        if (config.trackCost) {
          event.estimatedCost = estimateCost(
            event.cpuTime,
            config.pricingTier
          );
        }

        // Transform, keep what the settings allow, and collect
        for (const entry of transformTailEvent(event)) {
          if (shouldForward(entry, config)) allLogs.push(entry);
        }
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
