import { Color, MathUtils } from 'three';
import { loadOutfit } from './Cast.js';
import { RunnerModel } from './RunnerModel.js';

const sampleHold = .25;
const visibleLead = 18;
const visibleTrail = .5;
const runnerClearance = 1.15;
const ghostTint = new Color(0x83e7ff);

export class DistanceRaceGhost {
    constructor(scene, mayor) {
        this.rig = new RunnerModel(mayor);
        this.rig.wear(false, false, false);
        this.root = this.rig.root;
        this.root.scale.setScalar(1.1);
        this.outfit = 'default';
        this.outfitLoads = new Map();
        this.materials = new Map();
        this.spectating = false;
        this.styleMesh(this.root);
        scene.add(this.root);
        this.hide();
    }

    styleMesh(root) {
        root.traverse(mesh => {
            if (!mesh.isMesh) return;
            const solid = mesh.material;
            const ghost = solid.clone();
            ghost.color?.lerp(ghostTint, .14);
            ghost.emissive?.lerp(ghostTint, .13);
            ghost.transparent = true;
            ghost.opacity *= .84;
            ghost.depthWrite = false;
            this.materials.set(mesh, { solid, ghost });
            mesh.material = this.spectating ? solid : ghost;
            mesh.castShadow = false;
        });
    }

    prepareOutfit(id = 'default') {
        if (this.rig.suits.has(id)) return Promise.resolve(true);
        if (!this.outfitLoads.has(id)) {
            const pending = loadOutfit(id).then(asset => {
                for (const piece of this.rig.addOutfit(id, asset)) this.styleMesh(piece);
                if (this.outfit === id) this.rig.setOutfit(id);
                return true;
            }).catch(() => {
                this.outfitLoads.delete(id);
                return false;
            });
            this.outfitLoads.set(id, pending);
        }
        return this.outfitLoads.get(id);
    }

    hide() {
        this.root.visible = false;
        this.sampleDistance = null;
        this.sampleAge = this.speed = this.phase = this.slide = 0;
    }

    watch(dt, rival) {
        this.update(dt, 0, 0, rival, true);
        return this.root;
    }

    update(dt, localMetres, localX, rival, spectating = false) {
        if (!rival || rival.finished || rival.disconnected) {
            this.hide();
            return;
        }
        const outfit = rival.outfit || 'default';
        if (this.outfit !== outfit) {
            this.outfit = outfit;
            this.rig.setOutfit(outfit);
            this.prepareOutfit(outfit);
        }
        const switchedView = this.spectating !== spectating;
        if (switchedView) {
            this.spectating = spectating;
            for (const [mesh, materials] of this.materials) mesh.material = spectating ? materials.solid : materials.ghost;
        }
        const first = this.sampleDistance === null || switchedView;
        this.sampleAge += dt;
        if (!first && rival.distance !== this.sampleDistance) {
            this.speed = MathUtils.clamp((rival.distance - this.sampleDistance) / this.sampleAge, 0, 100);
            this.sampleAge = 0;
        }
        this.sampleDistance = rival.distance;

        const estimated = rival.distance + this.speed * Math.min(this.sampleAge, sampleHold);
        // Keep the rival in view while the HUD reports the actual distance.
        const z = spectating ? 0 : MathUtils.clamp(localMetres - estimated - .35, -visibleLead, visibleTrail);
        const side = rival.x > 1.5 ? -1 : 1;
        const x = !spectating && Math.abs(rival.x - localX) < runnerClearance ? localX + side * runnerClearance : rival.x;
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
