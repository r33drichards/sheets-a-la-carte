import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', testMatch: 'browser.spec.js',
  use: { baseURL:'http://127.0.0.1:4173', browserName:'chromium', channel:process.env.PLAYWRIGHT_CHANNEL || undefined },
  webServer: { command:'npm run build && npm exec vite -- preview --host 127.0.0.1 --port 4173 --strictPort', url:'http://127.0.0.1:4173', reuseExistingServer:false },
});
