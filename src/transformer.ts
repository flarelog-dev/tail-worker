/**
 * Transform Cloudflare Tail events into FlareLog format
 */
import type { TailItem, TailLog, TailErrorInfo, TailException, FlareLogEntry } from "./types";

export function transformTailEvent(item: TailItem): FlareLogEntry[] {
  const entries: FlareLogEntry[] = [];
  const baseMetadata = buildBaseMetadata(item);

  // Transform console logs
  if (item.logs && item.logs.length > 0) {
    for (const log of item.logs) {
      entries.push(transformLog(log, baseMetadata, item.scriptName));
    }
  }

  // Transform exceptions
  if (item.exceptions && item.exceptions.length > 0) {
    for (const exception of item.exceptions) {
      entries.push(transformException(exception, baseMetadata, item.scriptName));
    }
  }

  // Transform outcome (always log outcomes)
  entries.push(transformOutcome(item, baseMetadata));

  // Transform performance metrics
  if (item.cpuTime || item.memoryUsage || item.duration) {
    entries.push(transformPerformance(item, baseMetadata));
  }

  return entries;
}

function buildBaseMetadata(item: TailItem): Record<string, unknown> {
  const metadata: Record<string, unknown> = {
    source: "tail-worker",
    scriptName: item.scriptName,
    outcome: item.outcome,
  };

  if (item.event?.request) {
    metadata.request = {
      method: item.event.request.method,
      url: item.event.request.url,
      headers: item.event.request.headers,
    };
  }

  if (item.event?.response) {
    metadata.response = {
      status: item.event.response.status,
    };
  }

  if (item.colo) {
    metadata.colo = item.colo;
  }

  if (item.subrequests) {
    metadata.subrequests = item.subrequests;
  }

  return metadata;
}

function transformLog(
  log: TailLog,
  baseMetadata: Record<string, unknown>,
  scriptName: string
): FlareLogEntry {
  const levelMap: Record<string, FlareLogEntry["level"]> = {
    debug: "DEBUG",
    info: "INFO",
    log: "INFO",
    warn: "WARN",
    error: "ERROR",
  };

  const metadata: Record<string, unknown> = {
    ...baseMetadata,
    consoleLevel: log.level,
    consoleArgs: log.message,
  };

  // `console.error("failed:", err)`: keep the error's details and stack.
  const errors = (log.errorInfo ?? []).filter((info): info is TailErrorInfo => !!info);
  const error = errors.find((info) => info.stack) ?? errors[0];
  if (error) {
    metadata.errorName = error.name;
    metadata.errorMessage = error.message;
    if (error.stack) metadata.stack = error.stack;
  }

  return {
    timestamp: new Date(log.timestamp).toISOString(),
    level: levelMap[log.level] ?? "INFO",
    message: formatConsoleMessage(log.message),
    source: `${scriptName}:console`,
    metadata,
  };
}

function transformException(
  exception: TailException,
  baseMetadata: Record<string, unknown>,
  scriptName: string
): FlareLogEntry {
  return {
    timestamp: new Date(exception.timestamp).toISOString(),
    level: "ERROR",
    message: `${exception.name}: ${exception.message}`,
    source: `${scriptName}:exception`,
    metadata: {
      ...baseMetadata,
      exceptionName: exception.name,
      exceptionMessage: exception.message,
      // `stack` is the key FlareLog reads for its stack trace view.
      ...(exception.stack ? { stack: exception.stack } : {}),
    },
  };
}

function transformOutcome(
  item: TailItem,
  baseMetadata: Record<string, unknown>
): FlareLogEntry {
  const levelMap: Record<string, FlareLogEntry["level"]> = {
    ok: "INFO",
    unknown: "WARN",
    exception: "ERROR",
    exceededCpu: "ERROR",
    exceededMemory: "ERROR",
    scriptNotFound: "ERROR",
    canceled: "WARN",
    responseStreamDisconnected: "WARN",
  };

  const metadata: Record<string, unknown> = {
    ...baseMetadata,
    cpuTime: item.cpuTime,
    memoryUsage: item.memoryUsage,
    duration: item.duration,
  };

  // Add estimated cost if available
  if (item.estimatedCost) {
    metadata.estimatedCost = item.estimatedCost;
    metadata.estimatedCostUsd = item.estimatedCost;
  }

  return {
    timestamp: new Date(item.eventTimestamp).toISOString(),
    level: levelMap[item.outcome] ?? "INFO",
    message: `Worker ${item.scriptName} completed with outcome: ${item.outcome}`,
    source: `${item.scriptName}:outcome`,
    metadata,
  };
}

function transformPerformance(
  item: TailItem,
  baseMetadata: Record<string, unknown>
): FlareLogEntry {
  const metadata: Record<string, unknown> = {
    ...baseMetadata,
    cpuTimeMs: item.cpuTime,
    memoryUsageBytes: item.memoryUsage,
    durationMs: item.duration,
  };

  // Add estimated cost if available
  if (item.estimatedCost) {
    metadata.estimatedCost = item.estimatedCost;
    metadata.estimatedCostUsd = item.estimatedCost;
  }

  return {
    timestamp: new Date(item.eventTimestamp).toISOString(),
    level: "INFO",
    message: `Performance metrics for ${item.scriptName}`,
    source: `${item.scriptName}:performance`,
    metadata,
  };
}

function formatConsoleMessage(message: unknown[]): string {
  if (message.length === 0) return "";
  if (message.length === 1) {
    const first = message[0];
    if (typeof first === "string") return first;
    if (typeof first === "number" || typeof first === "boolean") return String(first);
    try {
      return JSON.stringify(first);
    } catch {
      return String(first);
    }
  }
  return message.map((m) => {
    if (typeof m === "string") return m;
    if (typeof m === "number" || typeof m === "boolean") return String(m);
    try {
      return JSON.stringify(m);
    } catch {
      return String(m);
    }
  }).join(" ");
}
