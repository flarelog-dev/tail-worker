/**
 * Alerting system for critical Tail Worker events
 */
import type { TailItem, AlertConfig } from "./types";

export class AlertManager {
  private config: AlertConfig;
  private lastAlertTimestamps: Map<string, number> = new Map();
  private alertCooldownMs = 60000; // 1 minute cooldown between same alerts

  constructor(config: AlertConfig) {
    this.config = config;
  }

  async checkAndAlert(item: TailItem): Promise<void> {
    const alerts: Promise<void>[] = [];

    if (this.config.onException && item.outcome === "exception") {
      alerts.push(this.sendAlert("exception", item));
    }

    if (this.config.onExceededCpu && item.outcome === "exceededCpu") {
      alerts.push(this.sendAlert("cpu_exceeded", item));
    }

    if (this.config.onMemoryExceeded && item.outcome === "exceededMemory") {
      alerts.push(this.sendAlert("memory_exceeded", item));
    }

    if (
      this.config.onCpuExceeded &&
      item.cpuTime &&
      item.cpuTime > this.config.cpuThresholdMs
    ) {
      alerts.push(this.sendAlert("cpu_threshold", item));
    }

    if (
      item.duration &&
      item.duration > this.config.durationThresholdMs
    ) {
      alerts.push(this.sendAlert("duration_threshold", item));
    }

    await Promise.all(alerts);
  }

  private async sendAlert(type: string, item: TailItem): Promise<void> {
    const alertKey = `${type}:${item.scriptName}`;
    const now = Date.now();
    const lastAlert = this.lastAlertTimestamps.get(alertKey);

    if (lastAlert && now - lastAlert < this.alertCooldownMs) {
      return; // Skip if within cooldown
    }

    this.lastAlertTimestamps.set(alertKey, now);

    const message = this.buildAlertMessage(type, item);
    console.error(`[ALERT] ${message}`);

    if (this.config.webhookUrl) {
      await this.sendWebhookAlert(message, item, type);
    }
  }

  private buildAlertMessage(type: string, item: TailItem): string {
    const messages: Record<string, string> = {
      exception: `🚨 Worker "${item.scriptName}" crashed with exception`,
      cpu_exceeded: `⚠️ Worker "${item.scriptName}" exceeded CPU limit`,
      memory_exceeded: `⚠️ Worker "${item.scriptName}" exceeded memory limit`,
      cpu_threshold: `📊 Worker "${item.scriptName}" CPU usage high (${item.cpuTime}ms)`,
      duration_threshold: `⏱️ Worker "${item.scriptName}" slow (${item.duration}ms)`,
    };

    return messages[type] ?? `Alert for ${item.scriptName}: ${type}`;
  }

  private async sendWebhookAlert(
    message: string,
    item: TailItem,
    type: string
  ): Promise<void> {
    if (!this.config.webhookUrl) return;

    const payload = {
      text: message,
      type,
      scriptName: item.scriptName,
      outcome: item.outcome,
      cpuTime: item.cpuTime,
      memoryUsage: item.memoryUsage,
      duration: item.duration,
      timestamp: new Date(item.eventTimestamp).toISOString(),
      url: item.event?.request?.url,
      method: item.event?.request?.method,
    };

    try {
      const response = await fetch(this.config.webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        console.error(`[Alert] Failed to send webhook: ${response.status}`);
      }
    } catch (err) {
      console.error("[Alert] Error sending webhook:", err);
    }
  }
}
