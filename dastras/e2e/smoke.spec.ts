import { expect, test } from '@playwright/test';

test('S01 home page loads with the hero and post-a-task entry', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Get local jobs done, within your reach.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get offers' })).toBeVisible();
  // CLAUDE.md rule 6: the banned word for the payment hold must never appear.
  const body = (await page.locator('body').innerText()).toLowerCase();
  expect(body).not.toContain(['es', 'crow'].join(''));
});

test('hero search opens the post wizard with the title pre-filled', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('e.g. Fix leaking kitchen tap').fill('Fix leaking kitchen tap');
  await page.getByRole('button', { name: 'Get offers' }).click();
  await expect(page).toHaveURL(/\/post\?title=Fix\+leaking\+kitchen\+tap/);
});
