import { fixtureSnapshotCells, fixtureSnapshotBlocks } from './support/block-fixtures';
import { readFileSync } from 'node:fs';
import { Result } from 'better-result';
import { expect, test } from '@playwright/test';
import type { BrowserContext, Download, Locator, Page } from '@playwright/test';
import { parsePresetFile } from '@/core/preset';
import type { Template } from '@/core/preset';
import { copy } from '@/copy';
import {
  installBrowserFileAccessFake,
  queueBrowserFile,
  rewriteBrowserFile,
} from './support/file-access';
import { openBackground } from './support/room';

// TASK-38: the preset builder page (CAP-20 to CAP-28). It runs with no Owlbear and no background
// page; the window and its background take part only where a file goes into a room.
const PAGE = '/builder.html';
const D6_POOL_TEXT = readFileSync('tests/fixtures/presets/d6-pool.json', 'utf8');
const D20_TEXT = readFileSync('tests/fixtures/presets/d20.json', 'utf8');

const ROW_DRAG_TEXT = JSON.stringify({
  v: 4,
  templates: [
    {
      id: 'inventory',
      title: 'Инвентарь',
      tabs: [
        {
          sections: [
            {
              title: 'Вещи',
              repeat: { id: 'item', nameField: 'item' },
              rows: [
                {
                  cells: [
                    { kind: 'text', text: 'Вещь' },
                    { kind: 'field', type: 'text', id: 'item' },
                    { kind: 'text', text: 'Количество' },
                    { kind: 'field', type: 'number', id: 'qty' },
                  ],
                },
              ],
            },
            {
              title: 'Деньги',
              rows: [
                {
                  cells: [
                    { kind: 'text', text: 'Золото' },
                    { kind: 'field', type: 'number', id: 'gold' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

const TWO_ROWS_TEXT = JSON.stringify({
  v: 4,
  templates: [
    {
      id: 'inventory',
      title: 'Инвентарь',
      tabs: [
        {
          sections: [
            {
              title: 'Деньги',
              rows: [
                { cells: [{ kind: 'field', type: 'number', id: 'gold' }] },
                { cells: [{ kind: 'field', type: 'number', id: 'silver' }] },
              ],
            },
          ],
        },
      ],
    },
  ],
});

const DOWNLOAD_NAME = /^preset-\d{4}-\d{2}-\d{2}-\d{4}\.json$/;
const builder = copy.builder;

const PLAYER_PREVIEW_SNAPSHOT = JSON.stringify({
  v: 4,
  type: 'muster-roll/snapshot',
  sheets: [
    {
      id: 'aria',
      set: 'pc',
      order: 0,
      cells: fixtureSnapshotCells({ name: { name: 'Ария' }, str: { str: 12 } }),
      blocks: fixtureSnapshotBlocks({}),
    },
    {
      id: 'npc',
      cells: fixtureSnapshotCells({ hp: { hp: 7 } }),
      blocks: fixtureSnapshotBlocks({}),
    },
    {
      id: 'inventory',
      cells: fixtureSnapshotCells({ gold: { gold: 10 } }),
      blocks: fixtureSnapshotBlocks({}),
    },
    { id: 'journal', cells: fixtureSnapshotCells({}), blocks: fixtureSnapshotBlocks({}) },
    {
      id: 'gm_notes',
      cells: fixtureSnapshotCells({ plot: { plot: 'Тайный мост' } }),
      blocks: fixtureSnapshotBlocks({}),
    },
    {
      id: 'lich',
      set: 'villains',
      order: 0,
      cells: fixtureSnapshotCells({ villain: { villain: 'Лич' } }),
      blocks: fixtureSnapshotBlocks({}),
    },
    {
      id: 'private_tab',
      cells: fixtureSnapshotCells({ secret: { secret: 'Скрытое значение' } }),
      blocks: fixtureSnapshotBlocks({}),
    },
  ],
  links: [],
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await installBrowserFileAccessFake(page);
});

function tree(page: Page): Locator {
  return page.getByRole('treegrid', { name: builder.structure });
}

function item(page: Page, name: string): Locator {
  return tree(page).getByRole('row', { name, exact: true });
}

function form(page: Page): Locator {
  return page.locator('[data-builder-form]');
}

function preview(page: Page): Locator {
  return page.locator('[data-preview-frame]');
}

function previewPane(page: Page): Locator {
  return page.locator('[data-builder-preview]');
}

async function box(locator: Locator) {
  const bounds = await locator.boundingBox();

  if (bounds === null) {
    throw new Error(`Expected a rendered box for ${locator.toString()}`);
  }

  return bounds;
}

async function columns(page: Page) {
  const [structure, canvas, properties] = await Promise.all([
    box(tree(page)),
    box(previewPane(page)),
    box(form(page)),
  ]);

  return { structure, canvas, properties };
}

async function openWorkspaceExample(page: Page): Promise<void> {
  await page.goto(PAGE);
  await openFromMenu(page, builder.openExample);
  await expect(preview(page)).toBeVisible();
}

async function scrollTreeToEnd(page: Page) {
  return tree(page).evaluate((element) => {
    for (let pane: Element | null = element; pane !== null; pane = pane.parentElement) {
      if (!['auto', 'scroll'].includes(getComputedStyle(pane).overflowY)) {
        continue;
      }

      if (pane.scrollHeight <= pane.clientHeight) {
        continue;
      }

      const start = pane.scrollTop;
      pane.scrollTop = pane.scrollHeight;

      return { moved: pane.scrollTop > start, bottom: pane.getBoundingClientRect().bottom };
    }

    return null;
  });
}

function problemCounter(page: Page, count: number): Locator {
  return page.getByRole('button', { name: builder.problemsName(count) });
}

function fileBlock(page: Page, kind: 'Пресет' | 'Снимок'): Locator {
  return page
    .locator('header')
    .getByRole('button')
    .filter({ hasText: new RegExp(`^${kind}`) });
}

async function openFileMenu(page: Page, kind: 'Пресет' | 'Снимок'): Promise<Locator> {
  const block = fileBlock(page, kind);
  await expect(block).toBeVisible();
  await block.click();

  return page.getByRole('menu');
}

function fileBlockWithStatus(block: Locator, status: RegExp): Locator {
  const page = block.page();

  return block.and(page.getByRole('button', { name: status }).or(page.getByTitle(status)));
}

async function presetDownloadButton(page: Page): Promise<Locator> {
  return (await openFileMenu(page, 'Пресет')).getByRole('menuitem', {
    name: 'Скачать копию',
  });
}

async function downloadPath(download: Download): Promise<string> {
  const path = await download.path();

  if (path === null) {
    throw new Error('The download has no local path');
  }

  return path;
}

// React Aria restores the tree's scroll on focus from its last scroll event, which comes a frame
// after Playwright scrolls an item into view. The item is clicked once that event has come.
async function pick(target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  await target.page().evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  await target.click();
}

// The tree rows by their accessible names, so the add items' "+" marks stay out.
async function rowNames(page: Page): Promise<(string | null)[]> {
  return tree(page)
    .getByRole('row')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('aria-label')));
}

// A drag by the mouse in small steps, so React Aria sees each row it passes.
async function dragOnto(page: Page, source: Locator, target: Locator): Promise<void> {
  await source.evaluate((element) => {
    for (let pane = element.parentElement; pane !== null; pane = pane.parentElement) {
      if (
        ['auto', 'scroll'].includes(getComputedStyle(pane).overflowY) &&
        pane.scrollHeight > pane.clientHeight
      ) {
        const row = element.getBoundingClientRect();
        pane.scrollTop += row.top - pane.getBoundingClientRect().top - row.height;

        return;
      }
    }
  });
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  const from = await source.boundingBox();
  const to = await target.boundingBox();

  if (from === null || to === null) {
    throw new Error('The drag needs both rows on the screen.');
  }

  await page.mouse.move(from.x + from.width / 3, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 3 + 10, from.y + from.height / 2, { steps: 5 });
  await page.mouse.move(to.x + to.width / 3, to.y + to.height / 2, { steps: 10 });
  await page.mouse.up();
}

async function openFromMenu(page: Page, label: string): Promise<void> {
  const menu = await openFileMenu(page, 'Пресет');
  await menu.getByRole('menuitem', { name: label }).click();
}

async function openFile(page: Page, name: string, text: string): Promise<void> {
  await queueBrowserFile(page, name, text);
  const menu = await openFileMenu(page, 'Пресет');
  const openAnother = menu.getByRole('menuitem', { name: 'Открыть другой файл…' });
  await (
    (await openAnother.count()) === 1
      ? openAnother
      : menu.getByRole('menuitem', { name: 'Открыть файл…' })
  ).click();
}

async function openSnapshotFile(page: Page, name: string, text: string): Promise<void> {
  await queueBrowserFile(page, name, text);
  const menu = await openFileMenu(page, 'Снимок');
  const openAnother = menu.getByRole('menuitem', { name: 'Открыть другой файл…' });
  await (
    (await openAnother.count()) === 1
      ? openAnother
      : menu.getByRole('menuitem', { name: 'Открыть файл…' })
  ).click();
}

function playerPreviewPreset(includePrivateTab = false): string {
  const parsed = parsePresetFile(D20_TEXT);

  if (!parsed.isOk()) {
    throw new Error('Expected the d20 fixture to be a valid preset');
  }

  const characters = parsed.value.templates[0];

  if (characters === undefined) {
    throw new Error('Expected the d20 fixture to include its character sheet set');
  }

  const hiddenTab = {
    title: 'Секреты мастера',
    visibility: 'gm' as const,
    sections: [{ rows: [{ cells: [{ kind: 'text' as const, text: 'Только мастер' }] }] }],
  };

  const hiddenSet: Template = {
    id: 'villains',

    title: 'Злодеи',
    repeat: { nameField: 'villain' },
    visibility: 'gm',
    tabs: [
      {
        sections: [
          {
            rows: [
              {
                cells: [
                  { kind: 'text', text: 'Имя' },
                  { kind: 'field', type: 'text', id: 'villain' },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  const privateTab: Template = {
    id: 'private_tab',

    title: 'Закрытый лист',
    tabs: [
      {
        title: 'Только мастеру',
        visibility: 'gm',
        sections: [
          {
            rows: [
              {
                cells: [
                  { kind: 'text', text: 'Секрет' },
                  { kind: 'field', type: 'text', id: 'secret' },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  return JSON.stringify({
    ...parsed.value,
    templates: [
      {
        ...characters,
        tabs: [
          ...characters.tabs.map((tab, index) =>
            index === 0 ? Object.assign(tab, { title: 'Основное' }) : tab,
          ),
          hiddenTab,
        ],
      },
      ...parsed.value.templates.slice(1),
      hiddenSet,
      ...(includePrivateTab ? [privateTab] : []),
    ],
  });
}

async function openPlayerPreview(
  page: Page,
  snapshotText = PLAYER_PREVIEW_SNAPSHOT,
  includePrivateTab = false,
): Promise<void> {
  await page.goto(PAGE);
  await openFile(page, 'player-preview.json', playerPreviewPreset(includePrivateTab));
  await openSnapshotFile(page, 'player-preview-snapshot.json', snapshotText);
}

function roleSwitch(page: Page): Locator {
  return page.getByRole('group', { name: 'Чьими глазами' });
}

// The builder's dev server serves the window too, so a test can load a file into a mock room.
async function openWindowAndBackground(page: Page, context: BrowserContext): Promise<void> {
  await page.goto('/index.html');
  await openBackground(context);
  await expect(page.getByRole('button', { name: copy.command.loadPreset })).toBeVisible();
}

test('opens on the empty preset: one problem, download off, and the empty preview', async ({
  page,
}) => {
  // #when
  await page.goto(PAGE);
  // #then
  expect(await rowNames(page)).toEqual([
    builder.windowItem(600, 600),
    builder.addSet,
    builder.addSingle,
  ]);
  await expect(problemCounter(page, 1)).toBeVisible();
  const presetDownload = await presetDownloadButton(page);
  await expect(presetDownload).toBeDisabled();
  await expect(presetDownload).toHaveAccessibleDescription(builder.downloadDisabled);
  await expect(
    presetDownload.locator('..').getByText(builder.downloadDisabled, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(builder.emptyPreset)).toBeVisible();
  await expect(page.getByRole('heading', { name: builder.preview(600, 600) })).toBeVisible();
  const size = form(page).getByRole('checkbox', { name: 'Свой размер окна' });
  await expect(size).toBeInViewport({ ratio: 1 });
  const [canvas, properties] = await Promise.all([box(previewPane(page)), box(form(page))]);
  expect(properties.x).toBeGreaterThanOrEqual(canvas.x + canvas.width);
  expect(properties.y).toBeGreaterThanOrEqual(0);
  expect(properties.x + properties.width).toBeLessThanOrEqual(1400);
  expect(properties.y + properties.height).toBeLessThanOrEqual(1000);
});

test('the empty preset problem counter moves focus to Добавить набор', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  // #when
  await problemCounter(page, 1).press('Enter');
  // #then
  await expect(item(page, 'Добавить набор')).toBeFocused();
});

test('the selected form fits beside the preview and stays put while the tree scrolls', async ({
  page,
}) => {
  // #given
  await openWorkspaceExample(page);
  // #when
  await pick(item(page, 'class · Текст'));
  // #then
  const id = form(page).getByRole('textbox', { name: builder.form.fieldId });
  await expect(id).toHaveValue('class');
  const { structure, canvas, properties } = await columns(page);
  expect(structure.x + structure.width).toBeLessThanOrEqual(canvas.x);
  expect(canvas.x + canvas.width).toBeLessThanOrEqual(properties.x);
  expect(properties.y).toBeGreaterThanOrEqual(0);
  expect(properties.x + properties.width).toBeLessThanOrEqual(1400);
  expect(properties.y + properties.height).toBeLessThanOrEqual(1000);
  await expect(id).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(1000);

  // #when
  const header = page.locator('main > header');
  const topBar = await box(header);
  const scrolled = await scrollTreeToEnd(page);

  // #then
  expect(scrolled).toMatchObject({ moved: true });
  expect(scrolled?.bottom).toBeCloseTo(1000, 0);
  expect(await Promise.all([box(header), box(previewPane(page)), box(form(page))])).toEqual([
    topBar,
    canvas,
    properties,
  ]);
});

test('three columns and a square preview fit a 1000 px viewport', async ({ page }) => {
  // #given
  await page.setViewportSize({ width: 1000, height: 800 });
  // #when
  await openWorkspaceExample(page);
  // #then
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1000);
  const { structure, canvas, properties } = await columns(page);
  expect(structure.x + structure.width).toBeLessThanOrEqual(canvas.x);
  expect(canvas.x + canvas.width).toBeLessThanOrEqual(properties.x);
  const frame = await box(preview(page));
  expect(frame.x).toBeGreaterThanOrEqual(canvas.x);
  expect(frame.x + frame.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  expect(frame.y).toBeGreaterThanOrEqual(canvas.y);
  expect(frame.y + frame.height).toBeLessThanOrEqual(canvas.y + canvas.height);
  expect(frame.width / frame.height).toBeCloseTo(1);
});

test('a 1440 by 1080 window scales to fit the centre pane', async ({ page }) => {
  // #given
  await openWorkspaceExample(page);
  await pick(item(page, builder.windowItem(600, 600)));
  // #when
  await form(page).getByRole('checkbox', { name: builder.form.ownWindowSize }).check();
  await form(page).getByRole('textbox', { name: builder.form.width }).fill('1440');
  await form(page).getByRole('textbox', { name: builder.form.height }).fill('1080');
  // #then
  await expect(page.getByRole('heading', { name: 'Превью · окно 1440 × 1080' })).toBeVisible();
  const { structure, canvas, properties } = await columns(page);
  expect(structure.x + structure.width).toBeLessThanOrEqual(canvas.x);
  expect(canvas.x + canvas.width).toBeLessThanOrEqual(properties.x);
  const frame = await box(preview(page));
  expect(frame.width).toBeLessThan(1440);
  expect(frame.x).toBeGreaterThanOrEqual(canvas.x);
  expect(frame.x + frame.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  expect(frame.width / frame.height).toBeCloseTo(4 / 3);
});

test('the replacement confirmation fits above the workspace without page scroll', async ({
  page,
}) => {
  // #given
  await openWorkspaceExample(page);
  // #when
  await openFromMenu(page, builder.openD20);
  // #then
  const group = page.getByRole('group', { name: 'Черновик будет заменён. Открыть «Пример: d20»?' });
  await expect(group).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(1000);

  const [header, confirmation, { structure, canvas, properties }] = await Promise.all([
    box(page.locator('main > header')),
    box(group),
    columns(page),
  ]);

  expect(header.y + header.height).toBeLessThanOrEqual(confirmation.y);
  expect(confirmation.y + confirmation.height).toBeLessThanOrEqual(
    Math.min(structure.y, canvas.y, properties.y),
  );
});

test('a field in row two reveals add items only in its own row', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  await openFile(page, 'two-rows.json', TWO_ROWS_TEXT);
  // #when
  await pick(item(page, 'silver · Число'));
  // #then
  expect(await rowNames(page)).toEqual([
    'Окно 600 × 600',
    'Инвентарь · Одиночный лист',
    'Вкладка',
    'Деньги',
    'Строка 1',
    'gold · Число',
    'Строка 2',
    'silver · Число',
    'Добавить подпись',
    'Добавить поле',
    'Добавить кубик',
    'Добавить токен',
    'Добавить набор',
    'Добавить одиночный лист',
  ]);
});

test('a fresh row is selected and immediately offers cell add items', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  await openFile(page, 'two-rows.json', TWO_ROWS_TEXT);
  await pick(item(page, 'Деньги'));
  // #when
  await pick(item(page, 'Добавить строку'));
  // #then
  await expect(item(page, 'Строка 3')).toHaveAttribute('aria-selected', 'true');
  expect(await rowNames(page)).toEqual([
    'Окно 600 × 600',
    'Инвентарь · Одиночный лист',
    'Вкладка',
    'Деньги',
    'Строка 1',
    'gold · Число',
    'Строка 2',
    'silver · Число',
    'Строка 3',
    'Добавить подпись',
    'Добавить поле',
    'Добавить кубик',
    'Добавить токен',
    'Добавить строку',
    'Добавить набор',
    'Добавить одиночный лист',
  ]);
});

test('shows the preset and snapshot as complete file blocks instead of legacy controls', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  // #when
  const preset = fileBlock(page, 'Пресет');
  const snapshot = fileBlock(page, 'Снимок');
  // #then
  await expect(preset).toContainText('Пресет');
  await expect(preset).toContainText('пусто');
  await expect(fileBlockWithStatus(preset, /без файла, черновик в браузере/)).toBeVisible();
  await expect(preset.locator('[data-file-status-dot]')).toBeVisible();
  await expect(snapshot).toContainText('Снимок');
  await expect(snapshot).toContainText('пусто');
  await expect(fileBlockWithStatus(snapshot, /без файла, черновик в браузере/)).toBeVisible();
  await expect(snapshot.locator('[data-file-status-dot]')).toBeVisible();
  await expect(page.locator('header').getByRole('button', { name: builder.open })).toHaveCount(0);
  await expect(
    page.locator('header').getByRole('button', { name: copy.command.downloadPreset }),
  ).toHaveCount(0);
  await expect(
    page.locator('header').getByRole('button', { name: copy.command.downloadSnapshot }),
  ).toHaveCount(0);
});

test('shows an attached preset warning next to its file name', async ({ page }) => {
  // #given
  const name = 'crew.json';
  const preset = fileBlock(page, 'Пресет');
  const fileName = preset.getByText(name, { exact: true });
  const check = expect.configure({ soft: true, timeout: 1000 });
  await page.goto(PAGE);
  await check(preset).toHaveAttribute('title', /без файла, черновик в браузере/);
  await openFile(page, name, D6_POOL_TEXT);
  await pick(item(page, '2D6'));
  await check(preset).toHaveAttribute('title', /синхронизирован в \d{2}:\d{2}/);

  // #when
  const formula = form(page).getByRole('combobox', { name: 'Формула', exact: true });
  await formula.fill('1d20 +');
  const blocked = 'не сохранено: исправьте проблемы';

  // #then
  await expect(fileBlockWithStatus(preset, /не сохранено: исправьте проблемы/)).toBeVisible();
  await check(preset.getByText(blocked, { exact: true })).toBeInViewport({ ratio: 1 });
  await check(fileName).toBeInViewport({ ratio: 1 });
  await check(preset).toHaveAttribute('title', blocked);

  // #when
  await rewriteBrowserFile(page, name, D20_TEXT);
  await expect(
    page.getByRole('group', { name: 'Файл и черновик изменились одновременно.' }),
  ).toBeVisible();
  await formula.fill('3d6');
  await rewriteBrowserFile(page, name, ROW_DRAG_TEXT);
  const changed = 'изменился на диске';

  // #then
  await expect(fileBlockWithStatus(preset, /изменился на диске/)).toBeVisible();
  await check(preset.getByText(changed, { exact: true })).toBeInViewport({ ratio: 1 });
  await check(fileName).toBeInViewport({ ratio: 1 });
  await check(preset).toHaveAttribute('title', changed);
});

test('file block menus show file metadata and all actions for their document', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  // #when
  const emptyPresetMenu = await openFileMenu(page, 'Пресет');
  // #then
  await expect(emptyPresetMenu.getByText('не подключён', { exact: true })).toBeVisible();
  await expect(emptyPresetMenu.getByRole('menuitem', { name: 'Открыть файл…' })).toBeVisible();
  await expect(emptyPresetMenu.getByRole('menuitem', { name: builder.openD20 })).toBeVisible();
  await expect(emptyPresetMenu.getByRole('menuitem', { name: 'Сохранить в файл…' })).toBeVisible();
  await expect(emptyPresetMenu.getByRole('menuitem', { name: 'Скачать копию' })).toBeVisible();
  await expect(emptyPresetMenu.getByRole('menuitem', { name: 'Очистить пресет…' })).toBeVisible();
  // #when
  await page.keyboard.press('Escape');
  await openFile(page, 'd6-pool-2026-11-01-1200.json', D6_POOL_TEXT);
  const linkedPresetMenu = await openFileMenu(page, 'Пресет');
  // #then
  await expect(linkedPresetMenu.getByText('Файл', { exact: true })).toBeVisible();
  await expect(linkedPresetMenu).toContainText('d6-pool-2026-11-01-1200.json');
  await expect(linkedPresetMenu.getByText('Синхронизирован', { exact: true })).toBeVisible();
  await expect(linkedPresetMenu).toContainText(/\d{1,2}:\d{2}/);
  await expect(
    linkedPresetMenu.getByRole('menuitem', { name: 'Открыть другой файл…' }),
  ).toBeVisible();
  await expect(linkedPresetMenu.getByRole('menuitem', { name: 'Сохранить как…' })).toBeVisible();
  await expect(
    linkedPresetMenu.getByRole('menuitem', { name: 'Отключить файл, оставить черновик' }),
  ).toBeVisible();
  // #when
  await page.keyboard.press('Escape');
  const snapshotMenu = await openFileMenu(page, 'Снимок');
  // #then
  await expect(snapshotMenu.getByText('не подключён', { exact: true })).toBeVisible();
  await expect(snapshotMenu.getByRole('menuitem', { name: 'Открыть файл…' })).toBeVisible();
  await expect(snapshotMenu.getByRole('menuitem', { name: 'Сохранить в файл…' })).toBeVisible();
  await expect(snapshotMenu.getByRole('menuitem', { name: 'Скачать копию' })).toBeVisible();
  await expect(snapshotMenu.getByRole('menuitem', { name: 'Очистить снимок…' })).toBeVisible();
  await expect(snapshotMenu.getByRole('menuitem', { name: builder.openD20 })).toHaveCount(0);
});

test('download copy downloads the linked preset document', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  await openFile(page, 'd6-pool.json', D6_POOL_TEXT);
  // #when
  const downloading = page.waitForEvent('download');
  const menu = await openFileMenu(page, 'Пресет');
  await menu.getByRole('menuitem', { name: 'Скачать копию' }).click();
  const download = await downloading;
  const path = await downloadPath(download);

  // #then
  expect(parsePresetFile(readFileSync(path, 'utf8'))).toEqual(parsePresetFile(D6_POOL_TEXT));
});

test('download copy downloads the linked snapshot document', async ({ page }) => {
  // #given
  await openPlayerPreview(
    page,
    JSON.stringify({
      v: 4,
      type: 'muster-roll/snapshot',
      sheets: [
        {
          id: 'lich',
          set: 'villains',
          order: 0,
          cells: fixtureSnapshotCells({ villain: { villain: 'Лич' } }),
          blocks: fixtureSnapshotBlocks({}),
        },
        {
          id: 'gm_notes',
          cells: fixtureSnapshotCells({ plot: { plot: 'Тайный мост' } }),
          blocks: fixtureSnapshotBlocks({}),
        },
        { id: 'journal', cells: fixtureSnapshotCells({}), blocks: fixtureSnapshotBlocks({}) },
        {
          id: 'inventory',
          cells: fixtureSnapshotCells({ gold: { gold: 10 } }),
          blocks: fixtureSnapshotBlocks({}),
        },
        {
          id: 'npc',
          cells: fixtureSnapshotCells({ hp: { hp: 7 } }),
          blocks: fixtureSnapshotBlocks({}),
        },
        {
          id: 'aria',
          set: 'pc',
          order: 0,
          cells: fixtureSnapshotCells({ name: { name: 'Ария' }, str: { str: 12 } }),
          blocks: fixtureSnapshotBlocks({}),
        },
      ],
      links: [],
    }),
  );
  // #when
  const downloading = page.waitForEvent('download');
  const menu = await openFileMenu(page, 'Снимок');
  await menu.getByRole('menuitem', { name: 'Скачать копию' }).click();
  const download = await downloading;
  const path = await downloadPath(download);

  // #then
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
    v: 4,
    type: 'muster-roll/snapshot',
    sheets: [
      {
        id: 'aria',
        set: 'pc',
        order: 0,
        cells: fixtureSnapshotCells({ name: { name: 'Ария' }, str: { str: 12 } }),
        blocks: fixtureSnapshotBlocks({}),
      },
      { id: 'npc', cells: fixtureSnapshotCells({}), blocks: fixtureSnapshotBlocks({}) },
      {
        id: 'inventory',
        cells: fixtureSnapshotCells({ gold: { gold: 10 } }),
        blocks: fixtureSnapshotBlocks({}),
      },
      { id: 'journal', cells: fixtureSnapshotCells({}), blocks: fixtureSnapshotBlocks({}) },
      {
        id: 'gm_notes',
        cells: fixtureSnapshotCells({ plot: { plot: 'Тайный мост' } }),
        blocks: fixtureSnapshotBlocks({}),
      },
      {
        id: 'lich',
        set: 'villains',
        order: 0,
        cells: fixtureSnapshotCells({ villain: { villain: 'Лич' } }),
        blocks: fixtureSnapshotBlocks({}),
      },
    ],
    links: [],
  });
});

test('detaching a preset keeps its content as a draft', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  await openFile(page, 'd6-pool.json', D6_POOL_TEXT);
  await expect(item(page, `Экипаж · ${builder.form.kindSet}`)).toBeVisible();
  // #when
  const menu = await openFileMenu(page, 'Пресет');
  await menu.getByRole('menuitem', { name: 'Отключить файл, оставить черновик' }).click();
  // #then
  await expect(fileBlockWithStatus(fileBlock(page, 'Пресет'), /черновик/)).toBeVisible();
  await expect(fileBlock(page, 'Пресет')).not.toContainText('d6-pool.json');
  await expect(item(page, `Экипаж · ${builder.form.kindSet}`)).toBeVisible();
  const detachedMenu = await openFileMenu(page, 'Пресет');
  await expect(
    detachedMenu.getByRole('menuitem', { name: 'Отключить файл, оставить черновик' }),
  ).toHaveCount(0);
  await expect(detachedMenu.getByRole('menuitem', { name: 'Сохранить в файл…' })).toBeVisible();
});

test('clears a linked preset after one named confirmation, and undo restores it', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await openFile(page, 'd6-pool.json', D6_POOL_TEXT);
  const menu = await openFileMenu(page, 'Пресет');
  // #when
  await menu.getByRole('menuitem', { name: 'Очистить пресет…' }).click();

  const confirmation = page.getByRole('group', {
    name: /Очистить пресет.*d6-pool\.json/,
  });

  // #then
  await expect(confirmation).toHaveCount(1);
  await expect(item(page, `Экипаж · ${builder.form.kindSet}`)).toBeVisible();
  // #when
  await confirmation.getByRole('button', { name: 'Очистить', exact: true }).click();
  // #then
  await expect(item(page, `Экипаж · ${builder.form.kindSet}`)).toHaveCount(0);
  await expect(page.getByText(builder.emptyPreset)).toBeVisible();
  // #when
  await page.getByRole('button', { name: builder.undo }).click();
  // #then
  await expect(item(page, `Экипаж · ${builder.form.kindSet}`)).toBeVisible();
});

test('clears a linked snapshot after one named confirmation, and undo restores it', async ({
  page,
}) => {
  // #given
  await openPlayerPreview(page);
  await expect(preview(page).getByRole('tab', { name: 'Ария', exact: true })).toBeVisible();
  const menu = await openFileMenu(page, 'Снимок');
  // #when
  await menu.getByRole('menuitem', { name: 'Очистить снимок…' }).click();

  const confirmation = page.getByRole('group', {
    name: /Очистить снимок.*player-preview-snapshot\.json/,
  });

  // #then
  await expect(confirmation).toHaveCount(1);
  await expect(preview(page).getByRole('tab', { name: 'Ария', exact: true })).toBeVisible();
  // #when
  await confirmation.getByRole('button', { name: 'Очистить', exact: true }).click();
  // #then
  await expect(preview(page).getByRole('tab', { name: 'Ария', exact: true })).toHaveCount(0);
  await expect(
    preview(page).getByRole('tab', { name: builder.previewSample, exact: true }),
  ).toHaveCount(2);
  // #when
  await page.getByRole('button', { name: builder.undo }).click();
  // #then
  await expect(preview(page).getByRole('tab', { name: 'Ария', exact: true })).toBeVisible();
});

test('builds a preset with the tree and the forms, and the window loads the downloaded file', async ({
  page,
  context,
}) => {
  // #given
  await page.goto(PAGE);
  // #when: a sheet set "Экипаж" with a section of three columns.
  await pick(item(page, builder.addSet));
  await form(page).getByRole('textbox', { name: builder.form.title }).fill('Экипаж');
  await pick(item(page, builder.untitledTab));
  await pick(item(page, builder.addSection));
  await form(page).getByRole('textbox', { name: builder.form.title }).fill('Характеристики');
  await form(page).getByRole('textbox', { name: builder.form.columns }).fill('3');
  // #then: the preview redraws at once.
  await expect(preview(page).getByRole('heading', { name: 'Характеристики' })).toBeVisible();
  // #when: a row with the label "Сила", a field and a dice cell.
  await pick(item(page, builder.addRow).last());
  await pick(item(page, builder.addLabel).last());
  await form(page).getByRole('textbox', { name: builder.form.text }).fill('Сила');
  await pick(item(page, builder.addField).last());
  // #then: the field takes its id from the label.
  await expect(form(page).getByRole('textbox', { name: builder.form.fieldId })).toHaveValue('sila');
  // #when
  await pick(item(page, builder.addDice).last());
  await form(page).getByRole('combobox', { name: builder.form.formula }).fill('1d20 <= sila');
  // #then
  await expect(preview(page).getByRole('button', { name: 'Сила' })).toBeVisible();
  await expect(preview(page).getByRole('group', { name: 'Сила' })).toHaveText('sila');
  // #when: the id is renamed, and the formula follows.
  await pick(item(page, `sila · ${builder.form.typeNumber}`));
  await expect(form(page).getByText(builder.form.fieldUses(1))).toBeVisible();
  await form(page).getByRole('textbox', { name: builder.form.fieldId }).fill('str');
  await form(page).getByRole('textbox', { name: builder.form.fieldId }).press('Enter');
  // #then
  await expect(form(page).getByText(builder.formulasChanged(1))).toBeVisible();
  await expect(item(page, '1d20 <= str')).toBeVisible();
  // #when: the label changes, and the id stays.
  await pick(item(page, 'Сила'));
  await form(page).getByRole('textbox', { name: builder.form.text }).fill('Мощь');
  // #then
  await expect(item(page, `str · ${builder.form.typeNumber}`)).toBeVisible();
  // #when: a window size of its own.
  await pick(item(page, builder.windowItem(600, 600)));
  await form(page).getByRole('checkbox', { name: builder.form.ownWindowSize }).check();
  await form(page).getByRole('textbox', { name: builder.form.width }).fill('800');
  // #then
  await expect(page.getByRole('heading', { name: builder.preview(800, 600) })).toBeVisible();
  await expect(page.getByText(builder.noProblems)).toBeVisible();
  // #when
  const downloading = page.waitForEvent('download');
  await (await presetDownloadButton(page)).click();
  const download = await downloading;
  const path = await download.path();
  const text = readFileSync(path, 'utf8');
  // #then
  expect(download.suggestedFilename()).toMatch(DOWNLOAD_NAME);
  expect(parsePresetFile(text)).toEqual(
    Result.ok({
      v: 4,
      window: { width: 800, height: 600 },
      templates: [
        {
          id: 'nabor',
          title: 'Экипаж',
          repeat: { nameField: 'imya' },
          tabs: [
            {
              sections: [
                {
                  rows: [
                    {
                      cells: [
                        { kind: 'text', text: 'Имя' },
                        { kind: 'field', type: 'text', id: 'imya' },
                      ],
                    },
                  ],
                },
                {
                  title: 'Характеристики',
                  columns: 3,
                  rows: [
                    {
                      cells: [
                        { kind: 'text', text: 'Мощь' },
                        { kind: 'field', type: 'number', id: 'str' },
                        { kind: 'dice', formula: '1d20 <= str' },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    }),
  );
  // #when: the file goes through "Загрузить пресет" in an empty room.
  const window = await context.newPage();
  await openWindowAndBackground(window, context);
  const choosing = window.waitForEvent('filechooser');
  await window.getByRole('button', { name: copy.command.loadPreset }).click();
  await (await choosing).setFiles(path);
  // #then
  await expect(window.getByRole('button', { name: copy.label.addToSet('Экипаж') })).toBeVisible();
});

for (const { outcome, correction, formulas } of [
  {
    outcome: 'keeps the original formula when the GM',
    correction: 'bonus',
    formulas: ['1d6+bonus', '1d8+attack_bonus'],
  },
  {
    outcome: 'updates only the original field reference when the GM',
    correction: 'damage_bonus',
    formulas: ['1d6+damage_bonus', '1d8+attack_bonus'],
  },
]) {
  test(`${outcome} corrects a conflicting field id to ${correction}`, async ({ page }) => {
    // #given
    const preset = JSON.stringify({
      v: 4,
      templates: [
        {
          id: 'character',
          title: 'Персонаж',
          tabs: [
            {
              sections: [
                { rows: [{ cells: [{ kind: 'field', type: 'number', id: 'bonus' }] }] },
                {
                  title: 'Атаки',
                  columns: 4,
                  repeat: { id: 'attacks', nameField: 'attack' },
                  rows: [
                    {
                      cells: [
                        { kind: 'field', type: 'text', id: 'attack' },
                        { kind: 'field', type: 'number', id: 'attack_bonus' },
                        { kind: 'dice', formula: '1d6+bonus' },
                        { kind: 'dice', formula: '1d8+attack_bonus' },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    await page.goto(PAGE);
    await openFile(page, 'attack-bonus.json', preset);
    const originalField = item(page, `bonus · ${builder.form.typeNumber}`);
    await pick(originalField);
    await expect(page.getByText(builder.noProblems)).toBeVisible();
    const fieldId = form(page).getByRole('textbox', { name: builder.form.fieldId });
    const conflictText = /(?=.*\battack_bonus\b)(?=.*Атаки)/;
    const conflict = form(page).getByText(conflictText);

    // #when
    await fieldId.fill('attack_bonus');
    await fieldId.press('Enter');
    // #then
    await expect(conflict).toBeVisible();
    await expect(fieldId).toHaveAccessibleDescription(conflictText);
    await expect(originalField).toBeVisible();
    await expect(page.getByText(builder.noProblems)).toBeVisible();
    await expect(item(page, '1d6+bonus')).toBeVisible();
    await expect(item(page, '1d8+attack_bonus')).toBeVisible();

    // #when
    await fieldId.fill(correction);
    await fieldId.press('Enter');
    // #then
    await expect(conflict).toBeHidden();
    await expect(fieldId).not.toHaveAccessibleDescription(conflictText);
    await expect(item(page, `${correction} · ${builder.form.typeNumber}`)).toBeVisible();

    const downloading = page.waitForEvent('download');
    await (await presetDownloadButton(page)).click();
    const path = await (await downloading).path();

    const downloaded = parsePresetFile(readFileSync(path, 'utf8')).unwrap(
      'Expected the downloaded preset to be valid',
    );

    const dice = downloaded.templates[0]?.tabs[0]?.sections[1]?.rows[0]?.cells.filter(
      (cell) => cell.kind === 'dice',
    );

    expect(dice?.map((cell) => cell.formula)).toEqual(formulas);
  });
}

test('builds, previews and downloads a select field, then drops its options on a type switch', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await pick(item(page, builder.addSingle));
  await pick(item(page, builder.untitledSection));
  await pick(item(page, builder.addRow));
  await pick(item(page, builder.addLabel));
  await form(page).getByRole('textbox', { name: builder.form.text }).fill('Броня');
  await pick(item(page, builder.addField));
  const type = form(page).getByRole('combobox', { name: builder.form.fieldType });

  // #when
  const typeNames = await type
    .locator('option')
    .evaluateAll((options) => options.map((option) => option.textContent));

  // #then
  expect(typeNames).toEqual(['Текст', 'Число', 'Флажок', 'Список', 'Выбор кубика']);
  // #when
  await type.selectOption({ label: 'Список' });

  const options = form(page).getByRole('textbox', {
    name: 'Варианты — по одному в строке',
  });

  // #then
  await expect(options).toHaveValue('Вариант 1\nВариант 2');
  // #when
  await options.fill('  Кожаная  \n\n Кольчуга ');
  await options.blur();
  // #then
  await expect(item(page, 'bronya · Список')).toBeVisible();
  await expect(preview(page).getByRole('combobox', { name: 'Броня' })).toHaveCount(0);
  const previewField = preview(page).getByRole('group', { name: 'Броня' });
  await expect(previewField).toHaveText('bronya');
  // #when
  await previewField.click();
  // #then
  await expect(item(page, 'bronya · Список')).toHaveAttribute('aria-selected', 'true');
  // #when
  const selectDownloading = page.waitForEvent('download');
  await (await presetDownloadButton(page)).click();
  const selectPath = await (await selectDownloading).path();
  const selectFile = JSON.parse(readFileSync(selectPath, 'utf8'));
  // #then
  expect(selectFile.templates[0]?.tabs[0]?.sections[0]?.rows[0]).toEqual({
    cells: [
      { kind: 'text', text: 'Броня' },
      {
        kind: 'field',
        type: 'select',
        id: 'bronya',
        options: ['Кожаная', 'Кольчуга'],
      },
    ],
  });
  // #when
  await type.selectOption({ label: 'Текст' });
  const textDownloading = page.waitForEvent('download');
  await (await presetDownloadButton(page)).click();
  const textPath = await (await textDownloading).path();
  const textFile = JSON.parse(readFileSync(textPath, 'utf8'));
  // #then
  await expect(
    form(page).getByRole('textbox', { name: 'Варианты — по одному в строке' }),
  ).toHaveCount(0);
  expect(textFile.templates[0]?.tabs[0]?.sections[0]?.rows[0]).toEqual({
    cells: [
      { kind: 'text', text: 'Броня' },
      { kind: 'field', type: 'text', id: 'bronya' },
    ],
  });
});

test('switches a field to dice-choice with the standard dice and downloads its tree type', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await pick(item(page, builder.addSingle));
  await pick(item(page, builder.untitledSection));
  await pick(item(page, builder.addRow));
  await pick(item(page, builder.addLabel));
  await form(page).getByRole('textbox', { name: builder.form.text }).fill('Урон');
  await pick(item(page, builder.addField));
  const type = form(page).getByRole('combobox', { name: builder.form.fieldType });

  // #when
  const typeNames = await type
    .locator('option')
    .evaluateAll((options) => options.map((option) => option.textContent));

  // #then
  expect(typeNames).toEqual(['Текст', 'Число', 'Флажок', 'Список', 'Выбор кубика']);
  // #when
  await type.selectOption({ label: 'Выбор кубика' });
  // #then
  await expect(
    form(page).getByRole('textbox', { name: 'Варианты — по одному в строке' }),
  ).toHaveValue('d4\nd6\nd8\nd10\nd12\nd20');
  await expect(item(page, 'uron · Выбор кубика')).toBeVisible();
  // #when
  const downloading = page.waitForEvent('download');
  await (await presetDownloadButton(page)).click();
  const path = await (await downloading).path();
  const file = JSON.parse(readFileSync(path, 'utf8'));
  // #then
  expect(file.templates[0]?.tabs[0]?.sections[0]?.rows[0]).toEqual({
    cells: [
      { kind: 'text', text: 'Урон' },
      {
        kind: 'field',
        type: 'dice-choice',
        id: 'uron',
        options: ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'],
      },
    ],
  });
});

test('sets and clears field and dice cell names, with the hint, in the downloaded preset', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await pick(item(page, builder.addSingle));
  await pick(item(page, builder.untitledSection));
  await pick(item(page, builder.addRow));
  await pick(item(page, builder.addField));
  const name = form(page).getByRole('textbox', { name: 'Название', exact: true });
  const hint = 'Видно в подсказке. Пусто — ячейку называет подпись перед ней.';
  await expect(name).toBeVisible();
  // #when
  await name.fill('HP, максимум');
  await pick(item(page, builder.addDice));
  // #then
  await expect(form(page).getByText(hint, { exact: true })).toBeVisible();
  // #when
  await form(page).getByRole('textbox', { name: 'Название', exact: true }).fill('Спасбросок HP');
  const namedDownloading = page.waitForEvent('download');
  await (await presetDownloadButton(page)).click();
  const namedPath = await (await namedDownloading).path();
  const namedFile = JSON.parse(readFileSync(namedPath, 'utf8'));
  // #then
  expect(namedFile.templates[0]?.tabs[0]?.sections[0]?.rows[0]).toEqual({
    cells: [
      { kind: 'field', type: 'number', id: 'field', name: 'HP, максимум' },
      { kind: 'dice', formula: '1d20', name: 'Спасбросок HP' },
    ],
  });
  // #when
  await pick(item(page, `field · ${builder.form.typeNumber}`));
  await form(page).getByRole('textbox', { name: 'Название', exact: true }).fill('   ');
  await pick(item(page, '1d20'));
  await form(page).getByRole('textbox', { name: 'Название', exact: true }).fill('');
  const clearedDownloading = page.waitForEvent('download');
  await (await presetDownloadButton(page)).click();
  const clearedPath = await (await clearedDownloading).path();
  const clearedFile = JSON.parse(readFileSync(clearedPath, 'utf8'));
  // #then
  expect(clearedFile.templates[0]?.tabs[0]?.sections[0]?.rows[0]).toEqual({
    cells: [
      { kind: 'field', type: 'number', id: 'field' },
      { kind: 'dice', formula: '1d20' },
    ],
  });
});

test('opens the draft again after a reload, with no prompt', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  await pick(item(page, builder.addSingle));
  await form(page).getByRole('textbox', { name: builder.form.title }).fill('Инвентарь');
  await expect(page.getByText(builder.draftSaved)).toBeVisible();
  // #when
  await page.reload();
  // #then
  await expect(item(page, `Инвентарь · ${builder.form.kindSingle}`)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(form(page).getByRole('textbox', { name: builder.form.title })).toHaveValue(
    'Инвентарь',
  );
  await expect(page.getByRole('group', { name: /Черновик будет заменён/ })).toHaveCount(0);
});

test('a file replaces the draft after one confirmation, and a refused file changes nothing', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await pick(item(page, builder.addSingle));
  // #when
  await openFile(page, 'd6-pool-2026-11-01-1200.json', D6_POOL_TEXT);
  // #then
  await expect(page.getByText(builder.replaceDraft('d6-pool-2026-11-01-1200.json'))).toBeVisible();
  await expect(item(page, `${builder.newSingleTitle} · ${builder.form.kindSingle}`)).toBeVisible();
  // #when
  await page.getByRole('button', { name: builder.confirmOpen, exact: true }).click();
  // #then
  await expect(item(page, `Экипаж · ${builder.form.kindSet}`)).toBeVisible();
  await expect(item(page, `Список заклинаний · ${builder.form.kindSingle}`)).toBeVisible();
  await expect(item(page, `${builder.newSingleTitle} · ${builder.form.kindSingle}`)).toHaveCount(0);
  await expect(preview(page).getByRole('tab')).toHaveText([
    'Образец',
    'NPC',
    'Инвентарь',
    'Список заклинаний',
  ]);
  // #when: a refused file.
  await openFile(page, 'broken.json', '{');
  // #then
  await expect(page.getByText('Файл не подошёл: это не JSON. Ничего не изменено.')).toBeVisible();
  await expect(item(page, `Экипаж · ${builder.form.kindSet}`)).toBeVisible();
  // #when: an id the file had is renamed.
  await pick(item(page, `str · ${builder.form.typeNumber}`));
  await form(page).getByRole('textbox', { name: builder.form.fieldId }).fill('sila');
  await form(page).getByRole('textbox', { name: builder.form.fieldId }).blur();
  // #then
  await expect(form(page).locator('[data-builder-rename]')).toHaveText('Формулы изменены: 0.');
  // #when: the id of a template the file had changes.
  await pick(item(page, `Экипаж · ${builder.form.kindSet}`));
  await form(page).getByRole('textbox', { name: builder.form.id, exact: true }).fill('crew');
  await form(page).getByRole('textbox', { name: builder.form.id, exact: true }).blur();
  // #then
  await expect(form(page).locator('[data-builder-rename]')).toHaveText('');
  // #when: the download takes the file's name with no earlier time.
  const downloading = page.waitForEvent('download');
  await (await presetDownloadButton(page)).click();
  // #then
  expect((await downloading).suggestedFilename()).toMatch(
    /^d6-pool-\d{4}-\d{2}-\d{2}-\d{4}\.json$/,
  );
});

const ENCOUNTER_TAB = {
  title: 'NPCs',
  repeat: { id: 'npc', nameField: 'npc_name' },
  sections: [{ rows: [{ cells: [{ kind: 'field', type: 'text', id: 'npc_name' }] }] }],
} satisfies Template['tabs'][number];

function attacksSection(id: string, formula: string): Template['tabs'][number]['sections'][number] {
  return {
    title: 'Attacks',
    repeat: { id, nameField: 'attack_name' },
    rows: [
      {
        cells: [
          { kind: 'field', type: 'text', id: 'attack_name' },
          { kind: 'field', type: 'number', id: 'bonus' },
          { kind: 'dice', formula },
        ],
      },
    ],
  };
}

function encounterFile(tabs: Template['tabs']): string {
  return JSON.stringify({ v: 4, templates: [{ id: 'encounter', title: 'Encounter', tabs }] });
}

for (const { name, section, details } of [
  {
    name: 'a repeated ancestor id',
    section: attacksSection('npc', '1d6+bonus'),
    details: ['npc', 'templates[0].tabs[0].sections[1]'],
  },
  {
    name: 'a dangling formula reference',
    section: attacksSection('attack', '1d6+missing_bonus'),
    details: [
      'missing_bonus',
      '1d6+missing_bonus',
      'templates[0].tabs[0].sections[1].rows[0].cells[2]',
    ],
  },
]) {
  test(`Builder import refuses ${name} and keeps the draft`, async ({ page }) => {
    // #given
    await page.goto(PAGE);
    await openFromMenu(page, builder.openD20);
    const original = item(page, `Персонажи · ${builder.form.kindSet}`);
    await expect(original).toBeVisible();

    // #when
    await openFile(
      page,
      'invalid-encounter.json',
      encounterFile([{ ...ENCOUNTER_TAB, sections: [...ENCOUNTER_TAB.sections, section] }]),
    );

    // #then
    const message = page.getByText(/^Файл не подошёл:.*Ничего не изменено\.$/);
    await Promise.all(details.map((detail) => expect(message).toContainText(detail)));
    await expect(original).toBeVisible();
    await expect(page.getByText(builder.replaceDraft('invalid-encounter.json'))).toHaveCount(0);
  });
}

test('Builder marks a dangling formula reference and enables download after correction', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await openFile(
    page,
    'encounter.json',
    encounterFile([
      {
        ...ENCOUNTER_TAB,
        sections: [...ENCOUNTER_TAB.sections, attacksSection('attack', '1d6+bonus')],
      },
    ]),
  );
  await pick(item(page, '1d6+bonus'));
  const formula = form(page).getByRole('combobox', { name: builder.form.formula });
  await expect(page.getByText(builder.noProblems)).toBeVisible();

  // #when
  await formula.fill('1d6+missing_bonus');

  // #then
  await expect(formula).toHaveValue('1d6+missing_bonus');
  await expect(problemCounter(page, 1)).toBeVisible();
  await expect(item(page, '1d6+missing_bonus')).toHaveAttribute('data-problem', 'true');
  await expect(
    form(page).getByText(/(?=.*1d6\+missing_bonus).*missing_bonus.*missing_bonus/),
  ).toBeVisible();
  await expect(await presetDownloadButton(page)).toBeDisabled();

  // #when
  await page.keyboard.press('Escape');
  await formula.fill('1d6+bonus');

  // #then
  await expect(page.getByText(builder.noProblems)).toBeVisible();
  const downloading = page.waitForEvent('download');
  await (await presetDownloadButton(page)).click();

  const downloaded = parsePresetFile(
    readFileSync(await (await downloading).path(), 'utf8'),
  ).unwrap();

  expect(downloaded.templates[0]?.tabs[0]?.sections[1]?.rows[0]?.cells[2]).toEqual({
    kind: 'dice',
    formula: '1d6+bonus',
  });
});

test('an example opens with no confirmation while the draft is empty', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  // #when
  await openFromMenu(page, builder.openD20);
  // #then
  await expect(item(page, `Персонажи · ${builder.form.kindSet}`)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('group', { name: /Черновик будет заменён/ })).toHaveCount(0);
});

test('each problem marks its tree item and preview cell, and the counter goes to the first', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await openFromMenu(page, builder.openD20);
  await expect(page.getByText(builder.noProblems)).toBeVisible();
  // #when
  await pick(item(page, '1d20+str').first());
  await form(page).getByRole('combobox', { name: builder.form.formula }).fill('1d20+');
  // #then
  await expect(problemCounter(page, 1)).toBeVisible();
  await expect(await presetDownloadButton(page)).toBeDisabled();
  await expect(item(page, '1d20+')).toHaveAttribute('data-problem', 'true');
  await expect(form(page).getByText('ошибка в формуле «1d20+»')).toBeVisible();
  const cell = preview(page).locator('[data-cell="0.1.0.3"] > *');
  await expect(cell).toHaveCSS('box-shadow', /.+px/);
  // #when: the selection moves away, and the counter takes it back.
  await pick(item(page, builder.windowItem(600, 600)));
  await problemCounter(page, 1).click();
  // #then
  await expect(item(page, '1d20+')).toBeFocused();
  await expect(item(page, '1d20+')).toHaveAttribute('aria-selected', 'true');
});

test('a too-wide row is marked in the preview, and a click on a section heading selects it', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await openFromMenu(page, builder.openD20);
  // #when: "Характеристики" gets fewer columns than its rows have cells.
  await pick(item(page, 'Характеристики'));
  await form(page).getByRole('textbox', { name: builder.form.columns }).fill('3');
  // #then
  await expect(problemCounter(page, 2)).toBeVisible();
  await expect(
    preview(page).locator('[data-section-index="1"] [data-row-index="0"]').first(),
  ).toHaveCSS('box-shadow', /2px/);
  // #when
  await preview(page).getByRole('heading', { name: 'Хиты' }).click();
  // #then: the section, not its label of the same text.
  await expect(item(page, 'Хиты').and(page.locator('[aria-level="3"]'))).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('the formula input completes a field id', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  await openFromMenu(page, builder.openD20);
  await pick(item(page, '1d20+str').first());
  const formula = form(page).getByRole('combobox', { name: builder.form.formula });
  // #when
  await formula.fill('');
  await formula.pressSequentially('1d20+dex_');
  // #then
  await expect(
    page.getByRole('listbox', { name: builder.form.completions }).getByRole('option'),
  ).toHaveText(['dex_save']);
  // #when
  await formula.press('Enter');
  // #then
  await expect(formula).toHaveValue('1d20+dex_save');
});

const FORMULA_SCOPE_FILE = encounterFile([
  {
    title: 'Stats',
    sections: [{ rows: [{ cells: [{ kind: 'field', type: 'number', id: 'mod_sheet' }] }] }],
  },
  {
    title: 'Combat',
    sections: [
      {
        rows: [
          {
            cells: [
              { kind: 'field', type: 'number', id: 'mod_plain' },
              { kind: 'dice', formula: '1d4' },
            ],
          },
          {
            repeat: { id: 'gear', nameField: 'gear_name' },
            cells: [
              { kind: 'field', type: 'text', id: 'gear_name' },
              { kind: 'field', type: 'number', id: 'mod_gear' },
            ],
          },
        ],
      },
    ],
  },
  {
    ...ENCOUNTER_TAB,
    sections: [
      {
        rows: [
          {
            cells: [
              { kind: 'field', type: 'text', id: 'npc_name' },
              { kind: 'field', type: 'number', id: 'mod_npc' },
            ],
          },
        ],
      },
      {
        title: 'Attacks',
        repeat: { id: 'attack', nameField: 'attack_name' },
        rows: [
          {
            cells: [
              { kind: 'field', type: 'text', id: 'attack_name' },
              { kind: 'field', type: 'number', id: 'mod_attack' },
            ],
          },
          {
            repeat: { id: 'strike', nameField: 'strike_name' },
            cells: [
              { kind: 'field', type: 'text', id: 'strike_name' },
              { kind: 'field', type: 'number', id: 'mod_strike' },
              { kind: 'dice', formula: '1d8' },
            ],
          },
          {
            repeat: { id: 'spell', nameField: 'spell_name' },
            cells: [
              { kind: 'field', type: 'text', id: 'spell_name' },
              { kind: 'field', type: 'number', id: 'mod_spell' },
            ],
          },
        ],
      },
    ],
  },
]);

for (const { row, dice, ids, completed } of [
  {
    row: 'a plain row beside a repeat row',
    dice: '1d4',
    ids: ['mod_sheet', 'mod_plain'],
    completed: '1d20+mod_sheet',
  },
  {
    row: 'a nested repeat row with a sibling repeat',
    dice: '1d8',
    ids: ['mod_strike', 'mod_attack', 'mod_npc', 'mod_sheet', 'mod_plain'],
    completed: '1d20+mod_strike',
  },
]) {
  test(`Builder suggests readable field ids for ${row}`, async ({ page }) => {
    // #given
    await page.goto(PAGE);
    await openFile(page, 'formula-scopes.json', FORMULA_SCOPE_FILE);
    await pick(item(page, dice));
    const formula = form(page).getByRole('combobox', { name: builder.form.formula });

    // #when
    await formula.fill('');
    await formula.pressSequentially('1d20+mod_');

    // #then
    await expect(
      page.getByRole('listbox', { name: builder.form.completions }).getByRole('option'),
    ).toHaveText(ids);

    // #when
    await formula.press('Enter');

    // #then
    await expect(formula).toHaveValue(completed);
    await expect(await presetDownloadButton(page)).toBeEnabled();
  });
}

test('a click on a preview cell selects its tree item', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  await openFromMenu(page, builder.openD20);
  // #when
  await preview(page).getByRole('button', { name: 'Сила' }).click();
  // #then
  await expect(item(page, '1d20+str').first()).toHaveAttribute('aria-selected', 'true');
  // #when: a click on another tab selects that template.
  await preview(page).getByRole('tab', { name: 'NPC' }).click();
  // #then
  await expect(item(page, `NPC · ${builder.form.kindSingle}`)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(preview(page).getByRole('heading', { name: 'NPC', level: 1 })).toBeVisible();
});

test('the preview sidebar lists templates in order and selects a template in the tree', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await openFromMenu(page, builder.openD20);
  const shown = preview(page);
  const sidebar = shown.getByRole('tablist').first();
  // #when
  // #then
  await expect(shown.getByRole('heading', { name: 'Персонажи', exact: true })).toBeVisible();
  await expect(sidebar.getByRole('tab')).toHaveText([
    'Образец',
    'NPC',
    'Инвентарь',
    'Журнал',
    'Заметки ГМ',
  ]);
  // #when
  await sidebar.getByRole('tab', { name: 'NPC', exact: true }).click();
  // #then
  await expect(item(page, `NPC · ${builder.form.kindSingle}`)).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('the player projection hides GM-only content from a visible sheet', async ({ page }) => {
  // #given
  await openPlayerPreview(page);
  const shown = preview(page);
  await expect(roleSwitch(page).getByRole('button', { name: 'Мастер' })).toBeVisible();
  await shown.getByRole('tab', { name: 'Ария', exact: true }).click();
  await expect(shown.getByRole('heading', { name: 'Ария', level: 1 })).toBeVisible();
  await expect(shown.getByRole('tab', { name: 'Секреты мастера', exact: true })).toBeVisible();
  await shown.getByRole('tab', { name: 'Секреты мастера', exact: true }).click();
  await expect(shown.getByText('Только мастер', { exact: true })).toBeVisible();
  // #when
  await roleSwitch(page).getByRole('button', { name: 'Игрок' }).click();
  // #then
  await expect(shown.getByRole('tab', { name: 'Ария', exact: true })).toBeVisible();
  await expect(shown.getByRole('heading', { name: 'Ария', level: 1 })).toBeVisible();
  await expect(shown.getByRole('group', { name: 'Сила', exact: true })).toHaveText('12');
  await expect(shown.getByRole('tab', { name: 'NPC', exact: true })).toHaveCount(0);
  await expect(shown.getByRole('tab', { name: 'Заметки ГМ', exact: true })).toHaveCount(0);
  await expect(shown.getByRole('tab', { name: 'Лич', exact: true })).toHaveCount(0);
  await expect(shown.getByText('Злодеи', { exact: true })).toHaveCount(0);
  await expect(shown.getByRole('tab', { name: 'Секреты мастера', exact: true })).toHaveCount(0);
});

test('the role switch remains available for an empty sheet set', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  await openFromMenu(page, builder.openD20);
  const roles = roleSwitch(page);
  // #when
  await roles.getByRole('button', { name: 'Игрок' }).click();
  // #then
  await expect(roles.getByRole('button', { name: 'Игрок' })).toBeVisible();
  await expect(roles.getByRole('button', { name: 'Мастер' })).toBeVisible();
  // #when
  await roles.getByRole('button', { name: 'Мастер' }).click();
  // #then
  await expect(
    preview(page).getByRole('tab', { name: builder.previewSample, exact: true }).first(),
  ).toBeVisible();
});

test('the player projection renders no hidden fallback tab when every tab is GM-only', async ({
  page,
}) => {
  // #given
  await openPlayerPreview(page, PLAYER_PREVIEW_SNAPSHOT, true);
  const shown = preview(page);
  await shown.getByRole('tab', { name: 'Закрытый лист', exact: true }).click();
  await expect(shown.getByRole('group', { name: 'Секрет', exact: true })).toHaveText(
    'Скрытое значение',
  );
  // #when
  await roleSwitch(page).getByRole('button', { name: 'Игрок' }).click();
  // #then
  await expect(shown.getByRole('tab', { name: 'Закрытый лист', exact: true })).toBeVisible();
  await expect(shown.getByRole('tab', { name: 'Только мастеру', exact: true })).toHaveCount(0);
  await expect(shown.getByRole('group', { name: 'Секрет', exact: true })).toHaveCount(0);
  await expect(shown.getByText('Скрытое значение', { exact: true })).toHaveCount(0);
});

test('the player switch explains an open hidden sheet', async ({ page }) => {
  // #given
  await openPlayerPreview(page);
  const shown = preview(page);
  await shown.getByRole('tab', { name: 'Заметки ГМ', exact: true }).click();
  await expect(shown.getByText('Тайный мост', { exact: true })).toBeVisible();
  // #when
  await roleSwitch(page).getByRole('button', { name: 'Игрок' }).click();
  // #then
  await expect(
    shown.getByText('Игроки не видят «Заметки ГМ». В их окне этого листа нет.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(shown.getByRole('tab', { name: 'Заметки ГМ', exact: true })).toHaveCount(0);
});

test('the player cannot edit a sheet-set sheet and can edit a player-editable single sheet', async ({
  page,
}) => {
  // #given
  await openPlayerPreview(page);
  const playerView = roleSwitch(page).getByRole('button', { name: 'Игрок' });
  await expect(playerView).toBeVisible();
  await playerView.click();
  const shown = preview(page);
  await shown.getByRole('tab', { name: 'Ария', exact: true }).click();
  // #when
  const characterName = shown.getByRole('group', { name: 'Имя' });
  await characterName.click();
  await characterName.click();
  // #then
  await expect(shown.getByRole('textbox', { name: 'Имя' })).toHaveCount(0);
  await expect(shown.getByRole('group', { name: 'Имя' })).toHaveText('Ария');
  // #when
  await shown.getByRole('tab', { name: 'Инвентарь', exact: true }).click();
  const gold = shown.getByRole('group', { name: 'Золото' });
  await gold.click();
  await gold.click();
  // #then
  await expect(shown.getByRole('textbox', { name: 'Золото' })).toHaveValue('10');
  await expect(shown.getByRole('textbox', { name: 'Золото' })).toBeEditable();
});

test('undo and redo each change, and typing in one input is one step', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  await pick(item(page, builder.addSet));
  const title = form(page).getByRole('textbox', { name: builder.form.title });
  // #when
  await title.selectText();
  await title.pressSequentially('Экипаж');
  await title.blur();
  await page.getByRole('button', { name: builder.undo }).click();
  // #then
  await expect(item(page, `${builder.newSetTitle} · ${builder.form.kindSet}`)).toBeVisible();
  // #when
  await page.getByRole('button', { name: builder.redo }).click();
  // #then
  await expect(item(page, `Экипаж · ${builder.form.kindSet}`)).toBeVisible();
  // #when: the keys undo outside text inputs.
  await pick(item(page, builder.untitledTab));
  await pick(item(page, builder.addSection));
  await expect(tree(page).getByRole('row', { name: builder.untitledSection })).toHaveCount(2);
  await pick(item(page, builder.windowItem(600, 600)));
  await page.keyboard.press('ControlOrMeta+z');
  // #then
  await expect(tree(page).getByRole('row', { name: builder.untitledSection })).toHaveCount(1);
  // #when
  await page.keyboard.press('ControlOrMeta+Shift+z');
  // #then
  await expect(tree(page).getByRole('row', { name: builder.untitledSection })).toHaveCount(2);
});

test('typing select options with a new line is one undo step', async ({ page }) => {
  // #given
  await page.goto(PAGE);
  await pick(item(page, builder.addSingle));
  await pick(item(page, builder.untitledSection));
  await pick(item(page, builder.addRow));
  await pick(item(page, builder.addField));
  await form(page)
    .getByRole('combobox', { name: builder.form.fieldType })
    .selectOption({ label: 'Список' });

  const options = form(page).getByRole('textbox', {
    name: 'Варианты — по одному в строке',
  });

  // #when
  await options.selectText();
  await options.pressSequentially('Кожаная');
  await options.press('Enter');
  await options.pressSequentially('Кольчуга');
  // #then
  await expect(options).toHaveValue('Кожаная\nКольчуга');
  // #when
  await page.getByRole('button', { name: builder.undo }).click();
  // #then
  await expect(options).toHaveValue('Вариант 1\nВариант 2');
});

test('drags a row out of a repeat section, and the emptied repeat section shows as a problem', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await openFile(page, 'row-drag.json', ROW_DRAG_TEXT);
  await expect(page.getByText(builder.noProblems)).toBeVisible();
  const names = await rowNames(page);

  const row = tree(page)
    .getByRole('row')
    .nth(names.indexOf('Вещи') + 1);

  await expect(row).toHaveAttribute('aria-label', builder.rowItem(1));
  // #when: the row of "Вещи" goes into "Деньги".
  await dragOnto(page, row, item(page, 'Деньги'));
  await pick(item(page, 'Вещи'));
  // #then
  const after = await rowNames(page);
  const emptied = after.indexOf('Вещи');
  const money = after.indexOf('Деньги');
  const moved = after.indexOf(builder.rowItem(2), money);

  expect(after.slice(emptied, emptied + 2)).toEqual(['Вещи', builder.addRow]);
  expect(after.slice(money, money + 4)).toEqual([
    'Деньги',
    builder.rowItem(1),
    'Золото',
    `gold · ${builder.form.typeNumber}`,
  ]);
  expect(after.slice(moved, moved + 5)).toEqual([
    builder.rowItem(2),
    'Вещь',
    `item · ${builder.form.typeText}`,
    'Количество',
    `qty · ${builder.form.typeNumber}`,
  ]);
  await expect(problemCounter(page, 1)).toBeVisible();
  await expect(item(page, 'Вещи')).toHaveAttribute('data-problem', 'true');
});

test('adds a tab, drags a section into it, and the preview shows the tab of the selected cell', async ({
  page,
}) => {
  // #given
  await page.goto(PAGE);
  await openFromMenu(page, builder.openD20);
  await expect(page.getByText(builder.noProblems)).toBeVisible();
  // #when: a second tab on the first template. Two tabs need titles, so both are problems.
  await pick(item(page, builder.addTab).first());
  // #then
  await expect(problemCounter(page, 2)).toBeVisible();
  // #when
  await form(page).getByRole('textbox', { name: builder.form.title }).fill('Бой');
  await pick(item(page, builder.untitledTab).first());
  await form(page).getByRole('textbox', { name: builder.form.title }).fill('Основное');
  // #then: the tree shows the tab level under the template.
  await expect(page.getByText(builder.noProblems)).toBeVisible();
  await expect(item(page, 'Основное')).toHaveAttribute('aria-level', '2');
  await expect(item(page, 'Бой')).toHaveAttribute('aria-level', '2');
  // #when: "Атаки", the last section of "Основное", goes into "Бой".
  await dragOnto(page, item(page, 'Атаки'), item(page, 'Бой'));
  // #then
  const names = await rowNames(page);
  expect(names.slice(names.indexOf('Бой'), names.indexOf('Бой') + 2)).toEqual(['Бой', 'Атаки']);
  // #when: a cell on the moved section is selected.
  await pick(item(page, '1d20+bonus').first());
  // #then: the preview shows the tab that holds it.
  await expect(preview(page).getByRole('tab', { name: 'Бой' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(preview(page).getByRole('heading', { name: 'Атаки' })).toBeVisible();
  await expect(preview(page).getByRole('heading', { name: 'Характеристики' })).toHaveCount(0);
  // #when: a click on a section heading of the shown tab.
  await pick(item(page, builder.windowItem(600, 600)));
  await preview(page).getByRole('tab', { name: 'Бой' }).click();
  await preview(page).getByRole('heading', { name: 'Атаки' }).click();
  // #then
  await expect(item(page, 'Атаки').first()).toHaveAttribute('aria-selected', 'true');
  // #when: a click on the other tab in the preview selects that tab.
  await preview(page).getByRole('tab', { name: 'Основное' }).click();
  // #then
  await expect(item(page, 'Основное')).toHaveAttribute('aria-selected', 'true');
  await expect(preview(page).getByRole('heading', { name: 'Характеристики' })).toBeVisible();
  await expect(preview(page).getByRole('heading', { name: 'Атаки' })).toHaveCount(0);
  // #when
  const downloading = page.waitForEvent('download');
  await (await presetDownloadButton(page)).click();
  const parsed = parsePresetFile(readFileSync(await downloadPath(await downloading), 'utf8'));
  // #then
  const tabs = parsed.unwrap().templates[0]?.tabs;
  expect(tabs?.map((tab) => tab.title)).toEqual(['Основное', 'Бой']);
  expect(tabs?.[1]?.sections.map((section) => section.title)).toEqual(['Атаки']);
  // #when: "Персонаж", section 0 of "Основное", gets fewer columns than its rows have cells.
  await pick(item(page, 'Персонаж'));
  await form(page).getByRole('textbox', { name: builder.form.columns }).fill('1');
  const firstRow = preview(page).locator('[data-section-index="0"] [data-row-index="0"]').first();
  await expect(firstRow).toHaveCSS('box-shadow', /2px/);
  await preview(page).getByRole('tab', { name: 'Бой' }).click();
  // #then: "Атаки", section 0 of "Бой", carries no mark.
  await expect(preview(page).getByRole('heading', { name: 'Атаки' })).toBeVisible();
  await expect(firstRow).toBeVisible();
  await expect(firstRow).not.toHaveCSS('box-shadow', /2px/);
});

test('Settings in the window links to the builder in a new tab', async ({ page, context }) => {
  // #given
  await openWindowAndBackground(page, context);
  // #when
  await page.getByRole('tab', { name: copy.place.settings }).click();
  // #then
  const link = page.getByRole('link', { name: builder.settingsLink });
  await expect(link).toHaveAttribute('href', '/builder.html');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener');
  await expect(link).toHaveAccessibleDescription(builder.settingsHint);
});

test('the theme follows the switch and the browser keeps it', async ({ page }) => {
  // #given
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(PAGE);
  const toggle = page.getByRole('switch', { name: builder.lightTheme });
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'DARK');
  // #when
  await toggle.check();
  await page.reload();
  // #then
  await expect(page.getByRole('switch', { name: builder.lightTheme })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'LIGHT');
});
