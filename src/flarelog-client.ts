/**
 * FlareLog API client for sending logs
 */
import type { FlareLogEntry } from "./types";

export class FlareLogClient {
  private apiKey: string;
  private endpoint: string;

  constructor(apiKey: string, endpoint: string) {
    this.apiKey = apiKey;
    this.endpoint = endpoint;
  }

  async sendLogs(logs: FlareLogEntry[]): Promise<void> {
    if (logs.length === 0) return;

    const payload = {
      logs: logs.map((log) => ({
        ...log,
        timestamp: log.timestamp ?? new Date().toISOString(),
      })),
    };

    try {
      const response = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + this.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        console.error(
          `[FlareLog] Failed to send logs: ${response.status} ${response.statusText}`
        );
      }
    } catch (err) {
      console.error("[FlareLog] Error sending logs:", err);
    }
  }
}
