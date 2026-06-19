# FlareLog Tail Worker

Cloudflare Tail Worker template for [FlareLog](https://flarelog.dev/) - captures infrastructure-level logs, CPU usage, memory consumption, and unhandled errors from your Workers.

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
[Producer Worker] → [Tail Worker] → [FlareLog Dashboard]
     ↓                    ↓
  SDK logs            Infrastructure logs
  (business logic)    (CPU, memory, crashes)
```

Both streams feed into the same FlareLog project for unified observability.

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

### 4. Configure which Workers to monitor

Edit `wrangler.toml`:

```toml
[[tail_consumers]]
service = "your-producer-worker-1"

[[tail_consumers]]
service = "your-producer-worker-2"
```

### 5. Deploy

```bash
npm run deploy
```

## Configuration

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `FLARELOG_API_KEY` | Yes | - | Your FlareLog API key (scoped to a project) |
| `FLARELOG_ENDPOINT` | No | `https://flarelog.dev/api/trpc/log.ingest` | FlareLog API endpoint |
| `TRACK_COST` | No | `true` | Enable cost tracking per request |
| `PRICING_TIER` | No | `paid` | Cloudflare pricing tier (free, paid, enterprise) |
| `MIN_LOG_LEVEL` | No | `warn` | Minimum log level to forward |
| `FORWARD_CONSOLE_LOGS` | No | `true` | Forward console.log output |
| `FORWARD_EXCEPTIONS` | No | `true` | Forward exceptions |
| `FORWARD_OUTCOMES` | No | `true` | Forward Worker outcomes |
| `BATCH_SIZE` | No | `10` | Batch size for sending logs |
| `BATCH_TIMEOUT_MS` | No | `5000` | Batch timeout (ms) |

## Alerting

Alerting (error cooldown, cost spike detection, cost threshold alerts, and email delivery) is handled entirely server-side by the [FlareLog.dev](https://flarelog.dev/) platform. The tail-worker is a thin forwarder — it captures infrastructure data, estimates cost, and sends it to FlareLog. The platform then:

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
Cost = (Requests × $0.30/million) + (CPU-ms × $12.50/million)
```

Memory is fixed at 128 MB on Workers and is not a billing dimension.

**Example costs (Paid plan):**
- Simple request (1ms CPU): ~$0.0000003 + $0.0000125 = ~$0.0000128
- Heavy computation (100ms CPU): ~$0.0000003 + $0.00125 = ~$0.00125

Cost data is included in all log entries as `estimatedCost`.

## What Gets Logged

### From Tail Worker (infrastructure)
- Worker outcomes (ok, exception, exceeded CPU/memory)
- CPU time and memory usage
- **Estimated cost per request (USD)**
- Console log output (debug, info, warn, error)
- Unhandled exceptions with stack traces
- Request/response details (method, URL, status)
- Colo region and subrequest count
- Wall clock duration

### From SDK (application)
- Custom business logs
- Breadcrumbs and user context
- Handled errors with rich context
- Performance spans

Both appear in the same FlareLog dashboard with `source` field distinguishing them.

## Requirements

- Cloudflare Workers **Paid** or **Enterprise** plan (Tail Workers require paid plan)
- Node.js 18+
- Wrangler CLI

## License

MIT

## Support

- [FlareLog Documentation](https://flarelog.dev/docs)
- [Cloudflare Tail Workers](https://developers.cloudflare.com/workers/observability/logs/tail-workers/)
- Issues: [GitHub Issues](https://github.com/flarelog-dev/tail-worker/issues)
