import { expect, test } from '@playwright/test';
import { API, PNG_1PX, apiAs, finishTaskerSetup, loginAs, postTaskViaApi } from './helpers';

/** Phase 7: a Tasker applies for ID, a Customer disputes, the admin approves, decides, checks the ledger. */
test.describe('Admin console', () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${API}/api/v1/health`).catch(() => null);
    test.skip(!health || !health.ok(), 'API is not running with a database');
  });

  test('admin approves a CNIC, decides a dispute and sees a balanced ledger', async ({
    browser,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'multi-user flow runs once (desktop)');
    test.setTimeout(300_000);
    const suffix = String(Date.now()).slice(-6);

    // S26: the Tasker applies for an ID badge through the UI
    const tasker = await loginAs(browser, `0331${suffix}2`, { first: 'Faisal', last: 'Butt' });
    await finishTaskerSetup(tasker.page);
    const t = tasker.page;
    await t.goto('/verification');
    await t.getByRole('button', { name: 'Start' }).first().click();
    for (const label of ['CNIC front', 'CNIC back', 'Selfie holding your CNIC']) {
      await t
        .locator('label', { hasText: label })
        .locator('input[type=file]')
        .setInputFiles({ name: 'doc.png', mimeType: 'image/png', buffer: PNG_1PX });
    }
    // Unique per run (older runs leave pending checks in the app DB)
    const cnic = `35202-${suffix}4-1`;
    const masked = `CNIC •••••-••••${suffix.slice(4)}4-1`;
    await t.getByLabel('CNIC number').fill(cnic);
    await expect(t.getByRole('button', { name: 'Submit for review' })).toBeEnabled({
      timeout: 30_000,
    });
    await t.getByRole('button', { name: 'Submit for review' }).click();
    await expect(t.getByText('In review')).toBeVisible({ timeout: 20_000 });

    // A Rs 3,000 task gets assigned to this Tasker (fast path through the API)
    const customer = await loginAs(browser, `0331${suffix}1`, { first: 'Rabia', last: 'Aslam' });
    const c = customer.page;
    const taskId = await postTaskViaApi(c, 'Install a ceiling fan in the lounge', 3000);
    const offer = await apiAs<{ mine: { id: string } }>(t, 'POST', `/tasks/${taskId}/offers`, {
      amount: 3000,
      message: 'Can do tomorrow.',
    });
    await apiAs(
      c,
      'POST',
      `/tasks/${taskId}/accept`,
      { offerId: offer.mine.id },
      `e2e-accept-${suffix}`,
    );

    // S32: the Customer opens a dispute through the UI
    await c.goto(`/tasks/${taskId}`);
    await c.getByRole('button', { name: 'Report a problem' }).click();
    await c.getByLabel('The work has started').check();
    await c.getByLabel('We tried to sort it out for about 48 hours').check();
    await c.getByRole('button', { name: 'Continue to the dispute form' }).click();
    await c
      .getByLabel('What was agreed?')
      .fill('Install the fan and connect it to the existing switch.');
    await c
      .getByLabel('What went wrong?')
      .fill('The fan was hung but it wobbles and was never wired up.');
    await c.getByLabel('Fair split: Rs to the Tasker').fill('2000');
    await c.getByRole('button', { name: 'Open dispute' }).click();
    await expect(c).toHaveURL(/\/disputes\//, { timeout: 30_000 });

    // Admin
    const admin = await loginAs(browser, '03001110000', { first: 'Dastras', last: 'Admin' });
    const a = admin.page;
    a.on('dialog', (d) => void d.accept('Checked in the admin console'));

    await a.goto('/admin/verifications');
    const card = a.getByRole('article').filter({ hasText: masked });
    await expect(card).toBeVisible({ timeout: 20_000 });
    await card.getByRole('button', { name: 'Approve badge' }).click();
    await expect(a.getByText('Done').first()).toBeVisible({ timeout: 20_000 });

    await a.goto('/admin/disputes');
    await a.getByText('Install a ceiling fan in the lounge').first().click();
    await a.getByLabel('Rs to Tasker').fill('2000');
    await expect(a.getByLabel('Rs refunded to Customer (as credit)')).toHaveValue('1000');
    await a
      .getByLabel('Reasons (shown to both sides)')
      .fill('The fan was installed but not wired: two thirds of the work.');
    await a.getByRole('button', { name: 'Decide split' }).click();
    await expect(a.getByText(/Decided: Rs 2,000 to the Tasker, Rs 1,000 refunded/)).toBeVisible({
      timeout: 30_000,
    });

    await a.goto('/admin/payments');
    await expect(a.getByText('Balanced: Rs 0.00')).toBeVisible({ timeout: 20_000 });

    // The Customer sees the decision on the case page
    await c.reload();
    await expect(c.getByText(/Rs 1,000 refunded to the Customer as credit/)).toBeVisible({
      timeout: 20_000,
    });

    await tasker.ctx.close();
    await customer.ctx.close();
    await admin.ctx.close();
  });
});
