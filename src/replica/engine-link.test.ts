import { describe, expect, test } from 'bun:test';
import { encodePreset, type Preset } from '@/core/preset';
import {
  blockDataSchema,
  cellValues,
  recordSchema,
  type FieldValues,
  type VersionedRecord,
} from '@/core/records';
import { SYNC_CHANNEL } from '@/core/room-messages';
import type { Timing } from '@/core/timing';
import type { WireCommand } from '@/core/ui-messages';
import type { ContextMenuIconFilter, PlayerRole } from '@/platform/ports';
import {
  createRoomRig,
  pause,
  rejection,
  send,
  shown,
  storedRecord,
  type RigClient,
  type RigRoom,
  waitUntil,
} from '../../tests/support/room-rig';

const GHOST = 'ghost-gm';
const LINK_ITEM = 'app.muster-roll/link-sheet';
const UNLINK_ITEM = 'app.muster-roll/unlink-sheet';
const OPEN_ITEM = 'app.muster-roll/open-sheet';
const UNLINK_FAILED = 'Не удалось отвязать лист. Попробуйте ещё раз.';

const MENU_COPY = {
  linkSheet: 'Привязать лист…',
  unlinkSheet: 'Отвязать лист',
  openSheet: 'Открыть лист',
  unlinkFailed: UNLINK_FAILED,
};

// "pc" links whole sheets and has a repeat section a token cannot link to. "npc" links only its
// repeat blocks.
const PRESET: Preset = {
  v: 4,
  templates: [
    {
      id: 'pc',

      title: 'Персонажи',
      repeat: { nameField: 'name' },

      tabs: [
        {
          title: 'Основное',
          sections: [
            {
              rows: [
                {
                  cells: [
                    { kind: 'field', type: 'text', id: 'name' },
                    { kind: 'token', id: 'token' },
                  ],
                },
                { cells: [{ kind: 'field', type: 'number', id: 'str' }] },
              ],
            },
            {
              repeat: { id: 'item', nameField: 'item' },
              rows: [{ cells: [{ kind: 'field', type: 'text', id: 'item' }] }],
            },
          ],
        },
        {
          title: 'Задания',
          repeat: { id: 'quest', nameField: 'quest' },
          sections: [
            {
              rows: [
                {
                  cells: [
                    { kind: 'field', type: 'text', id: 'quest' },
                    { kind: 'token', id: 'visible_token' },
                  ],
                },
              ],
            },
            {
              visibility: 'gm',
              rows: [
                {
                  cells: [
                    { kind: 'field', type: 'text', id: 'secret' },
                    { kind: 'token', id: 'secret_token' },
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
              repeat: { id: 'mob', nameField: 'mob' },

              rows: [
                {
                  cells: [
                    { kind: 'field', type: 'text', id: 'mob' },
                    { kind: 'field', type: 'number', id: 'hp' },
                    { kind: 'token', id: 'token' },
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

const PRESET_RECORD: VersionedRecord = { k: 'preset', d: encodePreset(PRESET), c: 1, a: 'seed' };

// "Брок" is live and "Лиза" was deleted. The NPC "Скелет" is a live repeat block, "gone" a removed
// one, and "Меч" a live repeat block of a section no token links to.
const BASE: readonly VersionedRecord[] = [
  PRESET_RECORD,
  { k: 'blk:brok', d: { set: 'pc', order: 0, cells: {} }, c: 1, a: 'seed', l: [1, 'seed'] },
  {
    k: 'blk:brok',
    d: { order: 0, cells: { name: ['Брок', 1, 'seed'] } },
    c: 1,
    a: 'seed',
    l: [1, 'seed'],
  },
  {
    k: 'blk:brok:item:sword',
    d: { order: 0, cells: { item: ['Меч', 1, 'seed'] } },
    c: 1,
    a: 'seed',
    l: [1, 'seed'],
  },
  {
    k: 'blk:brok:quest:q1',
    d: {
      order: 0,
      cells: { quest: ['Найти меч', 1, 'seed'], secret: ['Лич', 1, 'seed'] },
    },
    c: 1,
    a: 'seed',
    l: [1, 'seed'],
  },
  { k: 'blk:liza', d: null, c: 2, a: 'seed', l: [1, 'seed'] },
  {
    k: 'blk:npc:mob:sk1',
    d: { order: 0, cells: { mob: ['Скелет', 1, 'seed'], hp: [7, 1, 'seed'] } },
    c: 1,
    a: 'seed',
    l: [1, 'seed'],
  },
  { k: 'blk:npc:mob:gone', d: null, c: 2, a: 'seed', l: [1, 'seed'] },
];

// A field edit, which changes no menu filter.
const FIELD_EDIT: WireCommand = {
  type: 'field-patch',
  sheetId: 'brok',
  target: { kind: 'row', rowId: 'str' },
  fieldId: 'str',
  value: 3,
};

// "Привязать лист…" for any token of the character layer.
const LINK_ANY: ContextMenuIconFilter = {
  max: 1,
  roles: ['GM'],
  every: [{ key: 'layer', value: 'CHARACTER' }],
};

type Client = RigClient;

type Room = RigRoom;

type ClientOptions = {
  // Port calls that fail from the start, before the first catch-up creates the menu.
  failMenuCalls?: ('create' | 'remove')[];
  role?: PlayerRole;
  seeded?: readonly VersionedRecord[];
  timing?: Partial<Timing>;
};

// One menu item as Owlbear gets it: its id, and each icon's label and filter.
type OwlbearMenuItem = {
  id: string;
  icons: {
    label: string;
    filter: ContextMenuIconFilter | null;
  }[];
};

const roomRig = createRoomRig({ seeded: BASE });

describe('link-set', () => {
  test('writes link:{tokenId} with the sheet id at c: 1 by this connection, saved and sent', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await startClient(room, 'gm-a');
    // #when
    send(client, {
      type: 'link-set',
      tokenId: 't1',
      sheetId: 'brok',
      cellId: 'token',
    });
    await waitUntil(() => committed(room, 'gm-a').length === 1);

    // #then
    const expected: VersionedRecord = {
      k: 'link:t1',
      d: { s: 'brok', c: 'token' },
      c: 1,
      a: 'gm-a',
    };

    expect({
      shown: shown(client, 'link:t1'),
      stored: storedRecord(client, 'link:t1'),
      sent: committed(room, 'gm-a'),
    }).toEqual({ shown: expected, stored: expected, sent: [expected] });
  });
  test('keeps two tokens linked to one sheet, and a token picked again holds only the new sheet', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 3, a: 'seed' }],
    });

    // #when
    send(client, { type: 'link-set', tokenId: 't2', sheetId: 'brok', cellId: 'token' });
    send(client, {
      type: 'link-set',
      tokenId: 't1',
      sheetId: 'npc',
      path: ['mob', 'sk1'],
      cellId: 'token',
    });
    await waitUntil(() => shown(client, 'link:t1')?.c === 4);
    await waitUntil(() => shown(client, 'link:t2') !== undefined);
    // #then
    expect([shown(client, 'link:t1'), shown(client, 'link:t2')]).toEqual([
      {
        k: 'link:t1',
        d: { s: 'npc', path: ['mob', 'sk1'], c: 'token' },
        c: 4,
        a: 'gm-a',
      },
      { k: 'link:t2', d: { s: 'brok', c: 'token' }, c: 1, a: 'gm-a' },
    ]);
  });
  test('writes a link to a repeat block of a linkable section with the sheet and instance ids', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await startClient(room, 'gm-a');
    // #when
    send(client, {
      type: 'link-set',
      tokenId: 't1',
      sheetId: 'npc',
      path: ['mob', 'sk1'],
      cellId: 'token',
    });
    await waitUntil(() => committed(room, 'gm-a').length === 1);

    // #then
    const expected: VersionedRecord = {
      k: 'link:t1',
      d: { s: 'npc', path: ['mob', 'sk1'], c: 'token' },
      c: 1,
      a: 'gm-a',
    };

    expect({ stored: storedRecord(client, 'link:t1'), sent: committed(room, 'gm-a') }).toEqual({
      stored: expected,
      sent: [expected],
    });
  });
  test('refuses a root link to a token cell that exists only in a repeat tab', async () => {
    // #given
    const preset: Preset = {
      v: 4,
      templates: [
        {
          id: 'literal',
          title: 'Обычный',
          tabs: [{ sections: [{ rows: [{ cells: [{ kind: 'token', id: 'root' }] }] }] }],
        },
        {
          id: 'repeat_only',
          title: 'Повторы',
          tabs: [
            {
              repeat: { id: 'member', nameField: 'name' },
              sections: [
                {
                  rows: [
                    {
                      cells: [
                        { kind: 'field', type: 'text', id: 'name' },
                        { kind: 'token', id: 'token' },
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

    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [
        ...BASE,
        { k: 'preset', d: encodePreset(preset), c: 2, a: 'seed' },
        {
          k: 'blk:repeat_only:member:one',
          d: { order: 0, cells: { name: ['One', 1, 'seed'] } },
          c: 1,
          a: 'seed',
          l: [1, 'seed'],
        },
      ],
    });

    // #when
    const id = send(client, {
      type: 'link-set',
      tokenId: 't1',
      sheetId: 'repeat_only',
      cellId: 'token',
    });

    send(client, { type: 'link-set', tokenId: 't2', sheetId: 'literal', cellId: 'root' });
    send(client, {
      type: 'link-set',
      tokenId: 't3',
      sheetId: 'repeat_only',
      path: ['member', 'one'],
      cellId: 'token',
    });
    await waitUntil(
      () =>
        (rejection(client, id) !== undefined || shown(client, 'link:t1') !== undefined) &&
        shown(client, 'link:t2') !== undefined &&
        shown(client, 'link:t3') !== undefined,
    );

    // #then
    expect({
      reason: rejection(client, id),
      repeatLink: storedRecord(client, 'link:t1'),
      rootLink: storedRecord(client, 'link:t2'),
      scopedRepeatLink: storedRecord(client, 'link:t3'),
    }).toEqual({
      reason: 'not-linkable',
      repeatLink: null,
      rootLink: { k: 'link:t2', d: { s: 'literal', c: 'root' }, c: 1, a: 'gm-a' },
      scopedRepeatLink: {
        k: 'link:t3',
        d: { s: 'repeat_only', path: ['member', 'one'], c: 'token' },
        c: 1,
        a: 'gm-a',
      },
    });
  });

  for (const [sheetId, path, reason] of [
    ['liza', undefined, 'deleted-sheet'],
    ['nobody', undefined, 'unknown-sheet'],
    ['bad:id', undefined, 'invalid-sheet-id'],
    // AD-19: "npc" has no `tokens`, and the section of "Меч" has none either.
    ['npc', undefined, 'not-linkable'],
    ['brok', ['item', 'sword'], 'not-linkable'],
    ['npc', ['mob', 'gone'], 'unknown-instance'],
    ['npc', ['mob', 'nobody'], 'unknown-instance'],
    ['npc', ['mob', 'a:b'], 'invalid-instance-id'],
  ] as const) {
    test(`refuses a link to "${sheetId}" path ${JSON.stringify(path)} with "${reason}" and writes nothing`, async () => {
      // #given
      const room = roomRig.openRoom();
      const client = await startClient(room, 'gm-a');

      // #when
      const command: Extract<WireCommand, { type: 'link-set' }> = {
        type: 'link-set',
        tokenId: 't1',
        sheetId,
        cellId: 'token',
      };

      if (path !== undefined) {
        command.path = [...path];
      }

      const id = send(client, command);

      await waitUntil(() => rejection(client, id) !== undefined);
      // #then
      expect({
        reason: rejection(client, id),
        shown: shown(client, 'link:t1'),
        stored: storedRecord(client, 'link:t1'),
      }).toEqual({ reason, shown: undefined, stored: null });
    });
  }

  test('refuses a token id a link key cannot hold', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await startClient(room, 'gm-a');

    // #when
    const id = send(client, {
      type: 'link-set',
      tokenId: 'a:b',
      sheetId: 'brok',
      cellId: 'token',
    });

    await waitUntil(() => rejection(client, id) !== undefined);
    // #then
    expect(rejection(client, id)).toBe('invalid-token-id');
  });
  test('refuses a player', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await startClient(room, 'player-a', { role: 'PLAYER', seeded: [] });

    // #when
    const id = send(client, {
      type: 'link-set',
      tokenId: 't1',
      sheetId: 'brok',
      cellId: 'token',
    });

    await waitUntil(() => rejection(client, id) !== undefined);
    // #then
    expect(rejection(client, id)).toBe('not-allowed');
  });
});

describe('link-clear', () => {
  test('tombstones the link and keeps the sheet', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 2, a: 'seed' }],
    });

    // #when
    send(client, { type: 'link-clear', tokenId: 't1' });
    await waitUntil(() => shown(client, 'link:t1')?.d === null);
    // #then
    expect({
      link: storedRecord(client, 'link:t1'),
      sheet: storedRecord(client, 'blk:brok'),
    }).toEqual({
      link: { k: 'link:t1', d: null, c: 3, a: 'gm-a' },
      sheet: {
        k: 'blk:brok',
        d: { set: 'pc', order: 0, cells: { name: ['Брок', 1, 'seed'] } },
        c: 1,
        a: 'seed',
        l: [1, 'seed'],
      },
    });
  });
  test('refuses a token with no link', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: null, c: 2, a: 'seed' }],
    });

    // #when
    const id = send(client, { type: 'link-clear', tokenId: 't1' });
    await waitUntil(() => rejection(client, id) !== undefined);
    // #then
    expect({ reason: rejection(client, id), stored: storedRecord(client, 'link:t1')?.c }).toEqual({
      reason: 'unknown-link',
      stored: 2,
    });
  });
});

describe('a repeat block removal', () => {
  test('tombstones the links to the repeat block in the same commit, and keeps other links', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [
        ...BASE,
        {
          k: 'link:t1',
          d: { s: 'npc', path: ['mob', 'sk1'], c: 'token' },
          c: 2,
          a: 'seed',
        },
        {
          k: 'link:t2',
          d: { s: 'npc', path: ['mob', 'sk1'], c: 'token' },
          c: 1,
          a: 'seed',
        },
        { k: 'link:t3', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' },
      ],
    });

    // #when
    send(client, {
      type: 'repeat-block-delete',
      sheetId: 'npc',
      sectionId: 'mob',
      instanceId: 'sk1',
    });
    await waitUntil(() => commits(room, 'gm-a').length === 1);
    // #then
    expect({
      sent: commits(room, 'gm-a'),
      kept: storedRecord(client, 'link:t3'),
      menu: menuOf(client).map((item) => item.id),
    }).toEqual({
      sent: [
        [
          { k: 'blk:npc:mob:sk1', d: null, c: 2, a: 'gm-a', l: [1, 'seed'] },
          { k: 'link:t1', d: null, c: 3, a: 'gm-a' },
          { k: 'link:t2', d: null, c: 2, a: 'gm-a' },
        ],
      ],
      kept: { k: 'link:t3', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' },
      menu: [LINK_ITEM, OPEN_ITEM, UNLINK_ITEM],
    });
  });
});

describe('a nested repeat block duplicate', () => {
  test('keeps an edited nested source independent when its duplicate receives its first edit', async () => {
    // #given
    const nestedPreset: Preset = {
      v: 4,
      templates: [
        {
          id: 'encounter',
          title: 'Encounter',
          tabs: [
            {
              repeat: { id: 'npc', nameField: 'npc_name' },
              sections: [
                {
                  rows: [
                    {
                      cells: [
                        { kind: 'field', type: 'text', id: 'npc_name' },
                        { kind: 'field', type: 'number', id: 'hp' },
                        { kind: 'token', id: 'npc_token' },
                      ],
                    },
                  ],
                },
                {
                  repeat: { id: 'attack', nameField: 'attack_name' },
                  rows: [
                    {
                      cells: [
                        { kind: 'field', type: 'text', id: 'attack_name' },
                        { kind: 'field', type: 'number', id: 'damage' },
                        { kind: 'token', id: 'attack_token' },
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

    const seeded: VersionedRecord[] = [
      { k: 'preset', d: encodePreset(nestedPreset), c: 1, a: 'seed' },
      {
        k: 'blk:encounter',
        d: { order: 0, cells: {} },
        c: 1,
        a: 'seed',
        l: [1, 'seed'],
      },
      {
        k: 'blk:encounter:npc:n1',
        d: {
          order: 0,
          cells: { npc_name: ['Goblin 1', 1, 'seed'], hp: [7, 1, 'seed'] },
        },
        c: 1,
        a: 'seed',
        l: [1, 'seed'],
      },
      {
        k: 'blk:encounter:npc:n1:attack:a1',
        d: {
          order: 0,
          cells: { attack_name: ['Claw', 1, 'seed'], damage: [3, 1, 'seed'] },
        },
        c: 1,
        a: 'seed',
        l: [1, 'seed'],
      },
      {
        k: 'link:npc-source',
        d: { s: 'encounter', path: ['npc', 'n1'], c: 'npc_token' },
        c: 1,
        a: 'seed',
      },
      {
        k: 'link:attack-source',
        d: {
          s: 'encounter',
          path: ['npc', 'n1', 'attack', 'a1'],
          c: 'attack_token',
        },
        c: 1,
        a: 'seed',
      },
    ];

    const nestedRig = createRoomRig({ seeded });
    const room = nestedRig.openRoom();

    const client = await nestedRig.startClient(room, 'gm-a', {
      engine: { menuCopy: MENU_COPY },
    });

    // #when
    send(client, {
      type: 'field-patch',
      sheetId: 'encounter',
      target: {
        kind: 'rep',
        sectionId: 'attack',
        instanceId: 'a1',
        path: ['npc', 'n1', 'attack', 'a1'],
      },
      fieldId: 'attack_name',
      value: 'Rake',
    });
    await waitUntil(
      () => valuesOf(shown(client, 'blk:encounter:npc:n1:attack:a1')).attack_name === 'Rake',
    );

    send(client, {
      type: 'repeat-block-duplicate',
      sheetId: 'encounter',
      sectionId: 'npc',
      instanceId: 'n1',
      count: 1,
    });

    await waitUntil(() =>
      [...client.store.$records.get().keys()].some(
        (key) =>
          key.startsWith('blk:encounter:npc:') &&
          key.split(':').length === 4 &&
          key !== 'blk:encounter:npc:n1',
      ),
    );

    const records = client.store.$records.get();

    const duplicate = [...records.values()].find(
      (record) =>
        record.k.startsWith('blk:encounter:npc:') &&
        record.k.split(':').length === 4 &&
        record.k !== 'blk:encounter:npc:n1',
    );

    const duplicateId = duplicate?.k.split(':').at(-1) ?? '';

    const duplicateChildren = [...records.values()]
      .filter((record) => record.k.startsWith(`blk:encounter:npc:${duplicateId}:attack:`))
      .toSorted((first, second) => {
        const firstOrder = blockDataSchema.safeParse(first.d).data?.order ?? 0;
        const secondOrder = blockDataSchema.safeParse(second.d).data?.order ?? 0;

        return firstOrder - secondOrder || first.k.localeCompare(second.k);
      });

    const beforeMutation = duplicateChildren.map((record) => ({
      scope: record.k.split(':').at(-2),
      order: blockDataSchema.parse(record.d).order,
      values: valuesOf(record),
    }));

    const duplicateChild = duplicateChildren[0];

    if (duplicateChild === undefined) {
      throw new Error('the duplicated nested attack was not created');
    }

    const duplicateChildId = duplicateChild.k.split(':').at(-1) ?? '';

    const target = {
      kind: 'rep',
      sectionId: 'attack',
      instanceId: duplicateChildId,
      path: ['npc', duplicateId, 'attack', duplicateChildId],
    } as const;

    const commitsBeforeCopyEdit = commits(room, 'gm-a').length;

    send(client, {
      type: 'field-patch',
      sheetId: 'encounter',
      target,
      fieldId: 'attack_name',
      value: 'Bite',
    });
    await waitUntil(() => commits(room, 'gm-a').length > commitsBeforeCopyEdit);
    const afterMutation = client.store.$records.get();

    // #then
    expect({
      beforeMutation,
      source: {
        npc: valuesOf(afterMutation.get('blk:encounter:npc:n1')),
        attack: valuesOf(afterMutation.get('blk:encounter:npc:n1:attack:a1')),
      },
      duplicate: {
        npc: valuesOf(afterMutation.get(duplicate?.k ?? '')),
        child: valuesOf(afterMutation.get(duplicateChild.k)),
      },
      links: [...afterMutation.values()]
        .flatMap((record) => (record.k.startsWith('link:') && record.d !== null ? [record.d] : []))
        .toSorted((first, second) => JSON.stringify(first).localeCompare(JSON.stringify(second))),
    }).toEqual({
      beforeMutation: [{ scope: 'attack', order: 0, values: { attack_name: 'Rake', damage: 3 } }],
      source: {
        npc: { npc_name: 'Goblin 1', hp: 7 },
        attack: { attack_name: 'Rake', damage: 3 },
      },
      duplicate: {
        npc: { npc_name: 'Goblin 2', hp: 7 },
        child: { attack_name: 'Bite', damage: 3 },
      },
      links: [
        { s: 'encounter', path: ['npc', 'n1', 'attack', 'a1'], c: 'attack_token' },
        { s: 'encounter', path: ['npc', 'n1'], c: 'npc_token' },
      ],
    });
  });
});

describe('token menu', () => {
  test('a player press on a GM-only source-section token in a visible repeat tab opens nothing while a visible token opens', async () => {
    // #given
    const room = roomRig.openRoom();
    await startClient(room, 'gm-a', {
      seeded: [
        ...BASE,
        {
          k: 'link:t-visible',
          d: { s: 'brok', path: ['quest', 'q1'], c: 'visible_token' },
          c: 1,
          a: 'seed',
        },
        {
          k: 'link:t-secret',
          d: { s: 'brok', path: ['quest', 'q1'], c: 'secret_token' },
          c: 1,
          a: 'seed',
        },
      ],
    });
    const player = await startClient(room, 'player-a', { role: 'PLAYER', seeded: [] });
    await waitUntil(() => itemOf(player, OPEN_ITEM) !== undefined);
    // #when
    player.platform.clickContextMenuItem(OPEN_ITEM, ['t-secret']);
    await pause(20);
    player.platform.clickContextMenuItem(OPEN_ITEM, ['t-visible']);
    await waitUntil(() => player.store.$openRequest.get() !== null);
    const request = player.store.$openRequest.get();
    // #then
    expect({
      actionOpens: player.platform.actionOpens(),
      target:
        request === null
          ? null
          : { sheetId: request.sheetId, path: request.path, cellId: request.cellId },
    }).toEqual({
      actionOpens: 1,
      target: { sheetId: 'brok', path: ['quest', 'q1'], cellId: 'visible_token' },
    });
  });
  test('a GM press on a GM-only source-section token in a visible repeat tab opens it', async () => {
    // #given

    const room = roomRig.openRoom();

    const gm = await startClient(room, 'gm-a', {
      seeded: [
        ...BASE,
        {
          k: 'link:t-secret',
          d: { s: 'brok', path: ['quest', 'q1'], c: 'secret_token' },
          c: 1,
          a: 'seed',
        },
      ],
    });

    await waitUntil(() => itemOf(gm, OPEN_ITEM) !== undefined);
    // #when
    gm.platform.clickContextMenuItem(OPEN_ITEM, ['t-secret']);
    await waitUntil(() => gm.store.$openRequest.get() !== null);
    const request = gm.store.$openRequest.get();
    // #then
    expect({
      actionOpens: gm.platform.actionOpens(),
      target:
        request === null
          ? null
          : { sheetId: request.sheetId, path: request.path, cellId: request.cellId },
    }).toEqual({
      actionOpens: 1,
      target: { sheetId: 'brok', path: ['quest', 'q1'], cellId: 'secret_token' },
    });
  });
  test('gives a GM with no link only "Привязать лист…", for one token of the character layer', async () => {
    // #given
    const room = roomRig.openRoom();
    // #when
    const client = await startClient(room, 'gm-a');
    // #then
    expect(menuOf(client)).toEqual([
      { id: LINK_ITEM, icons: [{ label: 'Привязать лист…', filter: LINK_ANY }] },
    ]);
  });
  test('keeps a linked token out of "Привязать лист…" and shows "Открыть лист" and "Отвязать лист" only on it', async () => {
    // #given
    const room = roomRig.openRoom();

    // #when
    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
    });

    // #then
    expect(menuOf(client)).toEqual([
      {
        id: LINK_ITEM,
        icons: [
          {
            label: 'Привязать лист…',
            filter: {
              max: 1,
              roles: ['GM'],
              every: [
                { key: 'layer', value: 'CHARACTER' },
                { key: 'id', value: 't1', operator: '!=' },
              ],
            },
          },
        ],
      },
      {
        id: OPEN_ITEM,
        icons: [
          {
            label: 'Открыть лист',
            filter: {
              max: 1,
              roles: ['GM'],
              every: [{ key: 'layer', value: 'CHARACTER' }],
              some: [{ key: 'id', value: 't1' }],
            },
          },
          {
            label: 'Открыть лист',
            filter: {
              max: 1,
              roles: ['PLAYER'],
              every: [{ key: 'layer', value: 'CHARACTER' }],
              some: [{ key: 'id', value: 't1' }],
            },
          },
        ],
      },
      {
        id: UNLINK_ITEM,
        icons: [
          {
            label: 'Отвязать лист',
            filter: {
              max: 1,
              roles: ['GM'],
              every: [{ key: 'layer', value: 'CHARACTER' }],
              some: [{ key: 'id', value: 't1' }],
            },
          },
        ],
      },
    ]);
  });
  test('treats a link to a deleted sheet as no link', async () => {
    // #given
    const room = roomRig.openRoom();

    // #when
    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'liza', c: 'token' }, c: 1, a: 'seed' }],
    });

    // #then
    expect(menuOf(client)).toEqual([
      { id: LINK_ITEM, icons: [{ label: 'Привязать лист…', filter: LINK_ANY }] },
    ]);
  });
  test('re-creates every item when a link is written', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await startClient(room, 'gm-a');
    const before = client.platform.contextMenuCalls().length;
    // #when
    send(client, {
      type: 'link-set',
      tokenId: 't1',
      sheetId: 'npc',
      path: ['mob', 'sk1'],
      cellId: 'token',
    });
    await waitUntil(() => client.platform.contextMenuCalls().length === before + 3);
    // #then
    expect(client.platform.contextMenuCalls().slice(before)).toEqual([
      { kind: 'create', id: LINK_ITEM },
      { kind: 'create', id: OPEN_ITEM },
      { kind: 'create', id: UNLINK_ITEM },
    ]);
  });
  test('re-creates nothing for a change that leaves the filters as they were', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
    });

    const before = client.platform.contextMenuCalls();
    // #when: a rename, which is a field edit of the name field, and another field edit.
    send(client, {
      type: 'field-patch',
      sheetId: 'brok',
      target: { kind: 'row', rowId: 'name' },
      fieldId: 'name',
      value: 'Брок 2',
    });
    send(client, {
      type: 'field-patch',
      sheetId: 'brok',
      target: { kind: 'row', rowId: 'str' },
      fieldId: 'str',
      value: 3,
    });
    await waitUntil(() => shown(client, 'blk:brok') !== undefined);
    // #then
    expect(client.platform.contextMenuCalls()).toEqual(before);
  });
  test('removes "Отвязать лист" and frees the token when the linked sheet is deleted', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
    });

    // #when
    send(client, { type: 'sheet-delete', sheetId: 'brok' });
    await waitUntil(() => client.platform.contextMenuItems().length === 1);
    // #then
    expect({ link: storedRecord(client, 'link:t1')?.d, menu: menuOf(client) }).toEqual({
      link: null,
      menu: [{ id: LINK_ITEM, icons: [{ label: 'Привязать лист…', filter: LINK_ANY }] }],
    });
  });
  test('follows a link another GM client commits', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await startClient(room, 'gm-a');
    const other = await startClient(room, 'gm-b');
    // #when
    send(other, { type: 'link-set', tokenId: 't9', sheetId: 'brok', cellId: 'token' });
    await waitUntil(() => menuOf(client).length === 3);
    // #then
    expect(menuOf(client).map((item) => item.icons[0]?.filter)).toEqual([
      {
        max: 1,
        roles: ['GM'],
        every: [
          { key: 'layer', value: 'CHARACTER' },
          { key: 'id', value: 't9', operator: '!=' },
        ],
      },
      {
        max: 1,
        roles: ['GM'],
        every: [{ key: 'layer', value: 'CHARACTER' }],
        some: [{ key: 'id', value: 't9' }],
      },
      {
        max: 1,
        roles: ['GM'],
        every: [{ key: 'layer', value: 'CHARACTER' }],
        some: [{ key: 'id', value: 't9' }],
      },
    ]);
  });
  test('gives a player with no link no item', async () => {
    // #given
    const room = roomRig.openRoom();
    // #when
    const client = await startClient(room, 'player-a', { role: 'PLAYER', seeded: [] });
    // #then
    expect(client.platform.contextMenuCalls()).toEqual([]);
  });
  test('removes the GM items when the GM becomes a player, and keeps "Открыть лист"', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
    });

    await waitUntil(() => menuOf(client).length === 3);
    // #when
    client.platform.setRole('PLAYER');
    await waitUntil(() => client.platform.contextMenuItems().length === 1);
    // #then
    expect({
      calls: client.platform.contextMenuCalls().slice(-2),
      menu: menuOf(client).map((item) => item.id),
    }).toEqual({
      calls: [
        { kind: 'remove', id: LINK_ITEM },
        { kind: 'remove', id: UNLINK_ITEM },
      ],
      menu: [OPEN_ITEM],
    });
  });
  test('removes GM items during catch-up after the GM becomes a player', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
      timing: { catchUpTimeoutMs: 300 },
    });

    await waitUntil(() => menuOf(client).length === 3);
    room.join(GHOST, 'GM');
    // #when
    client.platform.setRole('PLAYER');
    await waitUntil(
      () =>
        client.store.$sync.get().role === 'PLAYER' &&
        client.store.$sync.get().state === 'catching-up',
    );
    // #then
    expect(menuOf(client).map((item) => item.id)).toEqual([OPEN_ITEM]);
  });
  test('makes no item before the first catch-up ends, and makes them when it ends', async () => {
    // #given: a GM in the party that never answers holds the catch-up open.
    const room = roomRig.openRoom();
    room.join(GHOST, 'GM');
    const client = await startClient(room, 'gm-a', { timing: { catchUpTimeoutMs: 300 } });
    // A queued intent tells the windows of the pending view, during catch-up.
    send(client, { type: 'sheet-create', sheetId: 'kira', set: 'pc' });
    await waitUntil(() => shown(client, 'blk:kira') !== undefined);
    const during = client.platform.contextMenuCalls();
    // #when
    await waitUntil(() => client.store.$sync.get().state === 'live');
    // #then
    expect({ during, after: menuOf(client).map((item) => item.id) }).toEqual({
      during: [],
      after: [LINK_ITEM],
    });
  });
  test('"Привязать лист…" opens the link picker for the token, anchored to the pressed entry', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await startClient(room, 'gm-a');
    // #when
    client.platform.clickContextMenuItem(LINK_ITEM, ['tok-7']);
    // #then
    expect(client.platform.openedPopovers()).toEqual([
      {
        id: 'app.muster-roll/link-picker',
        url: '/picker.html?token=tok-7',
        width: 280,
        height: 360,
        anchorElementId: 'mock-context-menu-element',
      },
    ]);
  });
  test('"Отвязать лист" tombstones the token\'s link', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
    });

    // #when
    client.platform.clickContextMenuItem(UNLINK_ITEM, ['t1']);
    await waitUntil(() => committed(room, 'gm-a').length === 1);
    // #then
    expect({ link: storedRecord(client, 'link:t1'), sent: committed(room, 'gm-a') }).toEqual({
      link: { k: 'link:t1', d: null, c: 2, a: 'gm-a' },
      sent: [{ k: 'link:t1', d: null, c: 2, a: 'gm-a' }],
    });
  });
  test('an engine-made menu command sends no command-done to windows', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
    });

    // #when
    client.platform.clickContextMenuItem(UNLINK_ITEM, ['t1']);
    await waitUntil(() => committed(room, 'gm-a').length === 1);
    await pause(20);
    // #then
    expect(client.local.filter((message) => Object(message).t === 'command-done').length).toBe(0);
  });
  test('shows a notification when the engine refuses "Отвязать лист"', async () => {
    // #given: Owlbear would not show the item on t2, which has no link, but a press can race one.
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
    });

    await waitUntil(() => menuOf(client).length === 3);
    // #when
    client.platform.clickContextMenuItem(UNLINK_ITEM, ['t2']);
    await waitUntil(() => client.platform.shownNotifications().length === 1);
    // #then
    expect(client.platform.shownNotifications()).toEqual([UNLINK_FAILED]);
  });
  test('creates an item again on the next change after its create failed', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await startClient(room, 'gm-a', { failMenuCalls: ['create'] });
    await pause(20);
    const failed = menuOf(client).length;
    // #when: a field edit changes no filter, but the item is owed.
    send(client, FIELD_EDIT);
    await waitUntil(() => menuOf(client).length === 1);
    // #then
    expect({ failed, menu: menuOf(client) }).toEqual({
      failed: 0,
      menu: [{ id: LINK_ITEM, icons: [{ label: 'Привязать лист…', filter: LINK_ANY }] }],
    });
  });
  test('an unchanged remote record does not retry a failed menu update', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await startClient(room, 'gm-a', { failMenuCalls: ['create'] });
    await pause(20);
    room.join(GHOST, 'GM');
    // #when
    room.room.postRemote(
      SYNC_CHANNEL,
      { v: 4, g: { n: 0, a: '' }, t: 'commit', records: [PRESET_RECORD] },
      GHOST,
    );
    await pause(30);
    // #then
    expect(menuOf(client)).toEqual([]);
  });
  test('removes an item again on the next change after its remove failed', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
    });

    await waitUntil(() => menuOf(client).length === 3);
    client.platform.failNextContextMenuCalls(['remove']);
    send(client, { type: 'link-clear', tokenId: 't1' });
    await waitUntil(() => itemOf(client, LINK_ITEM)?.icons[0]?.filter?.every?.length === 1);
    await pause(20);

    const failed = menuOf(client)
      .map((item) => item.id)
      .toSorted();

    // #when
    send(client, FIELD_EDIT);
    await waitUntil(() => menuOf(client).length === 1);
    // #then
    expect({ failed, after: menuOf(client).map((item) => item.id) }).toEqual({
      failed: [LINK_ITEM, OPEN_ITEM],
      after: [LINK_ITEM],
    });
  });
  test('stop() takes every item back out of Owlbear', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
    });

    await waitUntil(() => menuOf(client).length === 3);
    // #when
    client.stop();
    await waitUntil(() => menuOf(client).length === 0);
    // #then
    expect(client.platform.contextMenuCalls().slice(-3)).toEqual([
      { kind: 'remove', id: LINK_ITEM },
      { kind: 'remove', id: OPEN_ITEM },
      { kind: 'remove', id: UNLINK_ITEM },
    ]);
  });
  test('creates the items when a player becomes GM', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await startClient(room, 'player-a', { role: 'PLAYER', seeded: [] });
    // #when
    client.platform.setRole('GM');
    await waitUntil(() => menuOf(client).length === 1);
    // #then
    expect(menuOf(client)).toEqual([
      { id: LINK_ITEM, icons: [{ label: 'Привязать лист…', filter: LINK_ANY }] },
    ]);
  });
  test('ignores a press for more than one token', async () => {
    // #given
    const room = roomRig.openRoom();

    const client = await startClient(room, 'gm-a', {
      seeded: [...BASE, { k: 'link:t1', d: { s: 'brok', c: 'token' }, c: 1, a: 'seed' }],
    });

    // #when
    client.platform.clickContextMenuItem(LINK_ITEM, ['t2', 't3']);
    client.platform.clickContextMenuItem(UNLINK_ITEM, ['t1', 't2']);
    client.platform.clickContextMenuItem(OPEN_ITEM, ['t1', 't2']);
    await pause(20);
    // #then
    expect({
      popovers: client.platform.openedPopovers(),
      link: storedRecord(client, 'link:t1')?.d,
      actionOpens: client.platform.actionOpens(),
      openRequest: client.store.$openRequest.get(),
    }).toEqual({
      popovers: [],
      link: { s: 'brok', c: 'token' },
      actionOpens: 0,
      openRequest: null,
    });
  });
});

async function startClient(
  room: Room,
  connectionId: string,
  options: ClientOptions = {},
): Promise<Client> {
  return roomRig.startClient(room, connectionId, {
    ...options,
    engine: { menuCopy: MENU_COPY },
    platform: (platform) => {
      platform.failNextContextMenuCalls(options.failMenuCalls ?? []);

      return platform;
    },
  });
}

// The records of each commit one client sent to the room, one list per message, in send order.
function commits(room: Room, from: string): VersionedRecord[][] {
  return room.heard.flatMap((message) => {
    const data = Object(message.data);

    return message.from === from && data.t === 'commit'
      ? [recordSchema.array().parse(data.records)]
      : [];
  });
}

// The records one client sent to the room in commits, in send order.
function committed(room: Room, from: string): VersionedRecord[] {
  return room.heard.flatMap((message) => {
    const data = Object(message.data);

    return message.from === from && data.t === 'commit'
      ? recordSchema.array().parse(data.records)
      : [];
  });
}

function itemOf(client: Client, id: string): OwlbearMenuItem | undefined {
  return menuOf(client).find((item) => item.id === id);
}

function menuOf(client: Client): OwlbearMenuItem[] {
  return client.platform.contextMenuItems().map((item) => ({
    id: item.id,
    icons: item.icons.map((icon) => ({ label: icon.label, filter: icon.filter ?? null })),
  }));
}

function valuesOf(record: VersionedRecord | undefined): FieldValues {
  return cellValues(blockDataSchema.parse(record?.d).cells);
}
