import { expect, test } from '@playwright/test';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Phase 2: login with the test OTP → onboarding → land on the post page (customer intent). */
test.describe('S07 → S08 sign-up', () => {
  test.beforeAll(async ({ request }) => {
    const health = await request.get(`${API}/api/v1/health`).catch(() => null);
    test.skip(
      !health || !health.ok(),
      'API is not running with a database (start it with pnpm dev)',
    );
  });

  test('new user signs up with 123456, onboards and lands on the post wizard', async ({
    page,
  }, info) => {
    // Unique per run and per browser project, so parallel projects never share a number.
    const suffix = String(
      Date.now() + info.parallelIndex * 1_000_003 + (info.project.name === 'mobile' ? 500_000 : 0),
    ).slice(-7);
    await page.goto('/login?next=/');
    await page.getByLabel('Mobile number').fill(`0345${suffix}`);
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByText('Enter your code')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('checkbox').check();
    await page.getByLabel('Digit 1').fill('123456');

    await expect(page).toHaveURL(/\/onboarding/, { timeout: 30_000 });
    await page.getByRole('radio', { name: /Get things done/ }).click();
    await page.getByLabel('First name').fill('Hina');
    await page.getByLabel('Last name').fill('Raza');
    await page.getByLabel('Area / sector').selectOption('F-7');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL(/\/post/, { timeout: 30_000 });
    await expect(page.getByRole('button', { name: /Hina/ })).toBeVisible();
  });
});
