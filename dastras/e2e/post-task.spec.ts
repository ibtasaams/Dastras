import { expect, test } from '@playwright/test';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Phase 3 · S10 end to end, including the "log in at the end" path (§9.1 step 2). */
test.describe('S10 post a task', () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${API}/api/v1/health`).catch(() => null);
    test.skip(!health || !health.ok(), 'API is not running with a database');
  });

  test('logged-out visitor fills the wizard, logs in, and the task goes live', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const phone = `0346${String(Date.now() + (info.project.name === 'mobile' ? 777 : 0)).slice(-7)}`;

    await page.goto('/post?title=Fix%20leaking%20kitchen%20tap');
    await expect(page.getByLabel(/what do you need done/i)).toHaveValue('Fix leaking kitchen tap');
    await page.getByRole('button', { name: 'Before date' }).click();
    const due = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    await page.getByLabel('Date').fill(due);
    await page.getByRole('button', { name: 'Continue' }).click();

    // Step 2: in person, pick the area (drops the pin at the sector centre)
    await page.getByLabel('Area / sector').selectOption('G-11');
    await page.getByLabel('Exact address').fill('House 12, Street 4, G-11/3');
    await page.getByRole('button', { name: 'Continue' }).click();

    // Step 3: details with a phone number → live warning
    await page
      .getByLabel('What are the details?')
      .fill('The kitchen tap leaks all day. Call me on 0300 1234567 to discuss.');
    await expect(page.getByText(/will be hidden/i)).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();

    // Step 4: budget with the category suggestion
    await expect(page.getByText(/usually cost/i)).toBeVisible({ timeout: 15_000 });
    await page.getByLabel('What is your budget?').fill('2500');
    await page.getByRole('button', { name: 'Continue' }).click();

    // Review → login in the middle
    await expect(page.getByText('Budget Rs 2,500')).toBeVisible();
    await page.getByRole('button', { name: 'Log in and post' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel('Mobile number').fill(phone);
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByRole('checkbox').check();
    await page.getByLabel('Digit 1').fill('123456');

    await expect(page).toHaveURL(/\/onboarding/, { timeout: 30_000 });
    await page.getByLabel('First name').fill('Nadia');
    await page.getByLabel('Last name').fill('Shah');
    await page.getByLabel('Area / sector').selectOption('G-11');
    await page.getByRole('button', { name: 'Continue' }).click();

    // Back on the review step with the draft restored
    await expect(page).toHaveURL(/\/post\?resume=1/, { timeout: 30_000 });
    await expect(page.getByText('Budget Rs 2,500')).toBeVisible();
    await page.getByRole('button', { name: 'Post task' }).click();

    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'Fix leaking kitchen tap' })).toBeVisible();
    await expect(page.getByText('Waiting for offers')).toBeVisible();
    // The number was masked on the server; the owner sees the address
    await expect(page.getByText(/Call me on \[hidden\]/)).toBeVisible();
    await expect(page.getByText(/House 12, Street 4, G-11\/3/)).toBeVisible();
  });

  test('a logged-out visitor sees the area but not the address', async ({ page }) => {
    // Seeded demo task #1 (fixed id): in person, G-11. Other e2e runs add similarly named tasks.
    await page.goto('/tasks/00000000-0000-4000-8000-000000000001');
    await expect(page.getByText('G-11, Islamabad').first()).toBeVisible();
    await expect(page.getByText(/Exact address/)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Log in to ask a question' })).toBeVisible();
  });
});
