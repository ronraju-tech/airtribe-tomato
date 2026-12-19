import type { Page } from '@playwright/test';
import { OTP, STAFF_PASSWORD } from './env.js';

/** The two-step staff sign-in shared by the console and the admin app. */
export async function staffSignIn(page: Page, url: string, email: string) {
  await page.goto(url);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(STAFF_PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Code sent to your phone').fill(OTP);
  await page.getByRole('button', { name: 'Verify' }).click();
}
