/**
 * Main Tail Worker entry point
 * Receives tail events from producer Workers and forwards to FlareLog
 */
import type { TailItem, ExecutionContext } from "./types";
import { loadConfig } from "./config";
import { transformTailEvent } from "./transformer";
import { FlareLogClient } from "./flarelog-client";
import { AlertManager } from "./alerts";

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

      for (const event of events) {
        // Check for alerts on critical events
        await alertManager.checkAndAlert(event);

        // Transform and collect logs
        const logs = transformTailEvent(event);
        allLogs.push(...logs);
      }

      // Send all logs to FlareLog
      if (allLogs.length > 0) {
        ctx.waitUntil(client.sendLogs(allLogs));
      }
    } catch (err) {
      console.error("[FlareLog Tail Worker] Error processing tail events:", err);
    }
  },
};
