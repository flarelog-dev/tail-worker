/**
 * Alerting system for critical Tail Worker events
 */
import type { TailItem, AlertConfig } from "./types";

export class AlertManager {
  private config: AlertConfig;
  private lastAlertTimestamps: Map<string, number> = new Map();
  private alertCooldownMs = 60000; // 1 minute cooldown between same alerts
  private costHistory: Map<string, number[]> = new Map(); // Track recent costs per worker
  private costHistoryWindow = 100; // Keep last 100 costs for average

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

    // Check for cost spikes
    if (this.config.onCostSpike && item.estimatedCost) {
      const costAlert = this.checkCostSpike(item);
      if (costAlert) {
        alerts.push(this.sendAlert("cost_spike", item));
      }
    }

    // Check for cost threshold
    if (
      this.config.costThresholdUsd > 0 &&
      item.estimatedCost &&
      item.estimatedCost > this.config.costThresholdUsd
    ) {
      alerts.push(this.sendAlert("cost_threshold", item));
    }

    await Promise.all(alerts);
  }

  private checkCostSpike(item: TailItem): boolean {
    if (!item.estimatedCost || !item.scriptName) return false;

    const history = this.costHistory.get(item.scriptName) || [];
    history.push(item.estimatedCost);

    // Keep only last N entries
    if (history.length > this.costHistoryWindow) {
      history.shift();
    }

    this.costHistory.set(item.scriptName, history);

    // Need at least 10 data points to calculate average
    if (history.length < 10) return false;

    const avg = history.reduce((a, b) => a + b, 0) / history.length;
    
    // Check if current cost is X times above average
    if (avg > 0 && item.estimatedCost > avg * this.config.costSpikeMultiplier) {
      return true;
    }

    return false;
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
      cost_spike: `💰 Worker "${item.scriptName}" cost spike detected ($${item.estimatedCost?.toFixed(6)})`,
      cost_threshold: `💸 Worker "${item.scriptName}" cost above threshold ($${item.estimatedCost?.toFixed(6)})`,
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
      estimatedCost: item.estimatedCost,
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
