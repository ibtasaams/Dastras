import { expect, type Browser, type Page } from '@playwright/test';

export const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Log in with the test OTP; new users go through onboarding (intent Both). */
export async function loginAs(
  browser: Browser,
  phone: string,
  name: { first: string; last: string },
) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/login?next=/');
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByText('Enter your code').waitFor();
  const terms = page.getByRole('checkbox');
  if (await terms.count()) await terms.check();
  await page.getByLabel('Digit 1').fill('123456');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
  if (page.url().includes('/onboarding')) {
    await page.getByRole('radio', { name: /Both/ }).click();
    await page.getByLabel('First name').fill(name.first);
    await page.getByLabel('Last name').fill(name.last);
    await page.getByLabel('Area / sector').selectOption('G-10');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.waitForURL(/tasker\/setup/, { timeout: 30_000 });
  }
  return { ctx, page };
}

export async function finishTaskerSetup(page: Page) {
  await page.goto('/tasker/setup');
  await page.getByLabel('Profile photo').setInputFiles({
    name: 'face.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(page.getByRole('button', { name: 'Change photo' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Plumbing' }).click();
  await page.getByRole('button', { name: 'Save and find tasks' }).click();
  await page.waitForURL(/\/browse/, { timeout: 30_000 });
}

/** Create + post an online task through the API from a logged-in page (fast path). */
export async function postTaskViaApi(page: Page, title: string, budget: number): Promise<string> {
  return page.evaluate(
    async ({ api, title, budget }) => {
      const r = await fetch(`${api}/api/v1/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      const { accessToken } = await r.json();
      const h = { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` };
      const d = await fetch(`${api}/api/v1/tasks`, {
        method: 'POST',
        headers: h,
        credentials: 'include',
        body: JSON.stringify({
          title,
          details: 'Kitchen tap drips constantly and needs a new washer or cartridge.',
          dateType: 'flexible',
          isOnline: true,
          budget,
        }),
      }).then((x) => x.json());
      await fetch(`${api}/api/v1/tasks/${d.id}/post`, {
        method: 'POST',
        headers: h,
        credentials: 'include',
      });
      return d.id as string;
    },
    { api: API, title, budget },
  );
}
