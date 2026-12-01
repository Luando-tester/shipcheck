import type { ReleaseSample } from "../types/shipcheck.js";

/**
 * Three realistic candidate release scenarios clearly labeled as Sample inputs:
 * 1) Small low-risk bugfix (expected direction: GO)
 * 2) Risky database migration (expected direction: NO-GO)
 * 3) Large multi-service feature (expected direction: GO WITH CAUTION)
 */
export const RELEASE_SAMPLES: readonly ReleaseSample[] = [
  {
    id: "sample-bugfix-go",
    badgeLabel: "Sample 1 · Bugfix",
    title: "Fix CSV Export Escaping on Commas",
    scenarioType: "low_risk_bugfix",
    releaseNotes: [
      "PR #412 — Fix CSV export quoting for invoice descriptions containing commas",
      "- Scope: Only src/reports/csvExporter.ts and tests/reports/csvExporter.test.ts.",
      "- Change: Wrap values containing commas, quotes, or newlines in RFC 4180 double quotes and escape internal quotes.",
      "- Dependencies: No database changes, no queue or external API changes, no feature flag required.",
      "- Tests: Added unit tests for commas, embedded quotes, empty fields, and UTF-8 characters; existing report unit tests pass.",
      "- Rollback: Revert single commit on main; previous exporter code is self-contained.",
      "- Monitoring: Standard error rate and export duration metrics already tracked on /api/reports/export.",
    ].join("\n"),
  },
  {
    id: "sample-db-migration-nogo",
    badgeLabel: "Sample 2 · DB Migration",
    title: "Destructive Billing Ledger Column Rewrite",
    scenarioType: "high_risk_db_migration",
    releaseNotes: [
      "PR #589 — Alter billing_ledger.amount_cents to BIGINT and backfill historical rows in-place",
      "- Scope: Production PostgreSQL billing_ledger table (~45M rows), billing-worker, and invoice-api.",
      "- Change: Single synchronous ALTER TABLE ... TYPE BIGINT followed by an inline update loop across all rows during peak traffic.",
      "- Rollback: No down-migration script written; old billing-worker cannot read the rewritten ledger format once applied.",
      "- Tests: Only tested locally on a 500-row SQLite/Postgres seed; no staging load run or migration dry-run against a production snapshot.",
      "- Observability: No new lock-wait, replication-lag, or dead-letter alert configured for this migration.",
    ].join("\n"),
  },
  {
    id: "sample-large-feature-caution",
    badgeLabel: "Sample 3 · Large Feature",
    title: "Real-Time Webhook Delivery & Retry Engine",
    scenarioType: "large_feature",
    releaseNotes: [
      "PR #640 — Introduce outbound webhook dispatcher with exponential backoff and signature headers",
      "- Scope: Touches webhook-dispatcher worker, customer-integrations API, outbound queue consumer, and webhook settings UI.",
      "- Flag & Rollback: Gated behind per-tenant feature flag `webhooks.v2.enabled`; disabling the flag stops new dispatches while keeping existing queue items intact.",
      "- Tests: Unit tests cover HMAC signing and backoff intervals; integration tests against a mock receiver pass, but live burst-load tests under rate-limited endpoints have not been run yet.",
      "- Monitoring: Delivery latency and HTTP status counters added; dead-letter queue depth alert threshold is still pending confirmation with on-call.",
    ].join("\n"),
  },
];
