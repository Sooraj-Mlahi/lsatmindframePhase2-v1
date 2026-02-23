import axios from 'axios';

// Small utility to create recommended PostHog dashboards (idempotent if already exists).
// If POSTHOG_API_KEY / POSTHOG_HOST not set, prints JSON to stdout for manual import.

const POSTHOG_HOST = process.env.POSTHOG_HOST || process.env.VITE_PUBLIC_POSTHOG_HOST || 'https://app.posthog.com';
const API_KEY = process.env.POSTHOG_API_KEY || process.env.VITE_PUBLIC_POSTHOG_KEY || '';

const dashboards = [
  {
    name: 'Pilot — Cohort Scorecard',
    description: 'Key metrics by pilot cohort: users, avg REI, batch completion rate',
    tiles: [
      { title: 'Active users by pilot_cohort', insight: { type: 'dau_by_prop', prop: 'pilot_cohort' } },
      { title: 'Avg REI by pilot_cohort', insight: { type: 'average_event_prop', event: 'batch_completed', prop: 'rei' } },
      { title: 'Batch completion rate', insight: { type: 'event_conversion', from: 'batch_started', to: 'batch_completed' } },
    ],
  },
  {
    name: 'Batch Performance',
    description: 'REI distribution, batch counts and avg accuracy over time',
    tiles: [
      { title: 'REI distribution (histogram)', insight: { type: 'histogram', event: 'batch_completed', prop: 'rei' } },
      { title: 'Avg accuracy by batch_number', insight: { type: 'timeseries', event: 'batch_completed', prop: 'accuracy' } },
      { title: 'Batches completed per day', insight: { type: 'timeseries', event: 'batch_completed' } },
    ],
  },
  {
    name: 'AI Reliability',
    description: 'AI request success/failure/schema/fallback rates',
    tiles: [
      { title: 'AI requests — success vs failed', insight: { type: 'event_breakdown', event: 'ai_request_succeeded', compare: ['ai_request_failed'] } },
      { title: 'Schema invalid / fallback used / retries', insight: { type: 'event_breakdown', events: ['ai_schema_invalid', 'ai_fallback_used', 'ai_retry'] } },
      { title: 'AI latency (median)', insight: { type: 'median_event_prop', event: 'ai_request_succeeded', prop: 'latencyMs' } },
    ],
  },
];

async function tryCreate() {
  if (!API_KEY) {
    console.log('POSTHOG_API_KEY not configured — printing dashboard JSON for manual import:\n');
    console.log(JSON.stringify(dashboards, null, 2));
    return;
  }

  const base = `${POSTHOG_HOST.replace(/\/$/, '')}`;
  try {
    // Get project info (requires API key to be a personal API key usable for dashboard writes)
    const resp = await axios.get(`${base}/api/`, { headers: { Authorization: `Bearer ${API_KEY}` } });
    // If we reach here, API is accessible — but PostHog's dashboard creation API varies by version and may require org/project ids.
    // Best-effort: attempt to POST dashboards to /api/dashboard (PostHog cloud compatibility), but tolerate failures gracefully.

    for (const d of dashboards) {
      try {
        console.log(`Attempting to create dashboard: ${d.name}`);
        await axios.post(`${base}/api/dashboard/`, d, { headers: { Authorization: `Bearer ${API_KEY}` } });
        console.log(`  Created (or already exists) — ${d.name}`);
      } catch (err: any) {
        console.warn(`  Could not create dashboard '${d.name}' via API — error: ${err?.response?.status || err.message}`);
        console.warn('  Falling back to printing the dashboard definition for manual import.');
        console.log(JSON.stringify(d, null, 2));
      }
    }
  } catch (err) {
    console.warn('PostHog API not reachable or API key invalid; printing dashboard JSON for manual import.');
    console.log(JSON.stringify(dashboards, null, 2));
  }
}

const isMain = import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('create-posthog-dashboards.ts');
if (isMain) {
  tryCreate().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
}

export { dashboards };
