import { expect, test } from '@playwright/test';
import { CONSOLE, KITCHEN, OTP, WEB } from './env.js';
import { staffSignIn } from './staff.js';

// The core loop across apps: a customer orders on the web store, the kitchen accepts and finishes it in the
// outlet console, and the customer's order page follows along.
test('customer orders takeaway, kitchen accepts and hands over', async ({ browser }) => {
  const customer = await browser.newPage();
  const note = `e2e ${Date.now()}`;
  await customer.goto(WEB);
  await customer.getByRole('listitem').filter({ hasText: 'Hara Bhara Kebab' }).getByRole('button', { name: 'Add' }).click();
  await customer.getByRole('complementary', { name: 'Cart' }).getByRole('link', { name: 'Checkout' }).click();
  await customer.getByLabel('Mobile number').fill('9000000000');
  await customer.getByRole('button', { name: 'Send code' }).click();
  await customer.getByLabel('Code').fill(OTP);
  await customer.getByRole('button', { name: 'Verify' }).click();
  await customer.getByRole('radio', { name: 'Takeaway' }).check();
  await customer.getByLabel('Note for the kitchen (optional)').fill(note);
  await customer.getByRole('button', { name: /^Place order/ }).click();
  await expect(customer).toHaveURL(/\/order\/[0-9a-f-]{36}$/);
  await expect(customer.getByText('Sent to the restaurant')).toBeVisible();

  const kitchen = await browser.newPage();
  await staffSignIn(kitchen, CONSOLE, KITCHEN);
  const card = kitchen.locator('article.order').filter({ hasText: note });
  await expect(card).toBeVisible();
  await card.getByLabel('Prep time').selectOption('10');
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect(card.getByRole('button', { name: 'Mark ready' })).toBeVisible();

  await customer.reload();
  await expect(customer.getByText('The restaurant is preparing it')).toBeVisible();

  await card.getByRole('button', { name: 'Mark ready' }).click();
  await card.getByRole('button', { name: 'Handed over' }).click();
  await expect(card).toBeHidden(); // a collected order leaves the inbox
});
