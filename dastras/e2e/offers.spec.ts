import { expect, test } from '@playwright/test';
import { API, finishTaskerSetup, loginAs, postTaskViaApi } from './helpers';

/** Phase 4: a Tasker offers (contact details hidden, live "You'll receive"); the owner sees it. */
test.describe('S21 / S12 offers', () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${API}/api/v1/health`).catch(() => null);
    test.skip(!health || !health.ok(), 'API is not running with a database');
  });

  test('Tasker makes an offer with a phone number; owner sees it masked', async ({
    browser,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'two-user flow runs once (desktop)');
    test.setTimeout(180_000);
    const suffix = String(Date.now()).slice(-6);

    const owner = await loginAs(browser, `0347${suffix}1`, { first: 'Owais', last: 'Raza' });
    const task = await postTaskViaApi(owner.page, 'Fix leaking bathroom tap', 2500);

    const tasker = await loginAs(browser, `0347${suffix}2`, { first: 'Tariq', last: 'Mehmood' });
    await finishTaskerSetup(tasker.page);
    await tasker.page.goto(`/tasks/${task}`);
    await tasker.page.getByRole('button', { name: 'Make an offer' }).click();
    await tasker.page.getByLabel('Your total price for the job').fill('2500');
    await expect(tasker.page.getByText(/You’ll receive\s*Rs 2,250/)).toBeVisible({
      timeout: 15_000,
    });
    await tasker.page
      .getByLabel('Message to the Customer')
      .fill('I can fix it today. Call me 0300 1234567');
    await expect(tasker.page.getByText(/will be hidden/i)).toBeVisible();
    await tasker.page.getByRole('button', { name: 'Submit offer' }).click();
    await expect(tasker.page.getByText('Your offer')).toBeVisible({ timeout: 20_000 });
    await expect(tasker.page.getByText('I can fix it today. Call me [hidden]')).toBeVisible();

    await owner.page.goto(`/tasks/${task}`);
    await expect(owner.page.getByRole('heading', { name: 'Offers (1)' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(owner.page.getByText('I can fix it today. Call me [hidden]')).toBeVisible();
    await expect(owner.page.getByText('0300 1234567')).toHaveCount(0);

    await owner.ctx.close();
    await tasker.ctx.close();
  });
});
