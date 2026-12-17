import type { Locator, Page } from '@playwright/test';
import { copy } from '@/copy';

export function sheetTabs(root: Page | Locator): Locator {
  return root.getByRole('tablist', { name: copy.label.sheetTabs });
}

export function sheetTab(root: Page | Locator, name: string): Locator {
  return sheetTabs(root).getByRole('tab', { name, exact: true });
}
