/**
 * Decide which entries the Tail Worker sends, from MIN_LOG_LEVEL and the
 * FORWARD_* settings. Every entry sent counts toward the FlareLog plan.
 */
import type { FlareLogEntry, TailWorkerConfig } from "./types";

type Level = FlareLogEntry["level"];

const RANK: Record<Level, number> = { TRACE: 0, DEBUG: 1, INFO: 2, WARN: 3, ERROR: 4, FATAL: 5 };

const ALIASES: Record<string, Level> = { log: "INFO", warning: "WARN", err: "ERROR", critical: "FATAL" };

/** MIN_LOG_LEVEL as a level. Unknown values fall back to WARN, the documented default. */
export function parseLevel(raw: string | undefined): Level {
  const value = (raw ?? "").trim().toLowerCase();
  if (value in ALIASES) return ALIASES[value];
  const upper = value.toUpperCase() as Level;
  return upper in RANK ? upper : "WARN";
}

/** The entry's kind, from its source (`<script>:console`, `<script>:exception`, `<script>:outcome`). */
function kindOf(entry: FlareLogEntry): string {
  return entry.source.slice(entry.source.lastIndexOf(":") + 1);
}

export function shouldForward(entry: FlareLogEntry, config: TailWorkerConfig): boolean {
  const kind = kindOf(entry);
  if (kind === "console" && !config.forwardConsoleLogs) return false;
  if (kind === "exception" && !config.forwardExceptions) return false;
  if (kind === "outcome" && !config.forwardOutcomes) return false;
  return RANK[entry.level] >= RANK[config.minLogLevel];
}
