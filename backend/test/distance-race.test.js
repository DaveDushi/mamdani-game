import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { distanceRaceRequest, updateDistanceRace } from '../src/distance-race.js';

function fixture({ legacy = false } = {}) {
    const rooms = new Map();
    let now = 50_000;
    const env = {
        DISTANCE_RACE_ROOMS: {
            getByName(code) {
                return {
                    exchange(input) {
                        const { room, result } = updateDistanceRace(rooms.get(code), input, now, 2785289);
                        if (legacy && room && !rooms.has(code)) {
                            delete room.capacity;
                            delete room.open;
                        }
                        if (room) rooms.set(code, room);
                        return result;
                    }
                };
            }
        }
    };
    return {
        advance(ms) { now += ms; },
        post(code, body) {
            const path = '/distance-race/rooms' + (code ? '/' + code : '');
            return distanceRaceRequest(new Request('https://api.mamdanirun.com' + path, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
            }), env, path);
        }
    };
}

const pose = (distance, x = 0, y = 0, slide = false) => ({ distance, x, y, slide });

async function makeRoom(f, options) {
    const host = randomUUID();
    const guest = randomUUID();
    const create = () => f.post(null, { token: host, ...options }).then(response => response.json());
    const { code } = await create();
    const send = (token, action, data) => f.post(code, { token, action, ...data });
    const poll = (token, data) => send(token, 'sync', data).then(response => response.json());
    return { host, guest, code, create, send, poll };
}

test('an invite admits two racers with one seed, start time and immutable distance result', async () => {
    const f = fixture();
    const { host, guest, code, create, send, poll } = await makeRoom(f);
    const retry = await create();
    assert.match(code, /^[2-9A-HJ-NP-Z]{8}$/);
    assert.equal(retry.code, code);
    assert.equal(retry.you, 0);
    assert.equal(retry.opponent, null);

    const joined = await f.post(code.toLowerCase(), { token: guest, action: 'join' }).then(response => response.json());
    assert.equal(joined.seed, 2785289);
    assert.equal(retry.seed, joined.seed);
    assert.equal(joined.you, 1);
    assert.equal((await send(randomUUID(), 'join')).status, 409);
    assert.equal((await send(randomUUID(), 'sync')).status, 403);
    assert.equal((await poll(host, { ready: true })).state, 'waiting');
    const countdown = await poll(guest, { ready: true });
    assert.equal(countdown.state, 'countdown');
    assert.equal(countdown.startAt, 54_000);
    assert.equal((await poll(host, { ready: true, sample: pose(6) })).self.distance, 0);

    f.advance(5_000);
    const guestPose = pose(19.25, -3, 0, true);
    assert.equal((await poll(guest, { sample: guestPose })).state, 'running');
    const hostPose = pose(20.6, 3, 0.9);
    const hostFinished = await poll(host, { sample: hostPose, finished: true });
    assert.equal(hostFinished.self.finished, true);
    assert.equal(hostFinished.winner, null);
    assert.deepEqual(hostFinished.opponent, {
        ...guestPose, outfit: 'default', bus: false, ready: true, finished: false, disconnected: false
    });
    assert.equal((await poll(host, { sample: pose(50), finished: true })).self.distance, 20.6);

    const result = await poll(guest, { sample: guestPose, finished: true });
    assert.equal(result.state, 'finished');
    assert.equal(result.winner, 0);
    assert.deepEqual(result.opponent, {
        ...hostPose, outfit: 'default', bus: false, ready: true, finished: true, disconnected: false, caught: true
    });
    assert.equal((await poll(host)).winner, 0);
    assert.equal((await send(guest, 'join').then(response => response.json())).winner, 0);
});

test('room nicknames follow their seats and catches are distinct from forfeits', async () => {
    const f = fixture();
    const { host, guest, send, poll } = await makeRoom(f, { open: true, nickname: '  Oona  ' });
    assert.equal((await send(guest, 'join', { nickname: 'not\nvalid' })).status, 400);
    assert.equal((await send(guest, 'join', { nickname: 'a'.repeat(16) })).status, 400);
    const joined = await send(guest, 'join', { nickname: 'René' }).then(response => response.json());
    assert.deepEqual(joined.players.slice(0, 2).map(player => player.nickname), ['Oona', 'René']);
    const unnamed = randomUUID();
    assert.equal((await send(unnamed, 'join')).status, 200);
    assert.equal((await send(guest, 'sync', { nickname: 'Rename' })).status, 400);
    await poll(host, { ready: true });
    await poll(guest, { ready: true });
    await poll(unnamed, { ready: true });
    await send(host, 'start');
    f.advance(5_000);
    await poll(guest, { sample: pose(12), finished: true });
    await send(unnamed, 'leave');
    const state = await poll(host);
    assert.deepEqual(state.players.slice(1, 3).map(player => [player.nickname, player.caught, player.disconnected]), [
        ['René', true, false], [undefined, undefined, true]
    ]);
});

test('racers share locked outfits and current bus status with the other player', async () => {
    const f = fixture();
    const { host, guest, send, poll } = await makeRoom(f);
    await send(guest, 'join');
    assert.equal((await send(host, 'sync', { ready: true, outfit: 'unlisted' })).status, 400);
    assert.equal((await poll(host, { ready: true, outfit: 'rebel' })).self.outfit, 'rebel');
    const countdown = await poll(guest, { ready: true, outfit: 'imam' });
    assert.equal(countdown.self.outfit, 'imam');
    assert.equal(countdown.opponent.outfit, 'rebel');
    assert.equal((await poll(host, { ready: true, outfit: 'activist' })).self.outfit, 'rebel');

    f.advance(5_000);
    assert.equal((await send(host, 'sync', { sample: { ...pose(15), bus: 'true' } })).status, 400);
    await poll(host, { sample: { ...pose(20), bus: true } });
    assert.equal((await poll(guest)).opponent.bus, true);
    f.advance(100);
    await poll(host, { sample: pose(23) });
    const rival = (await poll(guest)).opponent;
    assert.equal(rival.bus, false);
    assert.equal(rival.outfit, 'rebel');
});

test('a disconnected racer forfeits while the other keeps running', async () => {
    const f = fixture();
    const { host, guest, send, poll } = await makeRoom(f);
    await send(guest, 'join');
    await poll(host, { ready: true });
    await poll(guest, { ready: true });
    f.advance(5_000);
    await poll(guest, { sample: pose(70) });
    f.advance(7_000);
    await poll(host, { sample: pose(15) });
    f.advance(5_000);
    const active = await poll(host, { sample: pose(18) });
    assert.equal(active.state, 'running');
    assert.equal(active.opponent.disconnected, true);
    assert.equal(active.opponent.distance, 70);
    const result = await poll(host, { sample: pose(21), finished: true });
    assert.equal(result.winner, 0);
    assert.equal((await poll(guest, { sample: pose(80), finished: true })).self.finished, false);
});

test('an announced winner stays in the race and keeps the result when the run ends', async () => {
    const f = fixture();
    const { host, guest, send, poll } = await makeRoom(f);
    await send(guest, 'join');
    await poll(host, { ready: true });
    await poll(guest, { ready: true });
    f.advance(5_000);

    await poll(guest, { sample: pose(42.4), finished: true });
    const level = await poll(host, { sample: pose(42.9) });
    assert.equal(level.winner, null);

    f.advance(200);
    const lead = await poll(host, { sample: pose(43) });
    assert.deepEqual([lead.state, lead.winner, lead.self.finished], ['running', 0, false]);

    f.advance(500);
    const ongoing = await poll(host, { sample: pose(60) });
    assert.deepEqual([ongoing.state, ongoing.winner, ongoing.self.distance], ['running', 0, 60]);
    const stopped = await send(host, 'leave').then(response => response.json());
    assert.deepEqual([stopped.state, stopped.winner], ['finished', 0]);
});

test('an abandoned waiting seat can be filled, and a waiting host can close the room', async () => {
    const f = fixture();
    const { host, guest, send, poll } = await makeRoom(f);
    await send(guest, 'join');
    f.advance(46_000);
    assert.equal((await poll(host)).opponent, null);
    const newGuest = randomUUID();
    assert.equal((await send(newGuest, 'join')).status, 200);
    assert.equal((await send(guest, 'sync')).status, 403);
    const closed = await send(host, 'leave').then(response => response.json());
    assert.equal(closed.state, 'cancelled');
    assert.equal((await send(randomUUID(), 'join')).status, 410);
    assert.equal((await poll(newGuest)).state, 'cancelled');
});

test('finish retry is safe and equal displayed distances give a tie', async () => {
    const f = fixture();
    const { host, guest, send, poll } = await makeRoom(f);
    await send(guest, 'join');
    await poll(host, { ready: true });
    await poll(guest, { ready: true });
    f.advance(5_000);
    assert.equal((await send(host, 'sync', { sample: { ...pose(20), slide: 1 } })).status, 400);
    assert.equal((await poll(host, { sample: pose(50000), finished: true })).self.finished, false);
    await poll(host, { sample: pose(20.3), finished: true });
    assert.equal((await poll(guest, { sample: pose(20.5), finished: true })).winner, 'tie');
    assert.equal((await poll(host, { sample: pose(20.3), finished: true })).winner, 'tie');
});

test('an open room starts only on the host request after all four joined racers are ready', async () => {
    const f = fixture();
    const { host, guest, create, send, poll } = await makeRoom(f, { open: true });
    const third = randomUUID(), fourth = randomUUID();
    const start = token => send(token, 'start');
    const initial = await create();
    assert.equal(initial.open, true);
    assert.equal(initial.capacity, 16);
    assert.deepEqual(initial.players.slice(1), Array(15).fill(null));
    assert.equal((await start(host)).status, 409);

    for (const [index, token] of [guest, third, fourth].entries()) {
        const joined = await send(token, 'join').then(response => response.json());
        assert.equal(joined.you, index + 1);
    }
    for (const token of [host, guest, third]) await poll(token, { ready: true });
    assert.equal((await start(host)).status, 409);
    assert.equal((await start(guest)).status, 403);
    const ready = await poll(fourth, { ready: true, outfit: 'rebel' });
    assert.equal(ready.state, 'waiting');
    assert.equal(ready.canStart, false);
    assert.equal((await poll(host)).canStart, true);
    const started = await start(host).then(response => response.json());
    assert.equal(started.state, 'countdown');
    assert.equal(started.canStart, false);
    assert.deepEqual(started.players.slice(4), Array(12).fill(null));
    assert.equal(started.players[3].outfit, 'rebel');
    assert.equal((await start(host).then(response => response.json())).startAt, started.startAt);
    assert.equal((await send(randomUUID(), 'join')).status, 409);
});

test('an open room admits up to 16 racers and fills a vacated lobby slot without shifting others', async () => {
    const f = fixture();
    const { send } = await makeRoom(f, { open: true });
    const guests = Array.from({ length: 15 }, () => randomUUID());
    for (const [index, token] of guests.entries()) {
        assert.equal((await send(token, 'join').then(response => response.json())).you, index + 1);
    }
    const extra = randomUUID();
    assert.equal((await send(extra, 'join')).status, 409);
    await send(guests[4], 'leave');
    assert.equal((await send(extra, 'join').then(response => response.json())).you, 5);
    assert.equal((await send(guests[5], 'join').then(response => response.json())).you, 6);
});

test('a group race locks the sole remaining runner as winner after passing every completed distance', async () => {
    const f = fixture();
    const { host, guest, send, poll } = await makeRoom(f, { open: true });
    const third = randomUUID(), fourth = randomUUID();
    for (const token of [guest, third, fourth]) await send(token, 'join');
    for (const token of [host, guest, third, fourth]) await poll(token, { ready: true });
    await send(host, 'start');
    f.advance(5_000);
    await poll(host, { sample: pose(80), finished: true });
    await poll(guest, { sample: pose(42), finished: true });
    const greatest = await poll(fourth, { sample: pose(85) });
    assert.equal(greatest.winner, null);
    await poll(third, { sample: pose(93), finished: true });

    f.advance(100);
    assert.equal((await poll(fourth, { sample: pose(93.8) })).winner, null);
    f.advance(100);
    const decisive = await poll(fourth, { sample: pose(94) });
    assert.deepEqual([decisive.state, decisive.winner, decisive.self.finished], ['running', 3, false]);
    assert.equal((await poll(host)).winner, 3);
    const result = await poll(fourth, { sample: pose(96), finished: true });
    assert.deepEqual([result.state, result.winner], ['finished', 3]);
});

test('a group race returns a tie when two finishers share the top whole metre', async () => {
    const f = fixture();
    const { host, guest, send, poll } = await makeRoom(f, { open: true });
    const third = randomUUID();
    for (const token of [guest, third]) await send(token, 'join');
    for (const token of [host, guest, third]) await poll(token, { ready: true });
    await send(host, 'start');
    f.advance(5_000);

    assert.equal((await poll(host, { sample: pose(35.3), finished: true })).winner, null);
    assert.equal((await poll(guest, { sample: pose(12), finished: true })).winner, null);
    const result = await poll(third, { sample: pose(35.8), finished: true });
    assert.equal(result.state, 'finished');
    assert.equal(result.winner, 'tie');
});

test('a persisted room from before group races still auto-starts with two seats', async () => {
    const f = fixture({ legacy: true });
    const { host, guest, send, poll } = await makeRoom(f);
    const joined = await send(guest, 'join').then(response => response.json());
    assert.equal(joined.open, false);
    assert.equal(joined.capacity, 2);
    assert.equal(joined.players.length, 2);
    await poll(host, { ready: true });
    assert.equal((await poll(guest, { ready: true })).state, 'countdown');
});
