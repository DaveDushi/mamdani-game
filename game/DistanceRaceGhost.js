import { Color, MathUtils, Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import { loadOutfit } from './Cast.js';
import { RunnerModel } from './RunnerModel.js';
import { raceSeatColors } from './DistanceRaceColors.js';

const sampleHold = .25;
const visibleLead = 18;
const visibleTrail = .5;
const runnerClearance = 1.15;
const groupSpacing = 3.6;
const markerGeometry = new RingGeometry(.43, .52, 24);

export function separateGhosts(rivals, localMetres) {
    const ordered = [...rivals].sort(([a, first], [b, second]) => second.distance - first.distance || a - b);
    let rear = visibleTrail;
    for (let i = ordered.length - 1; i >= 0; i--) {
        const [seat, rival] = ordered[i];
        const z = MathUtils.clamp(localMetres - rival.distance - .35, -visibleLead + i * groupSpacing, rear);
        ordered[i] = [seat, rival, z];
        rear = z - groupSpacing;
    }
    return ordered;
}

export class DistanceRaceGhost {
    constructor(scene, mayor, seat = 0) {
        this.rig = new RunnerModel(mayor);
        this.rig.wear(false, false, false);
        this.root = this.rig.root;
        this.root.scale.setScalar(1.1);
        this.outfit = 'default';
        this.outfitLoads = new Map();
        this.materials = new Map();
        this.spectating = false;
        this.tint = new Color(raceSeatColors[seat]);
        this.styleMesh(this.root);
        this.marker = new Mesh(markerGeometry, new MeshBasicMaterial({
            color: this.tint, transparent: true, opacity: .9, depthWrite: false, toneMapped: false
        }));
        this.marker.rotation.x = -Math.PI / 2;
        this.root.add(this.marker);
        this.seat = seat;
        scene.add(this.root);
        this.hide();
    }

    assignSeat(seat) {
        if (this.seat === seat) return;
        this.seat = seat;
        this.tint.set(raceSeatColors[seat]);
        this.marker.material.color.copy(this.tint);
        for (const materials of this.materials.values()) this.tintMaterials(materials);
        this.hide();
    }

    tintMaterials({ solid, ghost }) {
        ghost.color?.copy(solid.color).lerp(this.tint, .14);
        ghost.emissive?.copy(solid.emissive).lerp(this.tint, .13);
    }

    styleMesh(root) {
        root.traverse(mesh => {
            if (!mesh.isMesh) return;
            const solid = mesh.material;
            const ghost = solid.clone();
            const materials = { solid, ghost };
            this.tintMaterials(materials);
            ghost.transparent = true;
            ghost.opacity *= .84;
            ghost.depthWrite = false;
            this.materials.set(mesh, materials);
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
        this.place(dt, 0, 0, rival, true);
        return this.root;
    }

    update(dt, localMetres, localX, rival, depth) {
        this.place(dt, localMetres, localX, rival, false, depth);
    }

    place(dt, localMetres, localX, rival, spectating, depth) {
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
        const z = spectating ? 0 : depth ?? MathUtils.clamp(localMetres - estimated - .35, -visibleLead, visibleTrail);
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
        this.marker.visible = !spectating;
        this.marker.position.y = (.04 - position.y) / this.root.scale.y;
        this.phase = (this.phase + dt * (10 + Math.min(this.speed, 50) * .06)) % (2 * Math.PI);
        this.slide = MathUtils.damp(this.slide, Number(rival.slide), 24, dt);
        this.rig.pose(this.phase, this.slide, MathUtils.smoothstep(position.y, .03, .23), x - position.x);
    }
}
