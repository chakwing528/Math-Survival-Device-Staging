import * as THREE from 'three';

// Visual-only pool: two submissions regardless of pellet count. Overflow recycles
// a visual slot, never a bullet/hit/damage calculation. No per-shot GPU resources.
export class TracerPool {
    constructor(scene, capacity = 64) {
        this.capacity = Math.max(1, Math.floor(capacity));
        this.count = 0;
        this.recycle = 0;
        this.disposed = false;
        this.geometry = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
        this.materials = [1, 0.4].map(opacity => new THREE.MeshBasicMaterial({
            color: 0xffffff, transparent: true, opacity,
            blending: THREE.AdditiveBlending, depthWrite: false
        }));
        this.meshes = this.materials.map(material => {
            const mesh = new THREE.InstancedMesh(this.geometry, material, this.capacity);
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.frustumCulled = false;
            mesh.raycast = () => {};
            mesh.count = 0;
            mesh.visible = false;
            // Allocate instanceColor once before the first rendered shot.
            mesh.setColorAt(0, new THREE.Color());
            mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
            scene.add(mesh);
            return mesh;
        });
        this.slots = Array.from({ length: this.capacity }, () => ({
            position: new THREE.Vector3(), rotation: new THREE.Quaternion(),
            color: new THREE.Color(), length: 0, life: 0
        }));
        this._dummy = new THREE.Object3D();
        this._direction = new THREE.Vector3();
        this._up = new THREE.Vector3(0, 1, 0);
        this._color = new THREE.Color();
        this._coreColor = new THREE.Color(0xfffbe0);
    }

    add(from, to, color) {
        if (this.disposed) return false;
        const length = from.distanceTo(to);
        if (!Number.isFinite(length) || length < 0.1) return false;
        const index = this.count < this.capacity ? this.count++ : this.recycle++ % this.capacity;
        const slot = this.slots[index];
        slot.position.copy(from).add(to).multiplyScalar(0.5);
        this._direction.copy(to).sub(from).normalize();
        slot.rotation.setFromUnitVectors(this._up, this._direction);
        slot.color.set(color);
        slot.length = length;
        slot.life = 0.12;
        return true;
    }

    update(dt) {
        if (this.disposed) return;
        for (let index = this.count - 1; index >= 0; index--) {
            const slot = this.slots[index];
            slot.life -= dt;
            if (slot.life <= 0) {
                this.count--;
                this.slots[index] = this.slots[this.count];
                this.slots[this.count] = slot;
            }
        }
        for (let index = 0; index < this.count; index++) {
            const slot = this.slots[index];
            const fade = Math.min(1, slot.life / 0.12);
            this._dummy.position.copy(slot.position);
            this._dummy.quaternion.copy(slot.rotation);
            for (let layer = 0; layer < 2; layer++) {
                const radius = layer === 0 ? 0.025 : 0.1;
                this._dummy.scale.set(radius, slot.length, radius);
                this._dummy.updateMatrix();
                this.meshes[layer].setMatrixAt(index, this._dummy.matrix);
                // Additive RGB fading preserves the translucent glow without a
                // separate material/uniform for each tracer.
                this._color.copy(layer === 0 ? this._coreColor : slot.color).multiplyScalar(fade);
                this.meshes[layer].setColorAt(index, this._color);
            }
        }
        for (const mesh of this.meshes) {
            mesh.count = this.count;
            mesh.visible = this.count > 0;
            if (this.count) {
                mesh.instanceMatrix.needsUpdate = true;
                mesh.instanceColor.needsUpdate = true;
            }
        }
    }

    clear() {
        this.count = 0;
        for (const mesh of this.meshes) { mesh.count = 0; mesh.visible = false; }
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.clear();
        for (const mesh of this.meshes) { mesh.removeFromParent(); mesh.dispose(); }
        this.geometry.dispose();
        for (const material of this.materials) material.dispose();
    }
}
