import { defineConfig } from 'vitest/config';

// Run in a zone that is not UTC, so tests catch days bucketed in UTC
// instead of local time (an evening play must stay on its own day).
process.env.TZ = 'America/New_York';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.js'],
    environment: 'node',
  },
});
