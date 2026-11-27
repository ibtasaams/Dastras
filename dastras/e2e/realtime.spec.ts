import { expect, test } from '@playwright/test';
import { API, finishTaskerSetup, loginAs, postTaskViaApi } from './helpers';

/** Phase 6: live "new offer" notification + real-time chat between two browsers. */
test.describe('Realtime', () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${API}/api/v1/health`).catch(() => null);
    test.skip(!health || !health.ok(), 'API is not running with a database');
  });

  test('customer sees the new-offer notification live, then both chat in real time', async ({
    browser,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'two-user flow runs once (desktop)');
    test.setTimeout(240_000);
    const suffix = String(Date.now()).slice(-6);

    const customer = await loginAs(browser, `0349${suffix}1`, { first: 'Sadia', last: 'Iqbal' });
    const taskId = await postTaskViaApi(customer.page, 'Repair dripping shower mixer', 3000);
    const tasker = await loginAs(browser, `0349${suffix}2`, { first: 'Kamran', last: 'Shah' });
    await finishTaskerSetup(tasker.page);

    // Customer waits on their task page (socket connected, no reload from here on)
    const c = customer.page;
    await c.goto(`/tasks/${taskId}`);
    await expect(c.getByText('Waiting for offers')).toBeVisible({ timeout: 20_000 });

    const t = tasker.page;
    await t.goto(`/tasks/${taskId}`);
    await t.getByRole('button', { name: 'Make an offer' }).click();
    await t.getByLabel('Your total price for the job').fill('3000');
    await t.getByLabel('Message to the Customer').fill('Can come this evening.');
    await t.getByRole('button', { name: 'Submit offer' }).click();

    // Live: notification bell + the offers list refresh without a reload
    await expect(c.getByRole('button', { name: /Notifications, 1 unread/ })).toBeVisible({
      timeout: 20_000,
    });
    await expect(c.getByRole('heading', { name: 'Offers (1)' })).toBeVisible({ timeout: 20_000 });

    // Accept & pay, then open the chat from S15
    await c.getByRole('link', { name: 'Accept' }).first().click();
    await c.getByRole('button', { name: /Confirm & pay/ }).click();
    await expect(c).toHaveURL(new RegExp(`/tasks/${taskId}import { expect, test } from '@playwright/test';
import { API, finishTaskerSetup, loginAs, postTaskViaApi } from './helpers';

/** Phase 6: live "new offer" notification + real-time chat between two browsers. */
test.describe('Realtime', () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${API}/api/v1/health`).catch(() => null);
    test.skip(!health || !health.ok(), 'API is not running with a database');
  });

  test('customer sees the new-offer notification live, then both chat in real time', async ({
    browser,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'two-user flow runs once (desktop)');
    test.setTimeout(240_000);
    const suffix = String(Date.now()).slice(-6);

    const customer = await loginAs(browser, `0349${suffix}1`, { first: 'Sadia', last: 'Iqbal' });
    const taskId = await postTaskViaApi(customer.page, 'Repair dripping shower mixer', 3000);
    const tasker = await loginAs(browser, `0349${suffix}2`, { first: 'Kamran', last: 'Shah' });
    await finishTaskerSetup(tasker.page);

    // Customer waits on their task page (socket connected, no reload from here on)
    const c = customer.page;
    await c.goto(`/tasks/${taskId}`);
    await expect(c.getByText('Waiting for offers')).toBeVisible({ timeout: 20_000 });

    const t = tasker.page;
    await t.goto(`/tasks/${taskId}`);
    await t.getByRole('button', { name: 'Make an offer' }).click();
    await t.getByLabel('Your total price for the job').fill('3000');
    await t.getByLabel('Message to the Customer').fill('Can come this evening.');
    await t.getByRole('button', { name: 'Submit offer' }).click();

    // Live: notification bell + the offers list refresh without a reload
    await expect(c.getByRole('button', { name: /Notifications, 1 unread/ })).toBeVisible({
      timeout: 20_000,
    });
    await expect(c.getByRole('heading', { name: 'Offers (1)' })).toBeVisible({ timeout: 20_000 });

    // Accept & pay, then open the chat from S15
    await c.getByRole('link', { name: 'Accept' }).first().click();
    await c.getByRole('button', { name: /Confirm & pay/ }).click();
    ), { timeout: 60_000 });
    await c.getByRole('link', { name: 'Message', exact: true }).click();
    await expect(c).toHaveURL(/\/messages\?c=/, { timeout: 20_000 });
    await expect(c.getByText(/Task assigned/)).toBeVisible();

    await t.goto(`/tasks/${taskId}`);
    await t.getByRole('link', { name: 'Message', exact: true }).click();
    await expect(t).toHaveURL(/\/messages\?c=/, { timeout: 20_000 });

    await c
      .getByLabel('Message', { exact: true })
      .fill('Hi Kamran, gate code is 4521. Please call 0300 1234567 when outside.');
    await c.getByRole('button', { name: 'Send' }).click();
    // Assigned pair → contact details are allowed and arrive live on the other side
    await expect(t.getByText(/gate code is 4521. Please call 0300 1234567/).last()).toBeVisible({
      timeout: 20_000,
    });

    await t.getByLabel('Message', { exact: true }).fill('On my way, 15 minutes.');
    await t.getByRole('button', { name: 'Send' }).click();
    // Shown in both the inbox preview and the thread bubble
    await expect(c.getByText('On my way, 15 minutes.').last()).toBeVisible({ timeout: 20_000 });

    await customer.ctx.close();
    await tasker.ctx.close();
  });
});
