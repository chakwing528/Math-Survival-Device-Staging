import * as THREE from 'three';

// Visual lighting only. Pickups, their beacons, expiry and interaction are not
// owned by this pool. Never remove/hide idle lights: r160 keys shaders by the
// number of visible lights, including when an expiring pickup blinks.
export class PickupLightPool {
    constructor(scene, capacity = 4) {
        if (!Number.isInteger(capacity) || capacity < 0 || capacity > 8) throw new RangeError('Invalid pickup light capacity');
        this.scene = scene;
        this.disposed = false;
        this.active = 0;
        this._position = new THREE.Vector3();
        this.lights = Array.from({ length: capacity }, () => {
            const light = new THREE.PointLight(0xffffff, 0, 22);
            scene.add(light);
            return light;
        });
    }

    update(pickups, cameraPosition) {
        if (this.disposed || !this.lights.length) return;
        // A small stable visual budget; scene=pilot creates zero slots. Sort
        // ties by original array order, not randomly, and do not mutate pickups.
        const candidates = [];
        for (const pickup of pickups) {
            const root = pickup.group;
            if (!root?.parent || !root.visible) continue;
            let visible = true;
            for (let parent = root.parent; parent; parent = parent.parent) if (!parent.visible) { visible = false; break; }
            if (!visible) continue;
            root.getWorldPosition(this._position);
            candidates.push({ pickup, distance: this._position.distanceToSquared(cameraPosition), order: candidates.length });
        }
        candidates.sort((a, b) => a.distance - b.distance || a.order - b.order);
        this.active = Math.min(candidates.length, this.lights.length);
        for (let index = 0; index < this.lights.length; index++) {
            const light = this.lights[index];
            const pickup = candidates[index]?.pickup;
            if (!pickup) { light.intensity = 0; continue; }
            const upgrade = pickup.type === 'UPGRADE';
            light.color.setHex(upgrade ? 0xffcc44 : 0x9fd0ff);
            light.distance = upgrade ? 22 : 12;
            light.intensity = pickup.lightIntensity ?? (upgrade ? 2 : 0.5);
            this._position.set(0, upgrade ? 3 : 2.5, 0);
            light.position.copy(pickup.group.localToWorld(this._position));
        }
    }

    getSnapshot() { return { capacity: this.lights.length, active: this.active }; }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        for (const light of this.lights) { light.removeFromParent(); light.dispose(); }
        this.active = 0;
    }
}
