import { expect, test } from '@playwright/test';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { fixtureSnapshotBlocks, fixtureSnapshotCells } from './support/block-fixtures';
import { clickContextMenuItem } from './support/context-menu';
import {
  downloadBuilderSnapshot,
  openBuilderPreview as openSharedBuilderPreview,
} from './support/builder';
import {
  openClientBackgroundWithVisibleTabs,
  openClientWindow,
  putOnScene,
  record,
  seedStorage,
  type ClientParams,
} from './support/room';
import { sheetTab } from './support/sheet-tabs';

const PRESET = {
  v: 4,
  templates: [
    {
      id: 'npc',
      title: 'NPC',
      players: 'edit',
      tabs: [
        {
          title: 'NPC',
          repeat: { id: 'npc', nameField: 'name' },
          sections: [
            {
              rows: [
                {
                  cells: [
                    { kind: 'field', type: 'text', id: 'name' },
                    { kind: 'field', type: 'number', id: 'hp' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
} as const;

const LONG_PRESET = {
  ...PRESET,
  templates: [
    {
      ...PRESET.templates[0],
      tabs: [
        {
          ...PRESET.templates[0].tabs[0],
          sections: [
            {
              rows: [
                {
                  cells: [
                    { kind: 'field' as const, type: 'text' as const, id: 'name' },
                    { kind: 'field' as const, type: 'number' as const, id: 'hp' },
                  ],
                },
                ...Array.from({ length: 18 }, (_, index) => ({
                  cells: [{ kind: 'field' as const, type: 'text' as const, id: `line${index}` }],
                })),
                { cells: [{ kind: 'token' as const, id: 'portrait' }] },
              ],
            },
          ],
        },
      ],
    },
  ],
} as const;

const SNAPSHOT = {
  v: 4,
  type: 'muster-roll/snapshot',
  sheets: [
    {
      id: 'npc',
      cells: fixtureSnapshotCells({}),
      blocks: fixtureSnapshotBlocks({
        npc: [
          { instanceId: 'a', order: 0, cells: { name: 'Alpha', hp: 7 } },
          { instanceId: 'b', order: 1, cells: { name: 'Beta', hp: 9 } },
        ],
      }),
    },
  ],
  links: [],
};

const GM: ClientParams = { client: 'gm', device: 'repeat-tab-context', name: 'Мастер' };

test('Enter starts editing the field from the second selected repeat-tab block', async ({
  page,
}) => {
  // #given
  const frame = await openBuilderPreview(page);
  await sheetTab(frame, 'Beta').click();
  await frame.getByRole('group', { name: 'hp', exact: true }).click();

  // #when
  await page.keyboard.press('Enter');

  // #then
  const editor = frame.getByRole('textbox', { name: 'hp', exact: true });
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('9');
});

test('editing a selected repeat-tab block changes only that snapshot block', async ({ page }) => {
  // #given
  const frame = await openBuilderPreview(page);
  await sheetTab(frame, 'Beta').click();
  await frame.getByRole('group', { name: 'hp', exact: true }).click();
  await page.keyboard.press('Enter');

  // #when
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('42');
  await page.keyboard.press('Enter');
  const downloaded = await downloadBuilderSnapshot(page);

  // #then
  expect(downloaded.sheets[0]?.blocks).toEqual([
    { path: ['npc', 'a'], order: 0, cells: { name: 'Alpha', hp: 7 } },
    { path: ['npc', 'b'], order: 1, cells: { name: 'Beta', hp: 42 } },
  ]);
});

test('opening a linked repeat-tab token below the fold reveals and focuses its exact cell', async ({
  context,
}) => {
  // #given
  const { window, background } = await openLongTabClient(context);
  await sheetTab(window, 'Beta').click();
  const target = window.locator('[data-cell-id="portrait"][data-cell-scope="b"]');
  await expect(target).not.toBeInViewport();
  await window.getByRole('textbox', { name: 'line0', exact: true }).focus();
  await putOnScene(window, ['beta']);

  // #when
  await clickOpen(background, 'beta');

  // #then
  await expect(target).toBeInViewport();
  await expect(target).toBeFocused();
});

async function openBuilderPreview(page: Page): Promise<Locator> {
  return openSharedBuilderPreview(
    page,
    'repeat-tab-context.json',
    JSON.stringify(PRESET),
    'repeat-tab-context-snapshot.json',
    JSON.stringify(SNAPSHOT),
  );
}

async function openLongTabClient(
  context: BrowserContext,
): Promise<{ window: Page; background: Page }> {
  const window = await openClientWindow(context, GM);
  await window.setViewportSize({ width: 600, height: 300 });
  await seedStorage(
    window,
    [
      record('blk:npc:npc:a', {
        order: 0,
        cells: {
          name: 'Alpha',
          hp: 7,
          ...Object.fromEntries(
            Array.from({ length: 18 }, (_, index) => [`line${index}`, `Alpha ${index}`]),
          ),
        },
      }),
      record('blk:npc:npc:b', {
        order: 1,
        cells: {
          name: 'Beta',
          hp: 9,
          ...Object.fromEntries(
            Array.from({ length: 18 }, (_, index) => [`line${index}`, `Beta ${index}`]),
          ),
        },
      }),
      record('link:beta', { s: 'npc', path: ['npc', 'b'], c: 'portrait' }),
    ],
    JSON.stringify(LONG_PRESET),
    GM.device,
  );

  return openClientBackgroundWithVisibleTabs(context, GM, window);
}

async function clickOpen(background: Page, tokenId: string): Promise<void> {
  await clickContextMenuItem(background, 'app.muster-roll/open-sheet', tokenId);
}
