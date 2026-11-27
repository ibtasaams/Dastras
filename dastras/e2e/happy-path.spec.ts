import { expect, test } from '@playwright/test';
import { API, finishTaskerSetup, loginAs, postTaskViaApi } from './helpers';

/**
 * Phase 5: the whole money loop with two browser contexts.
 * Rs 2,500 offer → Customer pays Rs 2,649 → Tasker requests payment → Customer releases →
 * Tasker sees Rs 2,250 → both review (double-blind).
 */
test.describe('Protected Payment happy path', () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${API}/api/v1/health`).catch(() => null);
    test.skip(!health || !health.ok(), 'API is not running with a database');
  });

  test('accept & pay → request payment → release → reviews', async ({ browser }, info) => {
    test.skip(info.project.name === 'mobile', 'two-user flow runs once (desktop)');
    test.setTimeout(240_000);
    const suffix = String(Date.now()).slice(-6);

    const customer = await loginAs(browser, `0348${suffix}1`, { first: 'Ayesha', last: 'Malik' });
    const taskId = await postTaskViaApi(customer.page, 'Fix leaking kitchen sink tap', 2500);

    const tasker = await loginAs(browser, `0348${suffix}2`, { first: 'Bilal', last: 'Hussain' });
    await finishTaskerSetup(tasker.page);
    await tasker.page.goto(`/tasks/${taskId}`);
    await tasker.page.getByRole('button', { name: 'Make an offer' }).click();
    await tasker.page.getByLabel('Your total price for the job').fill('2500');
    await tasker.page
      .getByLabel('Message to the Customer')
      .fill('Experienced plumber, can come today.');
    await tasker.page.getByRole('button', { name: 'Submit offer' }).click();
    await expect(tasker.page.getByText('Your offer')).toBeVisible({ timeout: 20_000 });

    // S12 → S14: accept and pay Rs 2,649
    const c = customer.page;
    await c.goto(`/tasks/${taskId}`);
    await c.getByRole('link', { name: 'Accept' }).first().click();
    await expect(c.getByText('Connection fee')).toBeVisible({ timeout: 20_000 });
    await expect(c.getByText('Rs 149')).toBeVisible();
    await c.getByRole('button', { name: 'Confirm & pay Rs 2,649' }).click();
    await expect(c).toHaveURL(new RegExp(`/tasks/${taskId}import { expect, test } from '@playwright/test';
import { API, finishTaskerSetup, loginAs, postTaskViaApi } from './helpers';

/**
 * Phase 5: the whole money loop with two browser contexts.
 * Rs 2,500 offer → Customer pays Rs 2,649 → Tasker requests payment → Customer releases →
 * Tasker sees Rs 2,250 → both review (double-blind).
 */
test.describe('Protected Payment happy path', () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${API}/api/v1/health`).catch(() => null);
    test.skip(!health || !health.ok(), 'API is not running with a database');
  });

  test('accept & pay → request payment → release → reviews', async ({ browser }, info) => {
    test.skip(info.project.name === 'mobile', 'two-user flow runs once (desktop)');
    test.setTimeout(240_000);
    const suffix = String(Date.now()).slice(-6);

    const customer = await loginAs(browser, `0348${suffix}1`, { first: 'Ayesha', last: 'Malik' });
    const taskId = await postTaskViaApi(customer.page, 'Fix leaking kitchen sink tap', 2500);

    const tasker = await loginAs(browser, `0348${suffix}2`, { first: 'Bilal', last: 'Hussain' });
    await finishTaskerSetup(tasker.page);
    await tasker.page.goto(`/tasks/${taskId}`);
    await tasker.page.getByRole('button', { name: 'Make an offer' }).click();
    await tasker.page.getByLabel('Your total price for the job').fill('2500');
    await tasker.page
      .getByLabel('Message to the Customer')
      .fill('Experienced plumber, can come today.');
    await tasker.page.getByRole('button', { name: 'Submit offer' }).click();
    await expect(tasker.page.getByText('Your offer')).toBeVisible({ timeout: 20_000 });

    // S12 → S14: accept and pay Rs 2,649
    const c = customer.page;
    await c.goto(`/tasks/${taskId}`);
    await c.getByRole('link', { name: 'Accept' }).first().click();
    await expect(c.getByText('Connection fee')).toBeVisible({ timeout: 20_000 });
    await expect(c.getByText('Rs 149')).toBeVisible();
    await c.getByRole('button', { name: 'Confirm & pay Rs 2,649' }).click();
    ), { timeout: 60_000 });
    await expect(c.getByText('You assigned Bilal H.')).toBeVisible();
    await expect(c.getByText(/Protected Payment/)).toBeVisible();
    await expect(c.getByText(/You paid Rs 2,649/)).toBeVisible();

    // S23: Tasker requests payment
    const t = tasker.page;
    await t.goto(`/tasks/${taskId}`);
    await expect(t.getByText(/You’ll receive Rs 2,250/)).toBeVisible({ timeout: 20_000 });
    await t.getByRole('button', { name: 'Request payment' }).click();
    await t.getByRole('button', { name: 'Yes, the job is done' }).click();
    await expect(t.getByText('Waiting for the Customer to release payment.')).toBeVisible({
      timeout: 20_000,
    });

    // S16: Customer releases
    await c.reload();
    await c.getByRole('button', { name: 'Release payment' }).click();
    await c.getByLabel('The work is done as described').check();
    await c.getByLabel('I have inspected the work').check();
    await c.getByRole('button', { name: 'Release Rs 2,500' }).click();
    await c.getByRole('button', { name: 'Yes, release' }).click();
    await expect(c.getByText('Payment released')).toBeVisible({ timeout: 20_000 });

    // S33: double-blind reviews
    await c.getByRole('radio', { name: '5 stars' }).click();
    await c.getByLabel('Review text').fill('Quick, tidy and friendly.');
    await c.getByRole('button', { name: 'Submit review' }).click();
    await expect(c.getByText(/Hidden until your Tasker reviews you/)).toBeVisible({
      timeout: 20_000,
    });

    await t.reload();
    await expect(t.getByText(/Released to your balance/)).toBeVisible({ timeout: 20_000 });
    await t.getByRole('radio', { name: '5 stars' }).click();
    await t.getByRole('button', { name: 'Submit review' }).click();
    await expect(t.getByText('They gave you 5 stars: “Quick, tidy and friendly.”')).toBeVisible({
      timeout: 20_000,
    });

    // S24: earnings show the Rs 2,250 available
    await t.goto('/tasker/dashboard');
    await expect(t.getByText('Rs 2,250')).toBeVisible({ timeout: 20_000 });

    await customer.ctx.close();
    await tasker.ctx.close();
  });
});
