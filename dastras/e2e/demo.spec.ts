import { expect, test } from '@playwright/test';
import { API, apiAs, finishTaskerSetup, loginAs, postTaskViaApi } from './helpers';

/**
 * Phase 10 · the §25 90-second demo, end to end with four browser contexts, every number
 * asserted. (The S10 wizard itself, incl. the "contact details will be hidden" warning, is
 * covered by post-task.spec.ts; here the task is posted through the API to keep the run short.)
 *
 *  Customer posts "Fix leaking kitchen tap", Rs 2,500 → Tasker A offers Rs 2,500 → Tasker B
 *  offers with "call me 0300 1234567" and sees [hidden] → Customer sees Top Offer on A and pays
 *  Rs 2,649 → Assigned + Protected Payment → chat both ways → A requests payment → Customer
 *  releases → both review → Admin ledger: Rs 2,250 to the Tasker, Rs 250 + Rs 149 = Rs 399 to
 *  Dastras, Balanced: Rs 0.00.
 */
test.describe('§25 demo script', () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${API}/api/v1/health`).catch(() => null);
    test.skip(!health || !health.ok(), 'API is not running with a database');
  });

  test('post → offers (masked) → Top Offer → pay Rs 2,649 → chat → release → reviews → ledger', async ({
    browser,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'multi-user flow runs once (desktop)');
    test.setTimeout(420_000);
    const suffix = String(Date.now()).slice(-6);

    // 1. Customer posts the task
    const customer = await loginAs(browser, `0342${suffix}1`, { first: 'Ayesha', last: 'Raza' });
    const c = customer.page;
    const taskId = await postTaskViaApi(c, 'Fix leaking kitchen tap', 2500);

    // 2. Tasker A offers Rs 2,500 and sees "You'll receive Rs 2,250"
    const taskerA = await loginAs(browser, `0342${suffix}2`, { first: 'Bilal', last: 'Shah' });
    await finishTaskerSetup(taskerA.page);
    const a = taskerA.page;
    await a.goto(`/tasks/${taskId}`);
    await a.getByRole('button', { name: 'Make an offer' }).click();
    await a.getByLabel('Your total price for the job').fill('2500');
    await expect(a.getByText(/You’ll receive Rs 2,250/)).toBeVisible({ timeout: 20_000 });
    await a.getByLabel('Message to the Customer').fill('Experienced plumber, can come at 11.');
    await a.getByRole('button', { name: 'Submit offer' }).click();
    await expect(a.getByText('Your offer')).toBeVisible({ timeout: 20_000 });

    // 3. Tasker B puts a phone number in the message: it is stored but shown as [hidden]
    const taskerB = await loginAs(browser, `0342${suffix}3`, { first: 'Usman', last: 'Ali' });
    await finishTaskerSetup(taskerB.page);
    const b = taskerB.page;
    await b.goto(`/tasks/${taskId}`);
    await b.getByRole('button', { name: 'Make an offer' }).click();
    await b.getByLabel('Your total price for the job').fill('2700');
    await b.getByLabel('Message to the Customer').fill('Can do today, call me 0300 1234567');
    await b.getByRole('button', { name: 'Submit offer' }).click();
    await expect(b.getByText('Can do today, call me [hidden]')).toBeVisible({ timeout: 20_000 });

    // 4. Customer: both offers live, Top Offer on A (fair price), contact hidden on B
    await c.goto(`/tasks/${taskId}`);
    await expect(c.getByRole('heading', { name: 'Offers (2)' })).toBeVisible({ timeout: 30_000 });
    await expect(c.getByText('Can do today, call me [hidden]')).toBeVisible();
    await expect(c.getByText('0300 1234567')).toHaveCount(0);
    const offerA = c.getByRole('article').filter({ hasText: 'Experienced plumber' });
    await expect(offerA.getByText('Top Offer')).toBeVisible();
    await offerA.getByRole('link', { name: 'Accept' }).click();
    await expect(c.getByText('Connection fee')).toBeVisible({ timeout: 20_000 });
    await expect(c.getByText('Rs 149')).toBeVisible();
    await c.getByRole('button', { name: 'Confirm & pay Rs 2,649' }).click();
    await expect(c).toHaveURL(new RegExp(`/tasks/${taskId}$`), { timeout: 60_000 });
    await expect(c.getByText(/Protected Payment/).first()).toBeVisible();
    await expect(c.getByText(/You paid Rs 2,649/)).toBeVisible({ timeout: 20_000 });

    // 5. Chat both ways in real time (contact details are allowed after assignment)
    await c.getByRole('link', { name: 'Message', exact: true }).click();
    await expect(c).toHaveURL(/\/messages\?c=/, { timeout: 20_000 });
    await a.goto(`/tasks/${taskId}`);
    await a.getByRole('link', { name: 'Message', exact: true }).click();
    await expect(a).toHaveURL(/\/messages\?c=/, { timeout: 20_000 });
    await c
      .getByLabel('Message', { exact: true })
      .fill('Assalam o alaikum, kitne baje aa sakte hain?');
    await c.getByRole('button', { name: 'Send' }).click();
    await expect(a.getByText('Assalam o alaikum, kitne baje aa sakte hain?').last()).toBeVisible({
      timeout: 20_000,
    });
    await a
      .getByLabel('Message', { exact: true })
      .fill('Kal subah 11 baje. My number is 0300 7654321.');
    await a.getByRole('button', { name: 'Send' }).click();
    await expect(c.getByText('Kal subah 11 baje. My number is 0300 7654321.').last()).toBeVisible({
      timeout: 20_000,
    });

    // 6. Tasker A requests payment; the Customer releases; both review
    await a.goto(`/tasks/${taskId}`);
    await expect(a.getByText(/You’ll receive Rs 2,250/)).toBeVisible({ timeout: 20_000 });
    await a.getByRole('button', { name: 'Request payment' }).click();
    await a.getByRole('button', { name: 'Yes, the job is done' }).click();
    await expect(a.getByText('Waiting for the Customer to release payment.')).toBeVisible({
      timeout: 20_000,
    });
    await c.goto(`/tasks/${taskId}`);
    await c.getByRole('button', { name: 'Release payment' }).click();
    await c.getByLabel('The work is done as described').check();
    await c.getByLabel('I have inspected the work').check();
    await c.getByRole('button', { name: 'Release Rs 2,500' }).click();
    await c.getByRole('button', { name: 'Yes, release' }).click();
    await expect(c.getByText('Payment released')).toBeVisible({ timeout: 30_000 });
    await c.getByRole('radio', { name: '5 stars' }).click();
    await c.getByLabel('Review text').fill('Fixed on time, very clean work.');
    await c.getByRole('button', { name: 'Submit review' }).click();
    await expect(c.getByText(/Hidden until your Tasker reviews you/)).toBeVisible({
      timeout: 20_000,
    });
    await a.reload();
    await a.getByRole('radio', { name: '5 stars' }).click();
    await a.getByRole('button', { name: 'Submit review' }).click();
    await expect(
      a.getByText('They gave you 5 stars: “Fixed on time, very clean work.”'),
    ).toBeVisible({ timeout: 20_000 });

    // 7. Admin ledger for this task: Rs 2,250 to the Tasker, Rs 250 + Rs 149 to Dastras, balanced
    const admin = await loginAs(browser, '03001110000', { first: 'Dastras', last: 'Admin' });
    const ad = admin.page;
    const entries = await apiAs<{ kind: string; lines: { account: string; amount: number }[] }[]>(
      ad,
      'GET',
      `/admin/ledger?taskId=${taskId}`,
    );
    const release = entries.find((e) => e.kind === 'release');
    expect(release).toBeTruthy();
    const line = (prefix: string) =>
      release!.lines.find((l) => l.account.startsWith(prefix))?.amount ?? 0;
    expect(line('tasker:')).toBe(-225_000);
    expect(line('revenue:service')).toBe(-25_000);
    expect(line('revenue:connection')).toBe(-14_900);
    expect(line('revenue:service') + line('revenue:connection')).toBe(-39_900);
    await ad.goto('/admin/payments');
    await expect(ad.getByText('Balanced: Rs 0.00')).toBeVisible({ timeout: 30_000 });

    for (const s of [customer, taskerA, taskerB, admin]) await s.ctx.close();
  });
});
