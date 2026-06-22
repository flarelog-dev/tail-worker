/**
 * FlareLog API client — sends log entries to FlareLog using either:
 *   - OTLP/HTTP JSON (default) → POST /api/v1/logs
 *   - Legacy tRPC envelope       → POST /api/trpc/log.ingest
 *
 * Protocol selection happens in `loadConfig` based on the FLARELOG_PROTOCOL env var.
 * Both paths use the same `Authorization: Bearer <fl_...>` header (project API key).
 */
import type { FlareLogEntry, TailWorkerConfig } from "./types";
import { encodeOtlpLogs } from "./otlp-encoder";

export class FlareLogClient {
  private apiKey: string;
  private endpoint: string;
  private protocol: "otlp" | "trpc";

  constructor(config: Pick<TailWorkerConfig, "apiKey" | "endpoint" | "protocol">) {
    this.apiKey = config.apiKey;
    this.endpoint = config.endpoint;
    this.protocol = config.protocol;
  }

  async sendLogs(logs: FlareLogEntry[]): Promise<void> {
    if (logs.length === 0) return;

    const payload =
      this.protocol === "otlp"
        ? encodeOtlpLogs(logs)
        : this.encodeTrpc(logs);

    try {
      const response = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + this.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        // Read the error body for easier debugging — FlareLog returns JSON
        // errors with a helpful `error` field.
        let errBody = "";
        try {
          errBody = await response.text();
        } catch {
          // ignore
        }
        console.error(
          `[FlareLog] Failed to send logs (${this.protocol}): ` +
            `${response.status} ${response.statusText} — ${errBody.slice(0, 500)}`
        );
      }
    } catch (err) {
      console.error(`[FlareLog] Error sending logs (${this.protocol}):`, err);
    }
  }

  /** Legacy tRPC envelope shape `{ logs: [...] }` expected by /api/trpc/log.ingest. */
  private encodeTrpc(logs: FlareLogEntry[]): { logs: FlareLogEntry[] } {
    return {
      logs: logs.map((log) => ({
        ...log,
        timestamp: log.timestamp ?? new Date().toISOString(),
      })),
    };
  }
}
