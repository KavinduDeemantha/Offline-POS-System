import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const apiEnvFile = resolve(process.cwd(), '../api/.env');
if (existsSync(apiEnvFile)) process.loadEnvFile(apiEnvFile);
const apiUrl = 'postgresql://darimac:dev@127.0.0.1:55432/darimac?schema=public';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5173', serviceWorkers: 'allow', trace: 'retain-on-failure' },
  webServer: [
    {
      command: `${npm} --workspace @darimac/api run start`, url: 'http://localhost:3000/api/health', reuseExistingServer: !process.env.CI,
      timeout: 60_000, env: { DATABASE_URL: process.env.DATABASE_URL ?? apiUrl, API_PORT: '3000', WEB_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'local-playwright-only-secret-at-least-32-characters', DEMO_ADMIN_PASSWORD: 'ChangeMe123!', DEMO_TERMINAL_SECRET: 'Terminal123!' },
    },
    {
      command: `${npm} --workspace @darimac/web run preview -- --host localhost --port 5173`, url: 'http://localhost:5173', reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
