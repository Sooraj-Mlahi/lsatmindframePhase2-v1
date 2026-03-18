#!/bin/bash
set -e
echo "Installing Playwright browser..."
npx playwright install chromium 2>/dev/null || true
echo "Running full session audit..."
npx tsx scripts/full-session-audit.ts "$@"
