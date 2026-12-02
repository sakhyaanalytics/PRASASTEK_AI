// QUICKWIN-16: testTimeout 15 s — several App-level UI journeys take 1.3–3 s alone and exceeded the 5 s default under
// full-suite parallel CPU load (timing only; no assertion changed). Tests with their own explicit timeout keep it.
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({plugins:[react()],server:{port:5173,proxy:{'/api':'http://localhost:3001'}},build:{outDir:'dist'},test:{environment:'jsdom',include:['tests/**/*.test.tsx'],setupFiles:['tests/setupTests.ts'],globals:false,restoreMocks:true,testTimeout:15000}});
