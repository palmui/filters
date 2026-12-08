import { defineConfig } from '@playwright/test';
export default defineConfig({
  forbidOnly: !!process.env.CI,testDir:'tests/browser',timeout:15000,use:{baseURL:'http://127.0.0.1:5174',browserName:'chromium'},webServer:{command:'npm run serve',url:'http://127.0.0.1:5174/tests/browser/fixture.html',reuseExistingServer:!process.env.CI}});
