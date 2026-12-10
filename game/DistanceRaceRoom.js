const rooms = '/distance-race/rooms';
const terminal = new Set(['finished', 'cancelled']);

export function raceCode(value) {
    return value.trim().toUpperCase();
}

export const invitePattern = /^[2-9A-HJ-NP-Z]{8}$/;

export class DistanceRaceRoom {
    constructor(api, { sample, update, connection }, token = crypto.randomUUID()) {
        this.api = api;
        this.sample = sample;
        this.update = update;
        this.connection = connection;
        this.token = token;
        this.closed = false;
    }

    async enter(code) {
        const sentAt = performance.now();
        const state = await this.api.request(code ? rooms + '/' + encodeURIComponent(code) : rooms,
            code ? { token: this.token, action: 'join' } : { token: this.token });
        if (this.closed) {
            if (state?.code) this.send(state.code, { action: 'leave' });
            return null;
        }
        if (!state?.code) return state;
        this.accept(state, sentAt);
        this.schedule();
        return state;
    }

    send(code, data) {
        return this.api.request(rooms + '/' + encodeURIComponent(code), { token: this.token, ...data });
    }

    accept(state, sentAt) {
        this.state = state;
        this.startAt = state.startAt == null ? null
            : (sentAt + performance.now()) / 2 + state.startAt - state.serverTime;
        this.update(state, this.startAt);
    }

    ready(outfit) {
        this.outfit = outfit;
        this.isReady = true;
        this.schedule(0);
    }

    finish(sample) {
        this.finalSample = sample;
        this.schedule(0);
    }

    schedule(delay = this.state?.startAt == null ? 650 : 200) {
        if (this.closed || this.requesting || !this.state || terminal.has(this.state.state)) return;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.sync(), delay);
    }

    async sync() {
        const sample = this.finalSample ?? this.sample();
        const sentAt = performance.now();
        this.requesting = true;
        const state = await this.send(this.state.code, {
            action: 'sync',
            ready: this.isReady || undefined,
            outfit: this.outfit,
            sample: sample ?? undefined,
            finished: this.finalSample ? true : undefined
        });
        this.requesting = false;
        if (this.closed) return;
        if (state?.code) {
            this.connection(true);
            this.accept(state, sentAt);
        } else {
            this.connection(false, state?.rejected);
            if (state?.rejected) return;
        }
        this.schedule();
    }

    close() {
        this.closed = true;
        clearTimeout(this.timer);
        if (this.state && !terminal.has(this.state.state)) this.send(this.state.code, { action: 'leave' });
    }
}
