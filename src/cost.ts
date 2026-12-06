/**
 * Per-request cost estimate at Cloudflare Workers list prices (Standard usage
 * model): $0.30 per million requests and $0.02 per million CPU milliseconds.
 * https://developers.cloudflare.com/workers/platform/pricing/
 *
 * It ignores the monthly included allowance (10M requests, 30M CPU-ms), so it
 * is the marginal cost of a request once that allowance is used up.
 */
const RATES = {
  paid: { perMillionRequests: 0.3, perMillionCpuMs: 0.02 },
  // Enterprise pricing is negotiated; list prices are used as an estimate.
  enterprise: { perMillionRequests: 0.3, perMillionCpuMs: 0.02 },
} as const;

export function estimateCost(
  cpuTimeMs: number | undefined,
  pricingTier: "free" | "paid" | "enterprise"
): number | undefined {
  if (!cpuTimeMs || pricingTier === "free") return undefined;
  const rate = RATES[pricingTier];
  return rate.perMillionRequests / 1_000_000 + (cpuTimeMs * rate.perMillionCpuMs) / 1_000_000;
}
