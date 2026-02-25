
import { PostHog } from 'posthog-node';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const client = new PostHog(
    process.env.POSTHOG_API_KEY || 'phc_TEST_KEY_NOOP',
    { host: process.env.POSTHOG_HOST || 'https://app.posthog.com' }
);

let APP_VERSION = '1.0.0';
try {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'));
    APP_VERSION = pkg.version || '1.0.0';
} catch {}
const PILOT_COHORT = 'pilot_1';

// In-memory dry-run buffer (dev only) so tests can assert emitted events
const dryRunEvents: Array<{ event: string; distinctId: string; properties: Record<string, any>; ts: string }> = [];

export function getDryRunEvents() {
    return dryRunEvents.slice().reverse(); // newest first
}

export function clearDryRunEvents() {
    dryRunEvents.length = 0;
}

function normalizeEnv(nodeEnv: string | undefined) {
    if (!nodeEnv) return 'dev';
    const n = nodeEnv.toLowerCase();
    if (n === 'production') return 'prod';
    if (n === 'staging') return 'staging';
    return 'dev';
}

function getGlobalProperties(): Record<string, any> {
    return {
        pilot_cohort: PILOT_COHORT,
        app_version: APP_VERSION,
        env: normalizeEnv(process.env.NODE_ENV),
    };
}

export function captureEvent(eventName: string, distinctId: string, properties: Record<string, any> = {}) {
    const mergedProperties = { ...getGlobalProperties(), ...properties };
    const record = { event: eventName, distinctId, properties: mergedProperties, ts: new Date().toISOString() };

    // Always record events locally in non-production for acceptance & debugging
    if (process.env.NODE_ENV !== 'production') {
        dryRunEvents.push(record);
        if (dryRunEvents.length > 200) dryRunEvents.shift();
    }

    // If no POSTHOG_API_KEY configured, act as dry-run and skip sending to remote
    if (!process.env.POSTHOG_API_KEY) {
        console.log(`[PostHog] (Dry Run) ${eventName} for ${distinctId}`, mergedProperties);
        return;
    }

    try {
        console.log(`[PostHog] CAPTURE: "${eventName}" for ${distinctId}`, JSON.stringify(mergedProperties));
        client.capture({
            distinctId,
            event: eventName,
            properties: mergedProperties,
        });
    } catch (error) {
        console.error('[PostHog] Error capturing event:', error);
    }
}

export function getAppVersion() {
    return APP_VERSION;
}

export function shutdownPostHog() {
    client.shutdown();
}
