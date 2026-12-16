import type { VersionedRecord } from '@/core/records';
import { expect, test } from '@playwright/test';
import type { BrowserContext, Locator, Page } from '@playwright/test';
import { z } from 'zod';
import type { JsonValue } from '@/core/json';
import { SYNC_CHANNEL } from '@/core/room-messages';
import { UI_CHANNEL } from '@/core/ui-messages';
import {
  ADD,
  afterSettling,
  connectionIdOf,
  deviceKeys,
  openClientBackground,
  openClientWindow,
  openGmClients,
  pcSheet,
  postRemote,
  record,
  sheetRecords,
  STORAGE_PREFIX,
  storedRecordSchema,
  watchCommands,
  type ClientParams,
  type RoomClient,
  type StoredRecord,
} from './support/room';

const NEW_VERSION = 'Вышла новая версия. Перезагрузите страницу.';
const ACTIONS = 'Удалить лист';
const DELETE = 'Удалить';
const UNNAMED = 'Без имени';
const SHEET_NAME = 'Имя листа';
const ADD_ENEMY = 'Добавить в «Противники»';
const SETTINGS = 'Настройки';
const GM_A: ClientParams = { client: 'a' };
const GM_B: ClientParams = { client: 'b' };
const PLAYER: ClientParams = { client: 'p', role: 'PLAYER', player: 'lisa', device: 'p' };
const INITIAL = { n: 0, a: '' };

const PRESET = {
  v: 4,
  templates: [
    {
      id: 'pc',
      title: 'Персонажи',
      repeat: { nameField: 'name' },
      tabs: [
        {
          sections: [
            {
              rows: [
                {
                  cells: [
                    { kind: 'text', text: 'Имя' },
                    { kind: 'field', type: 'text', id: 'name' },
                  ],
                },
              ],
            },
            {
              title: 'Сетка',
              columns: 3,
              rows: [
                {
                  cells: [
                    { kind: 'text', text: 'Сила' },
                    { kind: 'field', type: 'number', id: 'str' },
                    { kind: 'field', type: 'check', id: 'str_tired' },
                  ],
                },
                {
                  cells: [
                    { kind: 'text', text: 'Ловкость' },
                    { kind: 'field', type: 'number', id: 'dex' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'npc',
      title: 'NPC',
      visibility: 'gm',
      tabs: [
        {
          sections: [
            {
              title: 'Противники',
              repeat: { id: 'npc_name', nameField: 'npc_name' },
              rows: [
                {
                  cells: [
                    { kind: 'field', type: 'text', id: 'npc_name' },
                    { kind: 'text', text: 'Хиты' },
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
};

const RECORDS: StoredRecord[] = [
  ...pcSheet('brok', 'Брок', 0),
  ...pcSheet('liza', 'Лиза', 1),
  record('blk:brok', { str: 14 }),
];

const heardSchema = z.array(z.object({ from: z.string(), data: z.json() }));

declare global {
  interface Window {
    heardRemote: {
      from: string;
      data: JsonValue;
    }[];
    heardKeys: string[];
  }
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 600 });
});

test('a GM edit goes out as one commit and updates a field in place on the other GM client', async ({
  context,
}) => {
  // #given
  const [a, b] = await twoGms(context);
  await listenRemote(b.window);
  // #when
  await field(a.window, 'Ловкость').fill('12');
  await field(a.window, 'Ловкость').press('Enter');

  // #then
  const written: VersionedRecord = {
    k: 'blk:brok',
    d: { set: 'pc', order: 0, cells: { dex: [12, 2, a.connectionId] } },
    c: 2,
    a: a.connectionId,
    l: [1, 'seed'],
  };

  const assembled: VersionedRecord = {
    ...written,
    d: {
      set: 'pc',
      order: 0,
      cells: {
        name: ['Брок', 1, 'seed'],
        str: [14, 1, 'seed'],
        dex: [12, 2, a.connectionId],
      },
    },
  };

  await expect(field(b.window, 'Ловкость')).toHaveValue('12');
  expect({ heard: await heardRemote(b.window), stored: await stored(a.window, written.k) }).toEqual(
    {
      heard: [
        { from: a.connectionId, data: { v: 4, g: INITIAL, t: 'commit', records: [written] } },
      ],
      stored: assembled,
    },
  );
});

test('edits to different rows made at once stay on both GM clients and in storage', async ({
  context,
}) => {
  // #given
  const [a, b] = await twoGms(context);
  // #when
  await field(a.window, 'Сила').fill('16');
  await field(b.window, 'Ловкость').fill('9');
  await Promise.all([
    field(a.window, 'Сила').press('Enter'),
    field(b.window, 'Ловкость').press('Enter'),
  ]);

  // #then
  for (const client of [a, b]) {
    // oxlint-disable-next-line no-await-in-loop
    await expect(field(client.window, 'Сила')).toHaveValue('16');
    // oxlint-disable-next-line no-await-in-loop
    await expect(field(client.window, 'Ловкость')).toHaveValue('9');
  }

  expect([
    (await stored(a.window, 'blk:brok'))?.d,
    (await stored(b.window, 'blk:brok'))?.d,
  ]).toEqual([
    {
      set: 'pc',
      order: 0,
      cells: {
        name: ['Брок', 1, 'seed'],
        str: [16, 2, a.connectionId],
        dex: [9, 2, b.connectionId],
      },
    },
    {
      set: 'pc',
      order: 0,
      cells: {
        name: ['Брок', 1, 'seed'],
        str: [16, 2, a.connectionId],
        dex: [9, 2, b.connectionId],
      },
    },
  ]);
});

test('edits to two cells of one block made at once both survive on both GM clients', async ({
  context,
}) => {
  // #given
  const [a, b] = await twoGms(context);
  await watchCommands(a.window);
  await watchCommands(b.window);
  // #when: Tab saves and leaves the field, so it shows the record, not the text typed.
  await field(a.window, 'Сила').fill('16');
  await Promise.all([
    field(a.window, 'Сила').press('Tab'),
    b.window.getByRole('checkbox', { name: 'Сила' }).click(),
  ]);
  // Both backgrounds have saved their own edit.
  await afterSettling(a.window);
  await afterSettling(b.window);
  // #then
  await expect.poll(() => rowShown(a.window)).toEqual({ str: '16', tired: true });
  await expect.poll(() => rowShown(b.window)).toEqual({ str: '16', tired: true });
});

test('a sheet created, renamed and deleted on one GM client shows on the other', async ({
  context,
}) => {
  // #given
  const [a, b] = await twoGms(context);
  // #when: a sheet is created and named.
  await a.window.getByRole('button', { name: ADD }).click();
  await expect(b.window.getByRole('tab', { name: UNNAMED })).toBeVisible();
  await a.window.getByRole('textbox', { name: SHEET_NAME }).fill('Гимли');
  await a.window.getByRole('textbox', { name: SHEET_NAME }).press('Enter');
  // #then
  await expect(b.window.getByRole('tab')).toHaveText(['Брок', 'Лиза', 'Гимли', 'NPC', SETTINGS]);
  // #when: an NPC repeat block is added and named.
  await a.window.getByRole('tab', { name: 'NPC' }).click();
  await a.window.getByRole('button', { name: ADD_ENEMY }).click();
  await a.window.getByRole('textbox', { name: 'npc_name' }).fill('Гоблин');
  await a.window.getByRole('textbox', { name: 'npc_name' }).press('Enter');
  await b.window.getByRole('tab', { name: 'NPC' }).click();
  // #then
  await expect(b.window.getByRole('group', { name: 'Гоблин' })).toBeVisible();
  await expect(b.window.getByRole('textbox', { name: 'npc_name' })).toHaveValue('Гоблин');
  // #when: the character is deleted.
  await a.window.getByRole('tab', { name: 'Гимли' }).click();
  await deleteShownSheet(a.window);
  // #then
  await expect(b.window.getByRole('tab')).toHaveText(['Брок', 'Лиза', 'NPC', SETTINGS]);
});

test('a remote delete of the active sheet opens the first tab and closes its confirmation', async ({
  context,
}) => {
  // #given: B shows Лиза with the delete confirmation open.
  const [a, b] = await twoGms(context);
  await b.window.getByRole('tab', { name: 'Лиза' }).click();
  await b.window.getByRole('button', { name: ACTIONS }).click();
  await expect(confirmation(b.window)).toBeVisible();
  // #when
  await a.window.getByRole('tab', { name: 'Лиза' }).click();
  await deleteShownSheet(a.window);
  // #then
  await expect(b.window.getByRole('tab', { name: 'Брок', selected: true })).toBeVisible();
  await expect(b.window.getByRole('tab', { name: 'Лиза' })).toHaveCount(0);
  await expect(confirmation(b.window)).toHaveCount(0);
});

test('a focused field keeps its text through a remote change, and Esc shows the new value', async ({
  context,
}) => {
  // #given
  const [a, b] = await twoGms(context);
  await field(b.window, 'Сила').focus();
  // #when: the box in the same row proves the record arrived.
  await field(a.window, 'Сила').fill('20');
  await field(a.window, 'Сила').press('Enter');
  await a.window.getByRole('checkbox', { name: 'Сила' }).click();
  await expect(b.window.getByRole('checkbox', { name: 'Сила' })).toBeChecked();
  await expect(field(b.window, 'Сила')).toHaveValue('14');
  await field(b.window, 'Сила').press('Escape');
  // #then
  await expect(field(b.window, 'Сила')).toHaveValue('20');
});

test('a commit from a connection the party does not know is dropped', async ({ context }) => {
  // #given
  const [a, b] = await twoGms(context);
  // #when
  await postRemote(a.window, 'stranger', commit(sheet('stranger', 'Чужой')));
  await afterMarker(a, b);
  // #then
  await expect(b.window.getByRole('tab', { name: 'Чужой' })).toHaveCount(0);
});

test('a commit from a known player is dropped', async ({ context }) => {
  // #given
  const [a, b] = await twoGms(context);
  await openClientWindow(context, PLAYER);
  await openClientBackground(context, PLAYER);
  // #when
  await postRemote(a.window, connectionIdOf(PLAYER), commit(sheet('player', 'От игрока')));
  await afterMarker(a, b);
  // #then
  await expect(b.window.getByRole('tab', { name: 'От игрока' })).toHaveCount(0);
});

test('a commit of another generation is dropped', async ({ context }) => {
  // #given
  const [a, b] = await twoGms(context);
  // #when
  await postRemote(a.window, a.connectionId, commit(sheet('later', 'Позже'), { n: 1, a: 'x' }));
  await afterMarker(a, b);
  // #then
  await expect(b.window.getByRole('tab', { name: 'Позже' })).toHaveCount(0);
});

test('a message with a lower v is dropped and shows no banner', async ({ context }) => {
  // #given
  const [a, b] = await twoGms(context);
  // #when
  await postRemote(a.window, a.connectionId, { ...commit(sheet('old', 'Старый')), v: 0 });
  await afterMarker(a, b);
  // #then
  await expect(b.window.getByRole('tab', { name: 'Старый' })).toHaveCount(0);
  await expect(b.window.getByRole('status')).toHaveText('');
});

test('a message with a higher v is dropped and shows the new-version banner', async ({
  context,
}) => {
  // #given
  const [a, b] = await twoGms(context);
  // #when
  await postRemote(a.window, a.connectionId, { v: 5, t: 'commit', unread: 'a newer field' });
  // #then
  await expect(b.window.getByRole('status')).toHaveText(NEW_VERSION);
  await afterMarker(a, b);
  await expect(b.window.getByRole('status')).toHaveText(NEW_VERSION);
});

test('a player client merges a GM commit and persists nothing', async ({ context }) => {
  // #given
  const a = firstClient(await openGmClients(context, RECORDS, JSON.stringify(PRESET), GM_A));
  const playerWindow = await openClientWindow(context, PLAYER);
  await listenDeltaKeys(playerWindow);
  await openClientBackground(context, PLAYER);
  await expect(playerWindow.getByRole('tab', { name: 'Брок' })).toBeVisible();

  // #when
  await a.window.getByRole('button', { name: ADD }).click();
  // #then
  await expect.poll(() => heardKeys(playerWindow)).toContainEqual(expect.stringMatching(/^blk:/));
  expect(await deviceKeys(playerWindow, 'p')).toEqual([]);
});

function firstClient<T>(clients: readonly T[]): T {
  const client = clients[0];

  if (client === undefined) {
    throw new Error('the GM client did not open');
  }

  return client;
}

async function twoGms(context: BrowserContext): Promise<[RoomClient, RoomClient]> {
  const [a, b] = await openGmClients(context, RECORDS, JSON.stringify(PRESET), GM_A, GM_B);

  if (a === undefined || b === undefined) {
    throw new Error('the GM clients did not open');
  }

  await expect(a.window.getByRole('tab', { name: 'Брок', selected: true })).toBeVisible();
  await expect(b.window.getByRole('tab', { name: 'Брок', selected: true })).toBeVisible();

  return [a, b];
}

function field(page: Page, name: string): Locator {
  return page.getByRole('tabpanel').getByRole('textbox', { name, exact: true });
}

function confirmation(page: Page): Locator {
  return page.getByRole('group', { name: /^Удалить «/ });
}

async function deleteShownSheet(page: Page): Promise<void> {
  await page.getByRole('tabpanel').getByRole('button', { name: ACTIONS }).click();
  await confirmation(page).getByRole('button', { name: DELETE }).click();
}

// A sheet of the sheet set and its name, as a GM commits them.
function sheet(id: string, name: string): StoredRecord[] {
  return sheetRecords({ id, name, order: 5 });
}

type RawCommit = {
  v: number;
  g: {
    n: number;
    a: string;
  };
  t: string;
  records: StoredRecord[];
};

function commit(records: StoredRecord[], g = INITIAL): RawCommit {
  return { v: 4, g, t: 'commit', records };
}

// A valid commit from a known GM, after the message under test. Room messages are handled in
// arrival order, so once the marker shows, the message before it has been handled too.
async function afterMarker(from: RoomClient, to: RoomClient): Promise<void> {
  await postRemote(from.window, from.connectionId, commit(sheet('marker', 'Метка')));
  await expect(to.window.getByRole('tab', { name: 'Метка' })).toBeVisible();
}

async function stored(page: Page, key: string): Promise<StoredRecord | null> {
  const text = await page.evaluate(
    (storageKey) => localStorage.getItem(storageKey),
    `${STORAGE_PREFIX}${key}`,
  );

  return text === null ? null : storedRecordSchema.parse(JSON.parse(text));
}

async function rowShown(page: Page): Promise<{
  str: string;
  tired: boolean;
}> {
  return {
    str: await field(page, 'Сила').inputValue(),
    tired: await page.getByRole('checkbox', { name: 'Сила' }).isChecked(),
  };
}

async function listenRemote(page: Page): Promise<void> {
  await page.evaluate((channel) => {
    window.heardRemote = [];
    window.mockPlatform.broadcast.onMessage(channel, (event) => {
      window.heardRemote.push({ from: event.connectionId, data: event.data });
    });
  }, SYNC_CHANNEL);
}

async function heardRemote(page: Page): Promise<
  {
    from: string;
    data: JsonValue;
  }[]
> {
  return heardSchema.parse(await page.evaluate(() => window.heardRemote));
}

async function listenDeltaKeys(page: Page): Promise<void> {
  await page.evaluate((channel) => {
    window.heardKeys = [];
    window.mockPlatform.broadcast.onMessage(channel, (event) => {
      const message = Object(event.data);

      if (message.t === 'delta' && Array.isArray(message.records)) {
        for (const one of message.records) {
          window.heardKeys.push(String(Object(one).k));
        }
      }
    });
  }, UI_CHANNEL);
}

async function heardKeys(page: Page): Promise<string[]> {
  return page.evaluate(() => window.heardKeys);
}
