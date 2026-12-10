import { MathUtils, MeshBasicMaterial } from 'three';
import { RunnerModel } from './RunnerModel.js';

const sampleHold = .25;
const visibleLead = 18;
const visibleTrail = .5;
const runnerClearance = 1.15;

export class DistanceRaceGhost {
    constructor(scene, mayor) {
        this.rig = new RunnerModel(mayor);
        this.rig.wear(false, false, false);
        this.root = this.rig.root;
        this.root.scale.setScalar(1.1);
        const material = new MeshBasicMaterial({
            color: 0x83e7ff,
            transparent: true,
            opacity: .8,
            depthWrite: false,
            toneMapped: false
        });
        this.root.traverse(part => {
            if (part.name.startsWith('Suit_') || part.name.startsWith('Head_')) part.visible = false;
            if (!part.isMesh) return;
            part.material = material;
            part.castShadow = false;
        });
        scene.add(this.root);
        this.hide();
    }

    hide() {
        this.root.visible = false;
        this.sampleDistance = null;
        this.sampleAge = this.speed = this.phase = this.slide = 0;
    }

    update(dt, localMetres, localX, rival) {
        if (!rival || rival.finished || rival.disconnected) {
            this.hide();
            return;
        }
        const first = this.sampleDistance === null;
        this.sampleAge += dt;
        if (!first && rival.distance !== this.sampleDistance) {
            this.speed = MathUtils.clamp((rival.distance - this.sampleDistance) / this.sampleAge, 0, 100);
            this.sampleAge = 0;
        }
        this.sampleDistance = rival.distance;

        const estimated = rival.distance + this.speed * Math.min(this.sampleAge, sampleHold);
        // Keep the rival in view while the HUD reports the actual distance.
        const z = MathUtils.clamp(localMetres - estimated - .35, -visibleLead, visibleTrail);
        const side = rival.x > 1.5 ? -1 : 1;
        const x = Math.abs(rival.x - localX) < runnerClearance ? localX + side * runnerClearance : rival.x;
        const position = this.root.position;
        if (first) {
            position.set(x, rival.y, z);
        } else {
            position.x = MathUtils.damp(position.x, x, 18, dt);
            position.y = MathUtils.damp(position.y, rival.y, 22, dt);
            position.z = MathUtils.damp(position.z, z, 18, dt);
        }
        this.root.visible = true;
        this.phase = (this.phase + dt * (10 + Math.min(this.speed, 50) * .06)) % (2 * Math.PI);
        this.slide = MathUtils.damp(this.slide, Number(rival.slide), 24, dt);
        this.rig.pose(this.phase, this.slide, MathUtils.smoothstep(position.y, .03, .23), x - position.x);
    }
}
