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
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60_000 });
  if (page.url().includes('/onboarding')) {
    await completeOnboarding(page, { ...name, area: 'G-10', finish: false });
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

/** Call the API as the user logged into `page` (uses their refresh cookie for a fresh token). */
export async function apiAs<T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<T> {
  return page.evaluate(
    async ({ api, method, path, body, idempotencyKey }) => {
      const r = await fetch(`${api}/api/v1/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      const { accessToken } = await r.json();
      const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
      const res = await fetch(`${api}/api/v1${path}`, {
        method,
        headers,
        credentials: 'include',
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
      return (text ? JSON.parse(text) : undefined) as T;
    },
    { api: API, method, path, body, idempotencyKey },
  );
}

export const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** Smart onboarding (S08): about you → where → what brings you here → Trust Score. */
export async function completeOnboarding(
  page: Page,
  o: { first: string; last: string; area: string; finish?: boolean },
) {
  await page.getByLabel('First name').fill(o.first);
  await page.getByLabel('Last name').fill(o.last);
  await page.getByLabel('Date of birth').fill('1996-05-14');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByLabel('Area / sector').selectOption(o.area);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('radio', { name: /Get things done/ }).click();
  await page.getByRole('button', { name: 'Create my profile' }).click();
  await page.getByText('Your Dastras Trust Score').waitFor({ timeout: 30_000 });
  if (o.finish !== false) await page.getByRole('button', { name: 'Post my first task' }).click();
}
