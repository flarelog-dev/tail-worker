# FlareLog Tail Worker

Cloudflare Tail Worker template for [FlareLog](https://flarelog.dev/) — captures infrastructure-level logs, CPU usage, memory consumption, and unhandled errors from your Workers and ships them to FlareLog using the **OpenTelemetry Protocol (OTLP/HTTP JSON)**.

## What is a Tail Worker?

A Tail Worker receives information about the execution of other Workers (producer Workers), such as:
- HTTP status codes
- CPU time and memory usage
- Console log output
- Unhandled exceptions
- Worker outcomes (ok, exception, exceeded CPU/memory limits)
- Subrequests and colo regions

**Key benefit:** If your producer Worker crashes, the Tail Worker still captures the error because it runs *after* the producer finishes.

## Architecture

```
[Producer Worker] → [Tail Worker] → [FlareLog /api/v1/logs] → [Dashboard]
     ↓                    ↓                ↑
  SDK logs            Infrastructure      Any OTLP-compatible
  (business logic)    logs (CPU, mem,     backend (Axiom, Grafana,
                      crashes)            Honeycomb, self-hosted OTel
                                          Collector…)
```

Both streams feed into the same FlareLog project for unified observability. The wire protocol is OTLP/HTTP JSON — the OpenTelemetry standard — so you are not locked into FlareLog's storage backend.

## Setup

### 1. Clone this template

```bash
git clone https://github.com/flarelog-dev/tail-worker.git
cd tail-worker
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure secrets

```bash
# Set your FlareLog API key (scoped to your project)
wrangler secret put FLARELOG_API_KEY
```

Generate a project API key from the FlareLog dashboard: **Projects → {project} → Settings → API keys → New key**. The key starts with `fl_`.

### 4. Deploy

```bash
npm run deploy
```

This deploys a Worker named `flarelog-tail-worker` (the `name` in this repo's `wrangler.toml`).

### 5. Attach it to the Workers you want to monitor

`tail_consumers` goes in the config of **each Worker you want to monitor**, not in this repo. Add this to that Worker's `wrangler.toml`, then redeploy it:

```toml
[[tail_consumers]]
service = "flarelog-tail-worker"
```

With `wrangler.jsonc`:

```jsonc
"tail_consumers": [{ "service": "flarelog-tail-worker" }]
```

Repeat for every Worker you want to monitor.

## Configuration

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `FLARELOG_API_KEY` | Yes | — | Your FlareLog project API key (`fl_…`) |
| `FLARELOG_PROTOCOL` | No | `otlp` | Wire protocol: `otlp` (OTLP/HTTP JSON → `/api/v1/logs`) or `trpc` (legacy envelope → `/api/trpc/log.ingest`) |
| `FLARELOG_ENDPOINT` | No | `https://flarelog.dev/api/v1/logs` (otlp) / `https://flarelog.dev/api/trpc/log.ingest` (trpc) | FlareLog ingestion URL |
| `TRACK_COST` | No | `true` | Enable per-request cost estimation |
| `PRICING_TIER` | No | `paid` | Cloudflare pricing tier (free, paid, enterprise) — used for cost math |
| `MIN_LOG_LEVEL` | No | `warn` | Minimum level to send: `debug`, `info`, `warn`, `error`. At `warn`, a request that succeeds without warnings sends nothing. At `info`, every request sends one entry with its CPU time, memory, duration and cost (see [Log volume](#log-volume)) |
| `FORWARD_CONSOLE_LOGS` | No | `true` | Forward `console.log` / `console.warn` / `console.error` output |
| `FORWARD_EXCEPTIONS` | No | `true` | Forward unhandled exceptions |
| `FORWARD_OUTCOMES` | No | `true` | Forward Worker outcomes (ok, exceededCpu, …) with CPU time, memory, duration and cost |
| `BATCH_SIZE` | No | `10` | Batch size for sending logs |
| `BATCH_TIMEOUT_MS` | No | `5000` | Batch timeout (ms) |

### Protocol selection

The tail-worker supports two wire protocols. Pick the one matching your FlareLog backend:

#### `otlp` (default — recommended)

OTLP/HTTP JSON, the OpenTelemetry standard. Sends to `/api/v1/logs` with the body shape:

```json
{
  "resourceLogs": [
    {
      "resource": { "attributes": [
        { "key": "service.name", "value": { "stringValue": "checkout-api" } },
        { "key": "deployment.environment", "value": { "stringValue": "production" } }
      ]},
      "scopeLogs": [
        { "scope": { "name": "flarelog-tail-worker", "version": "1.1.0" },
          "logRecords": [
            {
              "timeUnixNano": "1782122400000000000",
              "severityNumber": 17,
              "severityText": "ERROR",
              "body": { "stringValue": "TypeError: Cannot read property 'id' of undefined" },
              "attributes": [
                { "key": "flarelog.source", "value": { "stringValue": "checkout-api:exception" } },
                { "key": "estimatedCostUsd", "value": { "doubleValue": 0.00000032 } }
              ],
              "traceId": "…", "spanId": "…"
            }
          ]
        }
      ]
    }
  ]
}
```

Use this if your FlareLog backend was deployed **2026-06-22 or later**.

#### `trpc` (legacy fallback)

The original FlareLog-specific envelope. Sends to `/api/trpc/log.ingest` with body `{ logs: [...] }`.

Use this only if your FlareLog backend predates the OTLP `/api/v1/*` endpoints. The legacy protocol does not interoperate with other OTel-compatible backends.

#### Switching protocols

In `wrangler.toml`:

```toml
[vars]
FLARELOG_PROTOCOL = "otlp"            # or "trpc"
FLARELOG_ENDPOINT = "https://flarelog.dev/api/v1/logs"  # adjust to match
```

If you set `FLARELOG_PROTOCOL=otlp` but leave the endpoint pointing at `/trpc/log.ingest`, the tail-worker logs a warning at startup but still tries to send — fix the endpoint to silence the warning.

## How OTLP mapping works

Each Tail Worker event produces multiple FlareLog log entries (console, exception, outcome). The OTLP encoder (`src/otlp-encoder.ts`) groups them by producer worker script name and emits one `resourceLogs[]` entry per service.

| FlareLog field | OTLP destination |
|----------------|------------------|
| `source` prefix before `:` (e.g. `checkout-api` from `checkout-api:console`) | `resource.attributes["service.name"]` |
| `metadata.environment` / `metadata.env` | `resource.attributes["deployment.environment"]` |
| `metadata.colo` | `resource.attributes["cloud.region"]` (also kept as a record attribute) |
| `metadata.pricingTier` | `resource.attributes["flarelog.pricing_tier"]` |
| `level` | `severityNumber` + `severityText` (TRACE=1, DEBUG=5, INFO=9, WARN=13, ERROR=17, FATAL=21) |
| `message` | `body.stringValue` |
| `timestamp` (ISO 8601) | `timeUnixNano` (string-encoded nanoseconds) |
| Full `source` field | `logRecord.attributes["flarelog.source"]` (preserved for dashboard filtering) |
| All other `metadata` fields | `logRecord.attributes[]` — including `estimatedCostUsd`, `cpuTime`, `memoryUsage`, `duration`, etc. |
| `traceId` / `spanId` | `logRecord.traceId` / `logRecord.spanId` (omitted when empty) |

### AnyValue type dispatch

JavaScript types are mapped to OTLP `AnyValue` variants per spec:

| JS type | OTLP variant |
|---------|--------------|
| `string` | `stringValue` |
| Safe integer | `intValue` (string-encoded int64) |
| Other number | `doubleValue` |
| `boolean` | `boolValue` |
| `Array` | `arrayValue.values[]` (recursively encoded) |
| Plain object | `kvlistValue.values[]` (recursively encoded) |
| `null` / `undefined` | `stringValue: ""` / omitted |

## Alerting

Alerting (error cooldown, cost spike detection, cost threshold alerts, and email delivery) is handled entirely server-side by the [FlareLog.dev](https://flarelog.dev/) platform. The tail-worker is a thin forwarder — it captures infrastructure data, estimates cost, and sends it via OTLP. The platform then:

- Fingerprints and groups similar errors with a 1-hour cooldown
- Tracks cost events in its database and detects cost spikes (configurable multiplier above rolling average)
- Enforces per-project cost burn alert thresholds with a 15-minute cooldown
- Delivers alerts via email (AWS SES)

No alert state or configuration is needed in the tail-worker itself.

## Cost Tracking

The Tail Worker estimates cost per request based on:
- CPU time (ms)
- Cloudflare pricing tier (free/paid/enterprise)

**Cost estimation formula (Cloudflare Workers pricing):**
```
Cost = (Requests × $0.30/million) + (CPU-ms × $0.02/million)
```

These are [Cloudflare's list prices](https://developers.cloudflare.com/workers/platform/pricing/) for the Standard usage model. The estimate ignores the monthly included allowance (10 million requests and 30 million CPU-ms), so it is the cost of a request once that allowance is used up. Memory is not a billing dimension.

**Example costs (Paid plan):**
- Simple request (1ms CPU): $0.0000003 + $0.00000002 = $0.00000032
- Heavy computation (100ms CPU): $0.0000003 + $0.000002 = $0.0000023

Cost data is included in each request's outcome entry as both `estimatedCost` and `estimatedCostUsd`, once per request, so FlareLog counts each request once. Outcome entries for successful requests are `info`, so set `MIN_LOG_LEVEL=info` to track cost for every request, not only failed ones. The FlareLog backend's `extractCostFromMetadata()` looks for these exact keys after decoding the OTLP payload, so cost-burn alerts continue to work end-to-end.

## Log volume

Every entry the Tail Worker sends counts toward your FlareLog plan, and a Worker can get far more requests than it writes logs. What each request sends:

| `MIN_LOG_LEVEL` | Successful request, no warnings | Failed request |
|---|---|---|
| `warn` (default) | nothing | the exception (if any) and the outcome, plus any warnings and errors it logged |
| `info` | 1 entry (its outcome, with CPU, memory and cost), plus `console.log`/`info` lines | same as above, plus `console.log`/`info` lines |

With `info`, 100,000 requests a month is at least 100,000 log entries. Keep `warn` unless your plan covers that.

## What Gets Logged

### From Tail Worker (infrastructure)
- Worker outcomes (ok, exception, exceeded CPU/memory)
- CPU time and memory usage
- **Estimated cost per request (USD)**
- Console log output (debug, info, warn, error)
- Unhandled exceptions with stack traces, and the stack of any `Error` passed to `console.error`
- Request/response details (method, URL, status)
- Colo region and subrequest count
- Wall clock duration

### Readable stack traces

Stack traces arrive under the `stack` attribute, which the FlareLog issue page shows. Cloudflare applies your Worker's source maps to the stacks in tail events, so they point at your original files and lines instead of the minified bundle. Wrangler uploads source maps by default from 4.150; on older versions, set `upload_source_maps = true` in the **producer** Worker's `wrangler.toml`.

### From SDK (application)
- Custom business logs
- Breadcrumbs and user context
- Handled errors with rich context
- Performance spans

Both appear in the same FlareLog dashboard with `source` field distinguishing them.

## Development

```bash
# Typecheck
npm run check

# Run OTLP encoder unit tests
npx tsx test/otlp-encoder.test.ts

# Deploy
npm run deploy
```

## Requirements

- Cloudflare Workers **Paid** or **Enterprise** plan (Tail Workers require paid plan)
- Node.js 18+
- Wrangler CLI

## License

MIT

## Support

- [FlareLog Documentation](https://flarelog.dev/docs)
- [Cloudflare Tail Workers](https://developers.cloudflare.com/workers/observability/logs/tail-workers/)
- [OpenTelemetry OTLP/HTTP spec](https://opentelemetry.io/docs/specs/otlp/#otlphttp)
- Issues: [GitHub Issues](https://github.com/flarelog-dev/tail-worker/issues)
