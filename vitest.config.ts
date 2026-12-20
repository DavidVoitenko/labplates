import { defineConfig } from 'vitest/config';

// The drawing tests render whole plates many times. Shared CI machines need longer than 5 seconds.
export default defineConfig({ test: { testTimeout: 60_000 } });
