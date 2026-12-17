import { readFileSync } from 'node:fs';
import { type Locator, type Page } from '@playwright/test';
import { snapshotFileSchema, type SnapshotFile } from '@/core/snapshot-file';
import { installBrowserFileAccessFake, queueBrowserFile } from './file-access';

export async function openBuilderPreview(
  page: Page,
  presetName: string,
  presetText: string,
  snapshotName: string,
  snapshotText: string,
): Promise<Locator> {
  await installBrowserFileAccessFake(page);
  await page.goto('/builder.html');
  await queueBrowserFile(page, presetName, presetText);
  await page.getByRole('button', { name: /^Пресет/ }).click();
  await page.getByRole('menuitem', { name: /Открыть/ }).click();
  await queueBrowserFile(page, snapshotName, snapshotText);
  await page.getByRole('button', { name: /^Снимок/ }).click();
  await page.getByRole('menuitem', { name: /Открыть/ }).click();

  return page.locator('[data-preview-frame]');
}

export async function downloadBuilderSnapshot(page: Page): Promise<SnapshotFile> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Снимок/ }).click();
  await page.getByRole('menuitem', { name: 'Скачать копию' }).click();
  const download = await downloading;

  return snapshotFileSchema.parse(JSON.parse(readFileSync(await download.path(), 'utf8')));
}

export async function chooseOpenBuilderFile(menu: Locator): Promise<void> {
  const openAnother = menu.getByRole('menuitem', { name: 'Открыть другой файл…' });
  await (
    (await openAnother.count()) === 1
      ? openAnother
      : menu.getByRole('menuitem', { name: 'Открыть файл…' })
  ).click();
}
