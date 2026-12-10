import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Mesh, MeshBasicMaterial, Scene } from 'three';
import { CentralPark } from '../game/CentralPark.js';
import { parkRoute, parkStart } from '../game/ParkRoute.js';
import { ParkArt } from '../game/ParkArt.js';
import { PowerupManager } from '../game/PowerupManager.js';
import { courseSpeed } from '../game/Course.js';
import { streetClear } from '../game/Crossings.js';

function fixture() {
    const start = parkStart(33351);
    // Replay the street that originally exposed a missed dock at 20 Hz.
    const rows = [
        { distance: 33351, gate: 'rail', lanes: ['railGate', 'gateBlock', 'gateBlock'] },
        { distance: 33432, gate: 'jump', lanes: ['gateBlock', 'jumpGate', 'gateBlock'] },
        { distance: 33567, exitLane: 0, iceLane: 1, lanes: [null, 'rentIce', null] },
        { distance: 33698, gate: 'slide', lanes: ['gateBlock', 'slideGate', 'gateBlock'] }
    ];
    const speed = courseSpeed(start, 'night') * 1.1;
    const plan = parkRoute(start, rows, 'night', true);
    assert.ok(plan && plan.entry > 33351 && plan.entry < 33432);
    const ctx = { fillRect() {}, strokeRect() {}, fillText() {}, measureText: () => ({ width: 100 }) };
    globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
    let art;
    try { art = new ParkArt(new Scene(), new MeshBasicMaterial(), new Mesh()); }
    finally { delete globalThis.document; }
    art.setRoute(plan, start);
    let boards = 0;
    const ride = Object.assign(Object.create(CentralPark.prototype), {
        start, plan, art, bike: new Group(), width: 0, bend: 0, armed: false, active: false, lastAt: plan.entry - 4,
        cycle: { reset() { return this; }, play() { boards++; }, stop() {} }
    });
    const player = { currentLane: 0, mesh: new Group(), isGrounded: true, slideTimer: 1 / 60, iceTimer: 0, confusionTimer: 0 };
    player.mesh.position.x = -2.98;
    const run = { world: { distance: plan.entry - 1, speed }, player, input: { pressed: new Set(['left']) },
        raceSchedule: { rivals: [] }, familyWins: 6, busRide: { active: false },
        powerupManager: new PowerupManager(new Scene()), notify() {} };
    return { ride, run, plan, boards: () => boards };
}

test('the signed night Overtime dock accepts a grounded slide across a coarse step exactly once', () => {
    const { run, ride, plan, boards } = fixture();
    assert.ok(streetClear(plan.entry, plan.exit));
    ride.update(run);
    assert.ok(ride.armed && !ride.active);
    run.input.pressed.clear();
    run.world.distance += run.world.speed / 20;
    ride.update(run);
    assert.ok(ride.active && ride.bike.visible);
    assert.equal(run.player.slideTimer, 1 / 60);
    ride.update(run);
    assert.equal(boards(), 1);
    run.world.distance = plan.exit + 1;
    ride.update(run);
    assert.deepEqual([ride.active, ride.bike.visible, run.player.mesh.position.x], [false, false, -3]);
});

test('passing the dock in the left lane or driving a bus stays on the street', () => {
    const { run, ride, plan, boards } = fixture();
    run.input.pressed.clear();
    ride.update(run);
    run.world.distance = plan.entry + 1;
    ride.update(run);
    assert.equal(boards(), 0);
    run.input.pressed.add('left');
    run.busRide.active = true;
    ride.lastAt = run.world.distance = plan.entry - 1;
    ride.update(run);
    run.world.distance = plan.entry + 1;
    ride.update(run);
    assert.equal(boards(), 0);
    assert.equal(run.powerupManager.powerups.length, 0);
});

test('the e-bike exit pays one random power-up when the rider rejoins Fifth Avenue', t => {
    for (const [roll, expected] of [[.01, 'fastFreeBus'], [.76, 'covidMask']]) {
        const { run, ride, plan } = fixture();
        const powers = run.powerupManager;
        const random = t.mock.method(Math, 'random', () => roll);
        ride.update(run);
        run.input.pressed.clear();
        run.world.distance = plan.entry + .5;
        ride.update(run);
        random.mock.restore();

        const start = run.world.distance;
        run.world.distance = plan.exit;
        ride.update(run);
        powers.update((plan.exit - start) / run.world.speed, run.world.speed);
        assert.equal(powers.checkCollisions(run.player), null);

        run.world.distance += 3;
        ride.update(run);
        powers.update(3 / run.world.speed, run.world.speed);
        assert.equal(powers.checkCollisions(run.player), expected);
        assert.equal(powers.checkCollisions(run.player), null);
    }
});

test('a street-only run keeps Fifth Avenue visible without offering the bike route', () => {
    const { run, ride, plan, boards } = fixture();
    ride.reset();
    run.world.distance = plan.entry - 1;
    ride.update(run, false);
    run.world.distance = plan.entry + 1;
    ride.update(run, false);
    assert.equal(ride.art.ground.visible, true);
    assert.equal(ride.art.ground.position.z, run.world.distance - parkStart(run.world.distance));
    assert.equal(ride.art.route.visible, false);
    assert.equal(run.player.mesh.position.x, -2.98);
    assert.equal(boards(), 0);
});

test('a gate cleared without a scrape pays style once, and a clipped barrier or a masked rider earns none', () => {
    for (const [clip, masked, expected] of [[false, false, 1], [true, false, 0], [false, true, 0]]) {
        const { run, ride, plan } = fixture();
        ride.update(run);
        run.input.pressed.clear();
        run.world.distance = plan.entry + .5;
        ride.update(run);
        ride.nextGate = ride.lastLane = 0;
        ride.steered = false;
        const gate = plan.gates[0], group = ride.art.gates[0];
        run.player.covidMaskTimer = masked ? 2 : 0;
        const barrier = group.children[0].position.x, stamp = group.children[2].position.x;
        run.player.mesh.position.x = group.position.x + (clip ? barrier : stamp);
        run.player.currentLane = 2;
        let cleared = 0;
        for (let z = -2; z < 1.2; z += .2) {
            run.world.distance = gate.at + z;
            ride.contact(run);
            cleared += ride.gateCleared;
        }
        assert.equal(cleared, expected);
        assert.equal(ride.nextGate, 1);
    }
});

test('a dawdling runner keeps the dock, and an unqualified Donald final never closes it', () => {
    const { run, ride } = fixture();
    run.trump = { isChasing: true, hot: false };
    run.familyWins = 5;
    run.raceSchedule = { qualified: false, rivals: [0, 1, 2, 3, 4, 5].map(index => ({ index, at: 10 })) };
    ride.update(run);
    assert.equal(ride.armed, true);
    run.raceSchedule.qualified = true;
    ride.update(run);
    assert.equal(ride.armed, false);
});
