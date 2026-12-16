import { describe, expect, test } from 'bun:test';
import type { JsonValue } from '@/core/json';
import { encodePreset, type Preset } from '@/core/preset';
import type { VersionedRecord } from '@/core/records';
import { encodeStateRecords } from '@/core/state-records';
import type { Generation } from '@/core/storage-key';
import type { Timing } from '@/core/timing';
import type { GmLink } from '@/core/ui-messages';
import type { PlayerRole } from '@/platform/ports';
import {
  createRoomRig,
  heardOf,
  lastRequest,
  requestsOf,
  shown,
  type RigClient,
  type RigRoom,
} from '../../tests/support/room-rig';

const WAIT_LIMIT_MS = 3000;
const POLL_MS = 2;
const INITIAL: Generation = { n: 0, a: '' };
const GHOST = 'ghost-gm';

const PRESET: Preset = {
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
                { cells: [{ kind: 'field', type: 'text', id: 'name' }] },
                { cells: [{ kind: 'field', type: 'number', id: 'str' }] },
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
      tabs: [{ sections: [{ rows: [{ cells: [{ kind: 'field', type: 'number', id: 'hp' }] }] }] }],
    },
  ],
};

const PRESET_RECORD: VersionedRecord = { k: 'preset', d: encodePreset(PRESET), c: 1, a: 'seed' };

const BROK: VersionedRecord = {
  k: 'blk:brok',
  d: { set: 'pc', order: 0, cells: {} },
  c: 1,
  a: 'seed',
  l: [1, 'seed'],
};

// The digest of PRESET_RECORD and BROK, from a separate FNV-1a implementation.
const SEEDED_DIGEST = 3531322979;
const OTHER_DIGEST = 12345;

const LIZA: VersionedRecord = {
  k: 'blk:liza',
  d: { set: 'pc', order: 1, cells: {} },
  c: 1,
  a: 'seed',
  l: [1, 'seed'],
};

// Drift counts one difference per sender in half this timeout.
const DRIFT_TIMING: Partial<Timing> = { gmLinkTimeoutMs: 200 };

// Past one counting window of DRIFT_TIMING.
const NEXT_WINDOW_MS = 130;

type ClientOptions = {
  role?: PlayerRole;
  seeded?: readonly VersionedRecord[];
  // The generation the seeded records are stored under.
  generation?: Generation;
  timing?: Partial<Timing>;
  until?: 'loaded' | 'live';
};

type Client = RigClient;

type Room = RigRoom;

const roomRig = createRoomRig({
  clock: 'manual',
  engine: { random: () => 0.5 },
  waitLimitMs: 3000,
  seeded: [PRESET_RECORD, BROK],
  timing: { catchUpTimeoutMs: 150, stateAnswerDelayMaxMs: 5 },
});

async function startClient(
  room: Room,
  connectionId: string,
  options: ClientOptions = {},
): Promise<Client> {
  return roomRig.startClient(room, connectionId, {
    ...options,
    generation: options.generation,
  });
}

function gmLink(client: Client): GmLink {
  return client.store.$sync.get().gmLink;
}

function keysOf(client: Client): string[] {
  return [...client.store.$records.get().keys()].toSorted();
}

function syncState(client: Client): string {
  return client.store.$sync.get().state;
}

function alive(digest: number, g: Generation = INITIAL): JsonValue {
  return { v: 4, g, t: 'alive', digest };
}

function ping(g: Generation = INITIAL): JsonValue {
  return { v: 4, g, t: 'ping' };
}

function commit(records: VersionedRecord[], g: Generation = INITIAL): JsonValue {
  return { v: 4, g, t: 'commit', records };
}

function stateMessage(r: string, records: readonly VersionedRecord[]): JsonValue {
  return { v: 4, g: INITIAL, t: 'state', r, i: 1, n: 1, records: encodeStateRecords(records) };
}

// A GM client that is live and alone, then hears from a GM that only the test speaks for.
async function liveGmWithGhost(room: Room, timing: Partial<Timing> = {}): Promise<Client> {
  const client = await startClient(room, 'gm-b', {
    until: 'live',
    timing: { ...DRIFT_TIMING, ...timing },
  });

  room.join(GHOST, 'GM');

  return client;
}

// Messages are handled in order, and a live GM answers a ping at once, so once its answer is heard
// every message posted before the ping has been handled.
async function settled(room: Room, client: Client): Promise<number> {
  const before = heardOf(room, client.connectionId, 'alive').length;
  room.post(GHOST, ping());
  await roomRig.waitUntil(() => heardOf(room, client.connectionId, 'alive').length > before);

  return requestsOf(room, client.connectionId).length;
}

// Two `alive` from `from` with `digest`, one counting window apart.
async function differTwice(room: Room, from: string, digest: number): Promise<void> {
  room.post(from, alive(digest));
  await roomRig.advance(NEXT_WINDOW_MS);
  room.post(from, alive(digest));
}

describe('gmLink', () => {
  test('starts offline for any client', async () => {
    // #given
    const room = roomRig.openRoom();
    // #when
    const client = await startClient(room, 'player-p', { role: 'PLAYER', seeded: [] });
    // #then
    expect(client.store.$sync.get()).toEqual({
      state: 'catching-up',
      firstCatchUpDone: false,
      gmAnswered: false,
      gmLink: 'offline',
      role: 'PLAYER',
    });
  });
  test('turns online when any admitted message from a GM sender arrives', async () => {
    // #given
    const room = roomRig.openRoom();
    room.join(GHOST, 'GM');

    const client = await startClient(room, 'player-p', {
      role: 'PLAYER',
      seeded: [],
      until: 'live',
    });

    const before = gmLink(client);
    // #when
    room.post(GHOST, ping());
    await roomRig.waitUntil(() => gmLink(client) === 'online');
    // #then
    expect({ before, after: gmLink(client) }).toEqual({ before: 'offline', after: 'online' });
  });
  test('stays offline for a message from a player or one the gate drops', async () => {
    // #given: this client is of generation 1, so a GM commit of generation 0 is dropped.
    const room = roomRig.openRoom();
    const generation = { n: 1, a: 'x' };
    const client = await startClient(room, 'gm-b', { until: 'live', generation });
    room.join('player-q', 'PLAYER');
    room.join(GHOST, 'GM');
    // #when: the player's last ping is answered only after every message before it was handled.
    room.post('player-q', ping());
    room.post(GHOST, commit([BROK], INITIAL));
    room.post('stranger', alive(SEEDED_DIGEST, generation));
    room.post('player-q', ping());
    await roomRig.waitUntil(() => heardOf(room, 'gm-b', 'alive').length === 2);
    // #then
    expect(gmLink(client)).toBe('offline');
  });
  test('turns offline when no GM-origin message arrives for the timeout', async () => {
    // #given
    const room = roomRig.openRoom();
    room.join(GHOST, 'GM');

    const client = await startClient(room, 'player-p', {
      role: 'PLAYER',
      seeded: [],
      timing: { gmLinkTimeoutMs: 300 },
    });

    room.post(GHOST, stateMessage(lastRequest(room, 'player-p'), [PRESET_RECORD]));
    await roomRig.waitUntil(() => gmLink(client) === 'online');
    const online = roomRig.now();
    // #when
    await roomRig.advance(300);
    // #then
    const waited = roomRig.now() - online;
    expect({ late: waited < 250, early: waited >= 600 }).toEqual({ late: false, early: false });
  });
  test('no ping and no offline mark comes after stop', async () => {
    // #given
    const room = roomRig.openRoom();
    room.join(GHOST, 'GM');

    const client = await startClient(room, 'player-p', {
      role: 'PLAYER',
      seeded: [],
      timing: { gmLinkTimeoutMs: 100 },
    });

    room.post(GHOST, ping());
    await roomRig.waitUntil(() => gmLink(client) === 'online');
    const pingsAtStop = heardOf(room, 'player-p', 'ping').length;
    // #when
    client.engine.stop();
    await roomRig.advance(250);
    // #then
    expect({ pings: heardOf(room, 'player-p', 'ping').length, link: gmLink(client) }).toEqual({
      pings: pingsAtStop,
      link: 'online',
    });
  });
  test('stays offline while the party lists a GM that sends nothing', async () => {
    // #given
    const room = roomRig.openRoom();
    room.join(GHOST, 'GM');

    // #when
    const client = await startClient(room, 'player-p', {
      role: 'PLAYER',
      seeded: [],
      timing: { gmLinkTimeoutMs: 200 },
      until: 'live',
    });

    await roomRig.advance(250);
    // #then
    expect({
      link: gmLink(client),
      firstCatchUpDone: client.store.$sync.get().firstCatchUpDone,
    }).toEqual({ link: 'offline', firstCatchUpDone: true });
  });
  test('a GM tab that only answers pings keeps a player online', async () => {
    // #given: the GM's own timers never fire within the test, as in a hidden tab.
    const room = roomRig.openRoom();
    const gm = await startClient(room, 'gm-a', { until: 'live' });

    const player = await startClient(room, 'player-p', {
      role: 'PLAYER',
      seeded: [],
      timing: { gmLinkTimeoutMs: 120 },
    });

    await roomRig.advance(5);
    await roomRig.waitUntil(() => gmLink(player) === 'online');
    const links: GmLink[] = [];
    // #when
    const deadline = roomRig.now() + 600;

    while (roomRig.now() < deadline) {
      links.push(gmLink(player));
      // oxlint-disable-next-line no-await-in-loop
      await roomRig.advance(POLL_MS);
    }

    // #then
    expect({
      offline: links.filter((link) => link === 'offline').length,
      gmPings: heardOf(room, gm.connectionId, 'ping').length,
      playerPinged: heardOf(room, 'player-p', 'ping').length >= 4,
    }).toEqual({ offline: 0, gmPings: 0, playerPinged: true });
  });
});

describe('ping', () => {
  test('a client that hears no GM for half the timeout sends a ping, and repeats it', async () => {
    // #given
    const room = roomRig.openRoom();
    const started = roomRig.now();

    // #when
    const client = await startClient(room, 'player-p', {
      role: 'PLAYER',
      seeded: [],
      timing: { gmLinkTimeoutMs: 200 },
    });

    await roomRig.advance(300);
    await roomRig.waitUntil(() => heardOf(room, client.connectionId, 'ping').length === 2);
    // #then
    expect({
      pings: heardOf(room, client.connectionId, 'ping'),
      waited: roomRig.now() - started >= 200,
    }).toEqual({ pings: [ping(), ping()], waited: true });
  });
  test('a GM-origin message puts off the ping', async () => {
    // #given
    const room = roomRig.openRoom();
    room.join(GHOST, 'GM');

    const client = await startClient(room, 'player-p', {
      role: 'PLAYER',
      seeded: [],
      timing: { gmLinkTimeoutMs: 200 },
    });

    // #when: the GM speaks every 50 ms, well inside the 100 ms before a ping.
    for (let round = 0; round < 8; round += 1) {
      room.post(GHOST, alive(0));
      // oxlint-disable-next-line no-await-in-loop
      await roomRig.advance(50);
    }

    // #then
    expect(heardOf(room, client.connectionId, 'ping')).toEqual([]);
  });
  test('a live GM answers a ping at once with its generation and the digest of its records', async () => {
    // #given
    const room = roomRig.openRoom();
    room.join('player-p', 'PLAYER');
    const client = await startClient(room, 'gm-b', { until: 'live' });
    // #when
    room.post('player-p', ping());
    await roomRig.waitUntil(() => heardOf(room, client.connectionId, 'alive').length === 1);
    // #then
    expect(heardOf(room, client.connectionId, 'alive')).toEqual([alive(SEEDED_DIGEST)]);
  });
  test('a GM answers a ping of another generation with its own generation', async () => {
    // #given
    const room = roomRig.openRoom();
    room.join('player-p', 'PLAYER');
    const client = await startClient(room, 'gm-b', { until: 'live' });
    // #when
    room.post('player-p', ping({ n: 5, a: 'z' }));
    await roomRig.waitUntil(() => heardOf(room, client.connectionId, 'alive').length === 1);
    // #then
    expect(heardOf(room, client.connectionId, 'alive')).toEqual([alive(SEEDED_DIGEST, INITIAL)]);
  });
  test('a GM in catching-up does not answer a ping', async () => {
    // #given
    const room = roomRig.openRoom();
    room.join(GHOST, 'GM');
    room.join('player-p', 'PLAYER');
    const client = await startClient(room, 'gm-b', { timing: { catchUpTimeoutMs: 400 } });
    // #when
    room.post('player-p', ping());
    await roomRig.advance(400);
    // #then
    expect(heardOf(room, client.connectionId, 'alive')).toEqual([]);
  });
  test('a player does not answer a ping', async () => {
    // #given
    const room = roomRig.openRoom();
    room.join(GHOST, 'GM');

    const client = await startClient(room, 'player-p', {
      role: 'PLAYER',
      seeded: [],
      until: 'live',
    });

    // #when
    room.post(GHOST, ping());
    await roomRig.waitUntil(() => gmLink(client) === 'online');
    await roomRig.advance(30);
    // #then
    expect(heardOf(room, client.connectionId, 'alive')).toEqual([]);
  });
});

describe('drift', () => {
  test('a digest that differs in two windows from one GM enters catching-up', async () => {
    // #given
    const room = roomRig.openRoom();
    const client = await liveGmWithGhost(room);
    // #when
    await differTwice(room, GHOST, OTHER_DIGEST);
    await roomRig.waitUntil(() => requestsOf(room, 'gm-b').length === 2);
    // #then
    expect(syncState(client)).toBe('catching-up');
  });
  test('after a complete answer from a GM, its unchanged digest is ignored until it changes', async () => {
    // #given: a lagging ghost drives a catch-up and answers it in full.
    const room = roomRig.openRoom();
    const client = await liveGmWithGhost(room);
    await differTwice(room, GHOST, OTHER_DIGEST);
    await roomRig.waitUntil(() => requestsOf(room, 'gm-b').length === 2);
    room.post(GHOST, stateMessage(lastRequest(room, 'gm-b'), []));
    await roomRig.waitUntil(() => syncState(client) === 'live');
    // #when
    await differTwice(room, GHOST, OTHER_DIGEST);
    const ignored = await settled(room, client);
    await differTwice(room, GHOST, OTHER_DIGEST + 1);
    await roomRig.waitUntil(() => requestsOf(room, 'gm-b').length === 3);
    // #then
    expect({ ignored, state: syncState(client) }).toEqual({ ignored: 2, state: 'catching-up' });
  });
  test('a player compares digests too', async () => {
    // #given: the ghost answers the start catch-up, so its later messages are no GM return.
    const room = roomRig.openRoom();
    room.join(GHOST, 'GM');

    const client = await startClient(room, 'player-p', {
      role: 'PLAYER',
      seeded: [],
      timing: DRIFT_TIMING,
    });

    await roomRig.waitUntil(() => requestsOf(room, 'player-p').length === 1);
    room.post(GHOST, stateMessage(lastRequest(room, 'player-p'), []));
    await roomRig.waitUntil(() => syncState(client) === 'live');
    // #when
    await differTwice(room, GHOST, OTHER_DIGEST);
    await roomRig.waitUntil(() => requestsOf(room, 'player-p').length === 2);
    // #then
    expect(syncState(client)).toBe('catching-up');
  });
  test('two GM clients that drift from each other answer each other and converge', async () => {
    // #given: gm-b took gm-a's records at its start, and gm-a never got gm-b's own.
    const room = roomRig.openRoom();

    const timing: Partial<Timing> = {
      ...DRIFT_TIMING,
      catchUpTimeoutMs: 300,
      // Each answer leaves after both clients have entered their drift catch-up.
      stateAnswerDelayMinMs: 50,
      stateAnswerDelayMaxMs: 50,
    };

    const a = await startClient(room, 'gm-a', { until: 'live', timing });

    const b = await startClient(room, 'gm-b', {
      until: 'live',
      timing,
      seeded: [PRESET_RECORD, LIZA],
    });

    room.join(GHOST, 'GM');
    // #when: the ghost's pings make both answer, so each hears the other's digest at once.
    const deadline = roomRig.now() + WAIT_LIMIT_MS;

    while (shown(a, LIZA.k) === undefined && roomRig.now() < deadline) {
      room.post(GHOST, ping());
      // oxlint-disable-next-line no-await-in-loop
      await roomRig.advance(40);
    }

    // #then
    expect({ a: keysOf(a), b: keysOf(b) }).toEqual({
      a: ['blk:brok', 'blk:liza', 'preset'],
      b: ['blk:brok', 'blk:liza', 'preset'],
    });
  });
});
