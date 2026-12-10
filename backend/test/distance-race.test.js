import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { distanceRaceRequest, updateDistanceRace } from '../src/distance-race.js';

function fixture() {
    const rooms = new Map();
    let now = 50_000;
    const env = {
        DISTANCE_RACE_ROOMS: {
            getByName(code) {
                return {
                    exchange(input) {
                        const { room, result } = updateDistanceRace(rooms.get(code), input, now, 2785289);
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

async function makeRoom(f) {
    const host = randomUUID();
    const guest = randomUUID();
    const create = () => f.post(null, { token: host }).then(response => response.json());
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
        ...hostPose, outfit: 'default', bus: false, ready: true, finished: true, disconnected: false
    });
    assert.equal((await poll(host)).winner, 0);
    assert.equal((await send(guest, 'join').then(response => response.json())).winner, 0);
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
