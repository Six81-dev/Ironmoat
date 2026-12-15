import * as THREE from 'three';

// Pooled particle bursts drawn as one instanced mesh.
export class Effects {
  constructor(scene, capacity = 700) {
    this.capacity = capacity;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    scene.add(this.mesh);
    this.parts = [];
    this.free = [];
    for (let i = 0; i < capacity; i++) {
      this.parts.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, size: 0.1, g: 9 });
      this.free.push(i);
      this.mesh.setColorAt(i, new THREE.Color(1, 1, 1));
    }
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.hideAll();
  }

  hideAll() {
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.capacity; i++) this.mesh.setMatrixAt(i, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  burst(x, y, z, { count = 12, color = 0xffffff, speed = 2, up = 3, size = 0.12, life = 0.8, gravity = 9, spread = 0.2 } = {}) {
    for (let k = 0; k < count && this.free.length; k++) {
      const i = this.free.pop();
      const q = this.parts[i];
      q.alive = true;
      q.p.set(x + (Math.random() - 0.5) * spread, y, z + (Math.random() - 0.5) * spread);
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.6);
      q.v.set(Math.cos(a) * s, up * (0.5 + Math.random() * 0.7), Math.sin(a) * s);
      q.life = 0;
      q.max = life * (0.6 + Math.random() * 0.6);
      q.size = size * (0.6 + Math.random() * 0.8);
      q.g = gravity;
      this.color.set(color);
      this.color.offsetHSL(0, 0, (Math.random() - 0.5) * 0.12);
      this.mesh.setColorAt(i, this.color);
    }
    this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    const d = this.dummy;
    let any = false;
    for (let i = 0; i < this.capacity; i++) {
      const q = this.parts[i];
      if (!q.alive) continue;
      any = true;
      q.life += dt;
      if (q.life >= q.max) {
        q.alive = false;
        this.free.push(i);
        d.scale.setScalar(0);
      } else {
        q.v.y -= q.g * dt;
        q.p.addScaledVector(q.v, dt);
        if (q.p.y < -0.35) {
          q.p.y = -0.35;
          q.v.set(0, 0, 0);
        }
        d.position.copy(q.p);
        d.rotation.set(q.life * 5, q.life * 3, 0);
        d.scale.setScalar(q.size * (1 - q.life / q.max));
      }
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
