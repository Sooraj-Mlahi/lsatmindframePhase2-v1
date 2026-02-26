import axios from 'axios';

const POSTHOG_HOST = process.env.POSTHOG_HOST || process.env.VITE_PUBLIC_POSTHOG_HOST || 'https://app.posthog.com';
const API_KEY = process.env.POSTHOG_API_KEY || process.env.VITE_PUBLIC_POSTHOG_KEY || '';

const PILOT_FILTER = { key: 'pilot_cohort', value: 'pilot_1', operator: 'exact', type: 'event' };

const dashboards = [
  {
    name: 'Pilot — Cohort Scorecard',
    description: 'Key metrics by pilot cohort: users, avg REI, batch completion rate',
    filters: { properties: [PILOT_FILTER] },
    tiles: [
      { title: 'Active users by pilot_cohort', insight: { type: 'dau_by_prop', prop: 'pilot_cohort', properties: [PILOT_FILTER] } },
      { title: 'Avg REI by pilot_cohort', insight: { type: 'average_event_prop', event: 'batch_completed', prop: 'rei', properties: [PILOT_FILTER] } },
      { title: 'Batch completion rate', insight: { type: 'event_conversion', from: 'batch_started', to: 'batch_completed', properties: [PILOT_FILTER] } },
    ],
  },
  {
    name: 'Batch Performance',
    description: 'REI distribution, batch counts and avg accuracy over time',
    filters: { properties: [PILOT_FILTER] },
    tiles: [
      { title: 'REI distribution (histogram)', insight: { type: 'histogram', event: 'batch_completed', prop: 'rei', properties: [PILOT_FILTER] } },
      { title: 'Avg accuracy by batch_number', insight: { type: 'timeseries', event: 'batch_completed', prop: 'accuracy', properties: [PILOT_FILTER] } },
      { title: 'Batches completed per day', insight: { type: 'timeseries', event: 'batch_completed', properties: [PILOT_FILTER] } },
    ],
  },
  {
    name: 'AI Reliability',
    description: 'AI request success/failure/schema/fallback rates',
    filters: { properties: [PILOT_FILTER] },
    tiles: [
      { title: 'AI requests — success vs failed', insight: { type: 'event_breakdown', event: 'ai_request_succeeded', compare: ['ai_request_failed'], properties: [PILOT_FILTER] } },
      { title: 'Schema invalid / fallback used / retries', insight: { type: 'event_breakdown', events: ['ai_schema_invalid', 'ai_fallback_used', 'ai_retry'], properties: [PILOT_FILTER] } },
      { title: 'AI latency (median)', insight: { type: 'median_event_prop', event: 'ai_request_succeeded', prop: 'latencyMs', properties: [PILOT_FILTER] } },
    ],
  },
];

const savedViews = [
  {
    name: 'Pilot Export View',
    description: 'Saved view filtered to pilot_1 cohort for data export and analysis',
    filters: {
      properties: [PILOT_FILTER],
      events: [
        { id: 'batch_started', name: 'batch_started', type: 'events' },
        { id: 'batch_completed', name: 'batch_completed', type: 'events' },
        { id: 'insights_generated', name: 'insights_generated', type: 'events' },
        { id: 'insights_viewed', name: 'insights_viewed', type: 'events' },
      ],
      display: 'ActionsTable',
    },
  },
];

async function tryCreate() {
  if (!API_KEY) {
    console.log('POSTHOG_API_KEY not configured — printing dashboard JSON for manual import:\n');
    console.log('=== DASHBOARDS ===');
    console.log(JSON.stringify(dashboards, null, 2));
    console.log('\n=== SAVED VIEWS (Pilot Export View) ===');
    console.log(JSON.stringify(savedViews, null, 2));
    return;
  }

  const base = `${POSTHOG_HOST.replace(/\/$/, '')}`;
  try {
    await axios.get(`${base}/api/`, { headers: { Authorization: `Bearer ${API_KEY}` } });

    for (const d of dashboards) {
      try {
        console.log(`Attempting to create dashboard: ${d.name}`);
        await axios.post(`${base}/api/dashboard/`, d, { headers: { Authorization: `Bearer ${API_KEY}` } });
        console.log(`  Created (or already exists) — ${d.name}`);
      } catch (err: any) {
        console.warn(`  Could not create dashboard '${d.name}' via API — error: ${err?.response?.status || err.message}`);
        console.log(JSON.stringify(d, null, 2));
      }
    }

    for (const sv of savedViews) {
      try {
        console.log(`Attempting to create saved view: ${sv.name}`);
        await axios.post(`${base}/api/insight/`, {
          name: sv.name,
          description: sv.description,
          ...sv.filters,
          saved: true,
        }, { headers: { Authorization: `Bearer ${API_KEY}` } });
        console.log(`  Created (or already exists) — ${sv.name}`);
      } catch (err: any) {
        console.warn(`  Could not create saved view '${sv.name}' via API — error: ${err?.response?.status || err.message}`);
        console.log(JSON.stringify(sv, null, 2));
      }
    }
  } catch (err) {
    console.warn('PostHog API not reachable or API key invalid; printing definitions for manual import.');
    console.log('=== DASHBOARDS ===');
    console.log(JSON.stringify(dashboards, null, 2));
    console.log('\n=== SAVED VIEWS (Pilot Export View) ===');
    console.log(JSON.stringify(savedViews, null, 2));
  }
}

const isMain = import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('create-posthog-dashboards.ts');
if (isMain) {
  tryCreate().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
}

export { dashboards, savedViews };
