import { expect } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { clientQuery, type ClientParams } from './room';

export async function waitForMenu(background: Page, ids: readonly string[]): Promise<void> {
  await expect
    .poll(() =>
      background.evaluate(() => window.mockPlatform.contextMenuItems().map((item) => item.id)),
    )
    .toEqual(ids);
}

export async function clickContextMenuItem(
  background: Page,
  itemId: string,
  tokenId: string,
): Promise<void> {
  const clicked = await background.evaluate(
    ([item, token]) => window.mockPlatform.clickContextMenuItem(item, [token]),
    [itemId, tokenId] as const,
  );

  expect(clicked).toBe(true);
}

export async function loadPicker(
  picker: Page,
  tokenId: string,
  client: ClientParams,
): Promise<Page> {
  const query = new URLSearchParams(clientQuery(client));
  query.set('token', tokenId);
  await picker.goto(`/picker.html?${query.toString()}`);
  await expect(picker.locator('main')).toBeVisible();
  await expect(picker.getByText('Загрузка…')).toHaveCount(0);

  return picker;
}

export async function openPicker(
  context: BrowserContext,
  tokenId: string,
  client: ClientParams,
): Promise<Page> {
  return loadPicker(await context.newPage(), tokenId, client);
}
