import { DurableObject } from 'cloudflare:workers';
import { roomLifetimeMs, updateDistanceRace } from './distance-race.js';

export class DistanceRaceRoom extends DurableObject {
    async exchange(input) {
        const storage = this.ctx.storage;
        const before = storage.kv.get('room');
        const now = Date.now();
        const seed = !before && input.action === 'create' ? crypto.getRandomValues(new Uint32Array(1))[0] : undefined;
        const { room, result } = updateDistanceRace(before, input, now, seed);
        if (room && JSON.stringify(before) !== JSON.stringify(room)) storage.kv.put('room', room);
        if (room && input.action === 'create' && result.status === 200) {
            await storage.setAlarm(room.createdAt + roomLifetimeMs);
        }
        return result;
    }

    async alarm() {
        await this.ctx.storage.deleteAll();
    }
}
