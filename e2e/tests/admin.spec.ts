import { expect, test } from '@playwright/test';
import { ADMIN, OWNER, PLATFORM_ADMIN } from './env.js';
import { staffSignIn } from './staff.js';

test('brand owner sees the sales report', async ({ page }) => {
  await staffSignIn(page, ADMIN, OWNER);
  await page.getByRole('link', { name: 'Reports' }).click();
  await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
});

test('platform admin sees support tools and reconciliation', async ({ page }) => {
  await staffSignIn(page, ADMIN, PLATFORM_ADMIN);
  await page.getByRole('link', { name: 'Support (platform)' }).click();
  await expect(page.getByRole('heading', { name: 'Stuck orders' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Settlement reconciliation' })).toBeVisible();
});
