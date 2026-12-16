import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { blockDataSchema } from '@/core/records';
import {
  openBackground,
  openRoom,
  record as makeRecord,
  sheetRecord,
  sheetRecords,
  storedCell,
  storedRecords,
  type StoredRecord,
} from './support/room';

const UPLOAD = 'Загрузить пресет';
const NAME_FIELD = 'Имя листа';
const UNNAMED = 'Без имени';
const SETTINGS = 'Настройки';
const ADD_CREW = 'Добавить: Экипаж';
const ADD_CHARACTER = 'Добавить: Персонажи';
const ADD_SHIP = 'Добавить: Корабли';
const D6_POOL = readFileSync(new URL('fixtures/presets/d6-pool.json', import.meta.url), 'utf8');

// Two sheet sets between two single sheets, so each "+" has a neighbour on both sides.
const TWO_SETS = JSON.stringify({
  v: 4,
  templates: [
    {
      id: 'pc',
      title: 'Персонажи',
      repeat: { nameField: 'name' },
      tabs: [{ sections: [{ rows: [{ cells: [{ kind: 'field', type: 'text', id: 'name' }] }] }] }],
    },
    {
      id: 'inv',
      title: 'Инвентарь',
      tabs: [
        { sections: [{ rows: [{ cells: [{ kind: 'field', type: 'number', id: 'gold' }] }] }] },
      ],
    },
    {
      id: 'ship',
      title: 'Корабли',
      repeat: { nameField: 'ship_name' },
      tabs: [
        { sections: [{ rows: [{ cells: [{ kind: 'field', type: 'text', id: 'ship_name' }] }] }] },
      ],
    },
    {
      id: 'log',
      title: 'Журнал',
      tabs: [{ sections: [{ rows: [{ cells: [{ kind: 'field', type: 'text', id: 'entry' }] }] }] }],
    },
  ],
});

const PARTY = [
  ...sheetRecords({ id: 'anya', name: 'Аня', order: 0 }),
  ...sheetRecords({ id: 'brok', name: 'Брок', order: 1 }),
];

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 });
});

test.describe('a second system with no code change (CAP-4)', () => {
  test('an uploaded d6 pool preset gives one sidebar entry per single sheet and an add control for its sheet set', async ({
    page,
    context,
  }) => {
    // #given
    await openEmptyRoom(page, context);
    // #when
    await uploadPreset(page, D6_POOL);
    // #then
    await expect(page.getByRole('button', { name: ADD_CREW })).toHaveText('+ Добавить');
    await expect(page.getByRole('tab')).toHaveText([
      'NPC',
      'Инвентарь',
      'Список заклинаний',
      SETTINGS,
    ]);
    expect(await sidebarOrder(page)).toEqual([
      'Экипаж',
      ADD_CREW,
      'NPC',
      'Инвентарь',
      'Список заклинаний',
      SETTINGS,
    ]);
  });
  test('a sheet of the crew and the spell list both take values and keep them after a reload', async ({
    page,
    context,
  }) => {
    // #given
    const background = await openEmptyRoom(page, context);
    await uploadPreset(page, D6_POOL);
    await expect(page.getByRole('button', { name: ADD_CREW })).toBeVisible();
    // #when: a crew sheet, named and with one value.
    await page.getByRole('button', { name: ADD_CREW }).click();
    await expect(page.getByRole('textbox', { name: NAME_FIELD })).toBeFocused();
    await page.getByRole('textbox', { name: NAME_FIELD }).fill('Лиза');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('tab', { name: 'Лиза' })).toBeVisible();
    await panelField(page, 'СИЛ').fill('7');
    await page.keyboard.press('Tab');
    // A spell: one repeat block of two rows.
    await page.getByRole('tab', { name: 'Список заклинаний' }).click();
    await page.getByRole('button', { name: 'Добавить в «Заклинания»' }).click();
    await panelField(page, 'spell').fill('Огонь');
    await panelField(page, 'Сложность').fill('8');
    await panelField(page, 'effect').fill('Жжёт');
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await storedRecords(page, 'blk:spells:')).length).toBe(1);
    await expect
      .poll(async () => (await storedRecords(page, 'blk:spells:'))[0]?.d)
      .toEqual({
        order: 0,
        cells: {
          spell: ['Огонь', 2, 'mock-connection'],
          difficulty: [8, 3, 'mock-connection'],
          effect: ['Жжёт', 4, 'mock-connection'],
        },
      });
    await background.close();
    await page.reload();
    await openBackground(context);
    await expect(page.getByRole('button', { name: ADD_CREW })).toBeVisible();

    // #then
    const crew = (await storedRecords(page, 'blk:')).find(
      (record) => blockDataSchema.safeParse(record.d).data?.set === 'pc',
    );

    const crewId = crew?.k.slice('blk:'.length) ?? '';
    await expect(panelField(page, 'СИЛ')).toHaveValue('7');
    await page.getByRole('tab', { name: 'Список заклинаний' }).click();
    expect({
      tabs: await page.getByRole('tab').allTextContents(),
      sheet: crew?.d,
      name: await storedCell(page, `blk:${crewId}`, 'name'),
      spell: [
        await panelField(page, 'spell').inputValue(),
        await panelField(page, 'Сложность').inputValue(),
        await panelField(page, 'effect').inputValue(),
      ],
    }).toEqual({
      tabs: ['Лиза', 'NPC', 'Инвентарь', 'Список заклинаний', SETTINGS],
      sheet: {
        set: 'pc',
        order: 0,
        cells: {
          name: ['Лиза', 2, 'mock-connection'],
          str: [7, 3, 'mock-connection'],
        },
      },
      name: ['Лиза', 2, 'mock-connection'],
      spell: ['Огонь', '8', 'Жжёт'],
    });
  });
});

test('the sidebar lists templates in preset order, each sheet set add control after its last sheet, Settings last', async ({
  page,
  context,
}) => {
  // #when
  await openRoom(page, context, [...PARTY, ...ship(0)], TWO_SETS);
  // #then
  await expect(page.getByRole('button', { name: ADD_SHIP })).toBeVisible();
  expect(await sidebarOrder(page)).toEqual([
    'Персонажи',
    'Аня',
    'Брок',
    ADD_CHARACTER,
    'Инвентарь',
    'Корабли',
    'Ладья',
    ADD_SHIP,
    'Журнал',
    SETTINGS,
  ]);
});

test('a sheet set with no sheets keeps its heading and add control in place', async ({
  page,
  context,
}) => {
  // #when
  await openRoom(page, context, PARTY, TWO_SETS);
  // #then
  await expect(page.getByRole('button', { name: ADD_SHIP })).toBeVisible();
  expect(await sidebarOrder(page)).toEqual([
    'Персонажи',
    'Аня',
    'Брок',
    ADD_CHARACTER,
    'Инвентарь',
    'Корабли',
    ADD_SHIP,
    'Журнал',
    SETTINGS,
  ]);
});

test('the add control of a second sheet set adds a sheet of that set at its end, named "Без имени"', async ({
  page,
  context,
}) => {
  // #given
  await openRoom(page, context, [...PARTY, ...ship(2)], TWO_SETS);
  // #when
  await page.getByRole('button', { name: ADD_SHIP }).click();
  // #then
  await expect(page.getByRole('tab', { name: UNNAMED })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: NAME_FIELD })).toBeFocused();

  const created = (await storedRecords(page, 'blk:')).find(
    (one) =>
      !['blk:anya', 'blk:brok', 'blk:ladya'].includes(one.k) &&
      blockDataSchema.safeParse(one.d).data?.set === 'ship',
  );

  expect({ sidebar: await sidebarOrder(page), created: created?.d }).toEqual({
    sidebar: [
      'Персонажи',
      'Аня',
      'Брок',
      ADD_CHARACTER,
      'Инвентарь',
      'Корабли',
      'Ладья',
      UNNAMED,
      ADD_SHIP,
      'Журнал',
      SETTINGS,
    ],
    created: { set: 'ship', order: 3, cells: {} },
  });
});

test('a single sheet sidebar entry shows its title, read-only, with no delete', async ({
  page,
  context,
}) => {
  // #given
  await openRoom(page, context, [...PARTY, makeRecord('blk:inv', { gold: 12 })], TWO_SETS);
  // #when
  await page.getByRole('tab', { name: 'Инвентарь' }).click();
  // #then
  const panel = page.getByRole('tabpanel');
  expect({
    title: await panel.getByRole('heading', { level: 1 }).textContent(),
    nameFields: await panel.getByRole('textbox', { name: NAME_FIELD }).count(),
    actions: await panel.getByRole('button', { name: 'Удалить лист' }).count(),
    gold: await panel.getByRole('textbox', { name: 'gold' }).inputValue(),
  }).toEqual({ title: 'Инвентарь', nameFields: 0, actions: 0, gold: '12' });
});

// The ship "Ладья", named by its sheet set's name field `ship_name`.
function ship(order: number): StoredRecord[] {
  return [
    sheetRecord({ id: 'ladya', name: 'Ладья', order, set: 'ship' }),
    makeRecord('blk:ladya', { ship_name: 'Ладья' }),
  ];
}

// A window and its background with no preset and no data, as a room the GM opens first.
async function openEmptyRoom(page: Page, context: BrowserContext): Promise<Page> {
  await page.goto('/index.html');
  const background = await openBackground(context);
  await expect(page.getByRole('button', { name: UPLOAD })).toBeVisible();

  return background;
}

async function uploadPreset(page: Page, text: string): Promise<void> {
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: UPLOAD }).click();
  const chooser = await choosing;
  await chooser.setFiles({
    name: 'preset.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  });
}

function panelField(page: Page, name: string): ReturnType<Page['getByRole']> {
  return page.getByRole('tabpanel').getByRole('textbox', { name, exact: true });
}

// Headings and add controls sit outside the tab list, so their CSS order gives the one visual list.
async function sidebarOrder(page: Page): Promise<string[]> {
  return page.locator('[data-sidebar-root]').evaluate((sidebar) =>
    [
      ...sidebar.querySelectorAll<HTMLElement>(
        '[data-sidebar-heading], [data-sidebar-entry], button[aria-label^="Добавить:"]',
      ),
    ]
      .map((element) => ({
        order:
          element.getAttribute('aria-label') === 'Настройки'
            ? Number.MAX_SAFE_INTEGER
            : Number(element.style.order),
        name: element.getAttribute('aria-label') ?? element.textContent ?? '',
      }))
      // oxlint-disable-next-line no-array-sort
      .sort((first, second) => first.order - second.order)
      .map((element) => element.name),
  );
}
