export const DISTANCE_RACE_PREFIX = '/distance-race/';
const roomsPath = DISTANCE_RACE_PREFIX + 'rooms';
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const roomCode = /^[2-9A-HJ-NP-Z]{8}$/;
const playerToken = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const outfits = new Set(['default', 'rebel', 'worker', 'imam', 'activist']);
const maxBodyBytes = 1024;

const lobbyMs = 15 * 60_000;
const raceMs = 20 * 60_000;
export const roomLifetimeMs = 60 * 60_000;
const countdownMs = 4_000;
const heartbeatMs = 12_000;
const lobbyPlayerMs = 45_000;
const writeIntervalMs = 100;
const contactIntervalMs = 1_000;

function response(body, status = 200) {
    const headers = {
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Cache-Control': 'no-store'
    };
    return body === null ? new Response(null, { status, headers }) : Response.json(body, { status, headers });
}

function reject(status, error) {
    return { status, body: { ok: false, error } };
}

async function raceBody(request) {
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
        Number(request.headers.get('content-length')) > maxBodyBytes || !request.body) return null;
    const reader = request.body.getReader();
    const bytes = new Uint8Array(maxBodyBytes);
    let length = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (length + value.byteLength > maxBodyBytes) {
                await reader.cancel();
                return null;
            }
            bytes.set(value, length);
            length += value.byteLength;
        }
        return JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
    } catch {
        return null;
    } finally {
        reader.releaseLock();
    }
}

function parseSample(sample) {
    if (!sample || !Number.isFinite(sample.distance) || sample.distance < 0 || sample.distance > 150_000 ||
        !Number.isFinite(sample.x) || Math.abs(sample.x) > 12 ||
        !Number.isFinite(sample.y) || sample.y < -2 || sample.y > 10 ||
        typeof sample.slide !== 'boolean' || (sample.bus !== undefined && typeof sample.bus !== 'boolean')) return null;
    const { distance, x, y, slide, bus = false } = sample;
    return { distance, x, y, slide, bus };
}

async function raceIdentity(token) {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('distance-race:' + token)));
    const digest = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    let code = '';
    // Eight 5-bit symbols encode the first 40 bits of the digest.
    for (let i = 0; i < 40; i += 5) {
        const byte = i >>> 3;
        const shift = 11 - (i & 7);
        code += alphabet[((bytes[byte] << 8 | bytes[byte + 1]) >>> shift) & 31];
    }
    return { code, digest };
}

export async function distanceRaceRequest(request, env, path) {
    const creating = path === roomsPath;
    const code = path.startsWith(roomsPath + '/') ? path.slice(roomsPath.length + 1).toUpperCase() : '';
    if (!creating && !roomCode.test(code)) return response({ ok: false, error: 'Invalid room code.' }, 404);
    if (request.method === 'OPTIONS') return response(null, 204);
    if (request.method !== 'POST') return response({ ok: false, error: 'Use POST to access race rooms.' }, 405);
    if (!env.DISTANCE_RACE_ROOMS) return response({ ok: false, error: 'Multiplayer is unavailable.' }, 503);

    const input = await raceBody(request);
    if (typeof input?.token !== 'string' || !playerToken.test(input.token)) {
        return response({ ok: false, error: 'Invalid racer token.' }, 400);
    }
    const action = creating ? 'create' : input.action;
    if (!creating && !['join', 'sync', 'leave'].includes(action)) {
        return response({ ok: false, error: 'Invalid race action.' }, 400);
    }
    const sample = input.sample === undefined ? undefined : parseSample(input.sample);
    const outfit = input.outfit;
    if (sample === null || (input.ready !== undefined && typeof input.ready !== 'boolean') ||
        (outfit !== undefined && (action !== 'sync' || !input.ready || !outfits.has(outfit))) ||
        (input.finished !== undefined && typeof input.finished !== 'boolean') || (input.finished && !sample)) {
        return response({ ok: false, error: 'Invalid race update.' }, 400);
    }

    if ((creating || action === 'join') && env.DISTANCE_RACE_ENTRIES) {
        const { success } = await env.DISTANCE_RACE_ENTRIES.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' });
        if (!success) return response({ ok: false, error: 'Too many room requests. Try again in a minute.' }, 429);
    }
    const identity = await raceIdentity(input.token);
    const target = creating ? identity.code : code;
    const room = env.DISTANCE_RACE_ROOMS.getByName(target);
    const result = await room.exchange({
        code: target, digest: identity.digest, action, sample, outfit, ready: input.ready === true, finished: input.finished === true
    });
    return response(result.body, result.status);
}

function newRacer(digest, now) {
    return {
        digest, status: 'active', seenAt: now, ready: false, sampleAt: 0,
        sample: { distance: 0, x: 0, y: 0, slide: false }
    };
}

function newRoom(code, digest, seed, now) {
    return { code, seed, createdAt: now, startAt: null, result: null, players: [newRacer(digest, now), null] };
}

function racerView(racer) {
    return racer && {
        ...racer.sample, outfit: racer.outfit ?? 'default', bus: racer.sample.bus ?? false,
        ready: racer.ready, finished: racer.status === 'finished', disconnected: racer.status === 'disconnected'
    };
}

function view(room, you, now) {
    const state = room.result?.state ?? (room.startAt === null ? 'waiting' : now < room.startAt ? 'countdown' : 'running');
    const opponent = room.players[1 - you];
    return {
        ok: true, code: room.code, seed: room.seed, serverTime: now, startAt: room.startAt, state,
        endsAt: room.startAt === null ? null : room.startAt + raceMs, you,
        self: racerView(room.players[you]), opponent: state === 'waiting' && opponent?.status === 'disconnected' ? null : racerView(opponent),
        winner: room.result?.winner ?? room.winner ?? null
    };
}

function cancel(room) {
    room.result = { state: 'cancelled', winner: null };
}

function settleRace(room, now) {
    const deadline = room.startAt + raceMs;
    const checkedAt = Math.min(now, deadline);
    for (const player of room.players) {
        if (player.status !== 'active') continue;
        if (checkedAt - Math.max(room.startAt, player.seenAt) >= heartbeatMs) player.status = 'disconnected';
        else if (now >= deadline) player.status = 'finished';
    }
    const distances = room.players.map(player => player.status === 'finished' ? Math.floor(player.sample.distance) : -1);
    const running = room.players.findIndex(player => player.status === 'active');
    if (running !== -1) {
        const rival = room.players[1 - running];
        if (room.winner == null && rival.status !== 'active' &&
            Math.floor(room.players[running].sample.distance) > distances[1 - running]) {
            room.winner = running;
        }
        return;
    }

    const [first, second] = distances;
    if (room.winner == null && first < 0 && second < 0) cancel(room);
    else room.result = { state: 'finished', winner: room.winner ?? (first === second ? 'tie' : first > second ? 0 : 1) };
}

function settleLobby(room, now) {
    if (now - room.createdAt >= lobbyMs) cancel(room);
    const [host, guest] = room.players;
    if (now - host.seenAt >= lobbyPlayerMs) host.ready = false;
    if (guest && now - guest.seenAt >= lobbyPlayerMs) guest.status = 'disconnected';
}

function applySync(room, racer, input, now) {
    if (racer.status !== 'active') return;
    if (now - racer.seenAt >= contactIntervalMs) racer.seenAt = now;
    if (room.startAt === null) {
        if (input.ready) {
            racer.ready = true;
            if (input.outfit !== undefined) racer.outfit = input.outfit;
        }
        if (room.players.every(player => player?.status === 'active' && player.ready)) {
            room.startAt = now + countdownMs;
        }
        return;
    }
    if (now < room.startAt || !input.sample || (!input.finished && now - racer.sampleAt < writeIntervalMs)) return;
    if (input.sample.distance < racer.sample.distance) return;
    if (input.sample.distance > 5 + 110 * (now - room.startAt) / 1000) return;
    racer.sample = input.sample;
    racer.sampleAt = now;
    if (input.finished) racer.status = 'finished';
}

export function updateDistanceRace(previous, input, now, seed) {
    if (!previous && input.action !== 'create') return { result: reject(404, 'Race room not found.') };
    const room = previous ? structuredClone(previous) : newRoom(input.code, input.digest, seed, now);
    let you = room.players.findIndex(player => player?.digest === input.digest);
    if (!room.result) {
        if (room.startAt === null) settleLobby(room, now);
        else settleRace(room, now);
    }
    if (input.action === 'create' && you !== 0) return { result: reject(409, 'Could not allocate that room.') };
    if (input.action === 'join') {
        if (room.result && you < 0) return { room, result: reject(410, 'That race room is closed.') };
        if (you < 0 && (room.startAt !== null || room.players[1]?.status === 'active')) {
            return { room, result: reject(409, 'That room already has two racers.') };
        }
        if (!room.result && room.startAt === null && (you < 0 || room.players[you].status === 'disconnected')) {
            you = 1;
            room.players[you] = newRacer(input.digest, now);
        }
    }
    if (you < 0) return { result: reject(403, 'Join the race room first.') };

    const racer = room.players[you];
    if (!room.result) {
        if (input.action === 'leave' && room.startAt === null && you === 0) {
            cancel(room);
        } else if (input.action === 'leave' && racer.status === 'active') {
            racer.status = 'disconnected';
        } else if (input.action !== 'leave') {
            applySync(room, racer, input, now);
        }
        if (room.startAt !== null) settleRace(room, now);
    }
    return { room, result: { body: view(room, you, now), status: 200 } };
}
