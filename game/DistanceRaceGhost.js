import { MathUtils, MeshStandardMaterial } from 'three';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { RunnerModel } from './RunnerModel.js';

const sampleHold = .25;
const farAhead = -55;
const farBehind = 7;

export class DistanceRaceGhost {
    constructor(scene, mayor) {
        const apparel = cloneRig(mayor.apparel);
        apparel.traverse(part => {
            if (part.isSkinnedMesh) part.material = part.material.clone();
        });
        this.rig = new RunnerModel({
            scene: cloneRig(mayor.scene),
            apparel,
            animations: mayor.animations
        });
        this.rig.wear(false, false, false);
        this.root = this.rig.root;
        this.root.scale.setScalar(1.1);
        const material = new MeshStandardMaterial({
            color: 0x7bdeff,
            emissive: 0x31758c,
            emissiveIntensity: .65,
            transparent: true,
            opacity: .6,
            depthWrite: false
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

    update(dt, localMetres, rival) {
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
        const z = localMetres - estimated - .35;
        // A slight offset leaves a visible silhouette when both players share a lane.
        const x = rival.x + .33;
        const position = this.root.position;
        if (first) {
            position.set(x, rival.y, z);
        } else {
            position.x = MathUtils.damp(position.x, x, 18, dt);
            position.y = MathUtils.damp(position.y, rival.y, 22, dt);
            position.z = MathUtils.damp(position.z, z, 18, dt);
        }
        this.root.visible = position.z >= farAhead && position.z <= farBehind;
        this.phase = (this.phase + dt * (10 + Math.min(this.speed, 50) * .06)) % (2 * Math.PI);
        this.slide = MathUtils.damp(this.slide, Number(rival.slide), 24, dt);
        if (this.root.visible) {
            this.rig.pose(this.phase, this.slide, MathUtils.smoothstep(position.y, .03, .23), x - position.x);
        }
    }
}
