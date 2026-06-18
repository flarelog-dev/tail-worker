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

# Optional: Set alert webhook URL (Slack/Discord/HTTP)
wrangler secret put ALERT_WEBHOOK_URL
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
| `ALERT_WEBHOOK_URL` | No | - | Webhook URL for critical alerts |
 | `ALERT_ON_CPU_EXCEEDED` | No | `true` | Alert when CPU limit exceeded |
| `ALERT_ON_MEMORY_EXCEEDED` | No | `true` | Alert when memory limit exceeded |
| `ALERT_ON_EXCEPTION` | No | `true` | Alert on unhandled exceptions |
| `ALERT_ON_EXCEEDED_CPU` | No | `true` | Alert on CPU threshold |
| `ALERT_ON_COST_SPIKE` | No | `true` | Alert on cost spikes |
| `CPU_THRESHOLD_MS` | No | `50` | CPU usage threshold (ms) |
| `DURATION_THRESHOLD_MS` | No | `1000` | Request duration threshold (ms) |
| `TRACK_COST` | No | `true` | Enable cost tracking per request |
| `PRICING_TIER` | No | `paid` | Cloudflare pricing tier (free, paid, enterprise) |
| `COST_THRESHOLD_USD` | No | `0.001` | Cost threshold per request (USD) |
| `COST_SPIKE_MULTIPLIER` | No | `3` | Cost spike multiplier above average |
| `MIN_LOG_LEVEL` | No | `warn` | Minimum log level to forward |
| `FORWARD_CONSOLE_LOGS` | No | `true` | Forward console.log output |
| `FORWARD_EXCEPTIONS` | No | `true` | Forward exceptions |
| `FORWARD_OUTCOMES` | No | `true` | Forward Worker outcomes |
| `BATCH_SIZE` | No | `10` | Batch size for sending logs |
| `BATCH_TIMEOUT_MS` | No | `5000` | Batch timeout (ms) |

## Alerting

The Tail Worker can send alerts for critical events:

- **CPU exceeded**: Worker hit CPU limit
- **Memory exceeded**: Worker hit memory limit
- **Exception**: Unhandled exception occurred
- **CPU threshold**: CPU usage above threshold
- **Duration threshold**: Request took too long
- **Cost spike**: Cost is X times above average (configurable multiplier)
- **Cost threshold**: Single request cost exceeds threshold (configurable USD)

Alerts are emitted as `ERROR`-level logs and sent to FlareLog, which can email you automatically based on your project alert settings. They also support webhook delivery (Slack/Discord/HTTP) with 1-minute cooldown between same alerts.

### Cost Tracking

The Tail Worker estimates cost per request based on:
- CPU time (ms)
- Memory usage (bytes)
- Cloudflare pricing tier (free/paid/enterprise)

**Cost estimation formula:**
```
Cost = (Request base cost) + (CPU time × Memory × Compute rate)
```

**Example costs:**
- Simple request: ~$0.000001
- Heavy computation: ~$0.0001
- Cost spike: 3x+ above average

Cost data is included in all log entries as `estimatedCost` and `estimatedCostUsd`.

### Slack Webhook Format

```json
{
  "text": "🚨 Worker \"my-worker\" crashed with exception",
  "type": "exception",
  "scriptName": "my-worker",
  "outcome": "exception",
  "estimatedCost": 0.000123,
  "estimatedCostUsd": 0.000123,
  "timestamp": "2024-01-01T00:00:00.000Z"
}
```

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
