import type { Locator, Page } from '@playwright/test';

export function blocks(page: Page): Locator {
  return page.getByRole('tabpanel').locator('[data-repeat-block]');
}

// A repeat block is a group named by its first field.
export function block(page: Page, name: string): Locator {
  return page.getByRole('tabpanel').getByRole('group', { name, exact: true });
}

export function region(page: Page, name: string): Locator {
  return page.getByRole('tabpanel').getByRole('region', { name });
}

export function gold(page: Page): Locator {
  return page.getByRole('tabpanel').getByRole('textbox', { name: 'Золото', exact: true });
}

export async function isFocused(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => element === document.activeElement);
}

export async function blockNames(page: Page): Promise<string[]> {
  return blocks(page).evaluateAll((shown) =>
    shown.map((one) => one.getAttribute('aria-label') ?? ''),
  );
}

export function valuesOf(fields: Locator): Promise<string[]> {
  return fields.evaluateAll((elements) =>
    elements.map((element) =>
      element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? element.value
        : '',
    ),
  );
}
