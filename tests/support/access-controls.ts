import type { Locator, Page } from '@playwright/test';
import { copy } from '@/copy';

export function accessPanel(page: Page): Locator {
  return page.getByRole('region', { name: copy.place.access, exact: true });
}

export function playerHeader(page: Page): Locator {
  return page.getByRole('tabpanel').locator('header');
}

export function playerEditCheckbox(page: Page, player: string): Locator {
  return accessPanel(page)
    .getByRole('group', { name: player, exact: true })
    .getByRole('checkbox', { name: `${player}: может править`, exact: true });
}
