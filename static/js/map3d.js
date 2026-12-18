import * as THREE from '../vendor/three.module.min.js';
import { createMaterials } from './textures.js';

export function buildMapScene(scene, mapSpec, isMobile) {
  const mats = createMaterials();

  // Golden-Hour Sunset Sky Dome + Glowing Sun Disc
  const skyGeo = new THREE.SphereGeometry(220, 28, 18);
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 32;
  skyCanvas.height = 256;
  const sctx = skyCanvas.getContext('2d');
  const sgrad = sctx.createLinearGradient(0, 0, 0, 256);
  sgrad.addColorStop(0.0, '#6289ad');
  sgrad.addColorStop(0.24, '#a6b8c4');
  sgrad.addColorStop(0.42, '#f5c78e');
  sgrad.addColorStop(0.55, '#ff9c59');
  sgrad.addColorStop(0.68, '#d97248');
  sgrad.addColorStop(1.0, '#5a3929');
  sctx.fillStyle = sgrad;
  sctx.fillRect(0, 0, 32, 256);
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // Low golden sun disc & soft halo
  const sunPos = new THREE.Vector3(-95, 42, -70);
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(7.5, 16, 12),
    new THREE.MeshBasicMaterial({ color: '#fff3cf', fog: false })
  );
  sunDisc.position.copy(sunPos);
  scene.add(sunDisc);

  const sunHalo = new THREE.Mesh(
    new THREE.SphereGeometry(16, 16, 12),
    new THREE.MeshBasicMaterial({ color: '#ffae52', transparent: true, opacity: 0.28, fog: false, depthWrite: false })
  );
  sunHalo.position.copy(sunPos);
  scene.add(sunHalo);

  scene.fog = new THREE.Fog('#e6a473', 48, 145);

  // Golden-Hour Lighting: Warm Sunlight + Hemisphere + Interior Bunker Lights
  const hemi = new THREE.HemisphereLight('#ffe7be', '#664a34', 1.05);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#ffd89c', 2.05);
  sun.position.set(-42, 34, -30);
  sun.castShadow = true;
  sun.shadow.mapSize.width = isMobile ? 1024 : 2048;
  sun.shadow.mapSize.height = isMobile ? 1024 : 2048;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 145;
  sun.shadow.camera.left = -50;
  sun.shadow.camera.right = 50;
  sun.shadow.camera.top = 50;
  sun.shadow.camera.bottom = -50;
  sun.shadow.bias = -0.0006;
  scene.add(sun);

  // Subtle warm fill light from opposite bounce so dark faces have natural definition
  const fill = new THREE.DirectionalLight('#9ec2e6', 0.35);
  fill.position.set(30, 22, 36);
  scene.add(fill);

  // Ground layers
  // 1. Dirt base covering the outdoor arena
  const groundGeo = new THREE.PlaneGeometry(70, 96);
  const ground = new THREE.Mesh(groundGeo, mats.dirt);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // 2. Grass borders along the canyon edges & mid courtyard edges
  const addGrassStrip = (x, z, w, d) => {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mats.grass);
    g.rotation.x = -Math.PI / 2;
    g.position.set(x, 0.012, z);
    g.receiveShadow = true;
    scene.add(g);
  };
  addGrassStrip(-21.2, 0, 5.2, 76);
  addGrassStrip(-7.4, 0, 3.0, 76);
  addGrassStrip(5.6, -29, 4.0, 18);
  addGrassStrip(5.6, 29, 4.0, 18);

  // 3. Concrete courtyard & Bunker metal tiled floor
  const bunkerFloor = new THREE.Mesh(new THREE.PlaneGeometry(16.2, 40.2), mats.metalFloor);
  bunkerFloor.rotation.x = -Math.PI / 2;
  bunkerFloor.position.set(16, 0.018, 0);
  bunkerFloor.receiveShadow = true;
  scene.add(bunkerFloor);

  const midPad = new THREE.Mesh(new THREE.PlaneGeometry(12.5, 42), mats.concreteDark);
  midPad.rotation.x = -Math.PI / 2;
  midPad.position.set(1.5, 0.01, 0);
  midPad.receiveShadow = true;
  scene.add(midPad);

  // 4. Colliders from shared map_spec.json
  for (const c of mapSpec.colliders) {
    const sx = c.max[0] - c.min[0];
    const sy = c.max[1] - c.min[1];
    const sz = c.max[2] - c.min[2];
    const cx = (c.min[0] + c.max[0]) * 0.5;
    const cy = (c.min[1] + c.max[1]) * 0.5;
    const cz = (c.min[2] + c.max[2]) * 0.5;
    const mat = mats[c.mat] || mats.concrete;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = Boolean(c.castShadow);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // 5. Ramps from map_spec.json (sloped wedge geometry)
  for (const r of mapSpec.ramps) {
    const width = r.maxX - r.minX;
    const length = r.maxZ - r.minZ;
    const hMax = Math.max(r.yStart, r.yEnd);
    const shape = new THREE.Shape();
    if (r.yStart < r.yEnd) {
      shape.moveTo(0, 0);
      shape.lineTo(length, 0);
      shape.lineTo(length, hMax);
      shape.closePath();
    } else {
      shape.moveTo(0, 0);
      shape.lineTo(length, 0);
      shape.lineTo(0, hMax);
      shape.closePath();
    }
    const extrudeGeo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
    // Rotate so extrusion depth maps along X and shape X maps along +Z
    extrudeGeo.rotateY(-Math.PI / 2);
    const rampMesh = new THREE.Mesh(extrudeGeo, mats.metalFloor);
    rampMesh.position.set(r.maxX, 0, r.minZ);
    rampMesh.castShadow = true;
    rampMesh.receiveShadow = true;
    scene.add(rampMesh);

    // Side safety rail / metal trim (from Screenshot 2)
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.25, Math.hypot(length, hMax)), mats.concreteDark);
    const angle = Math.atan2(r.yEnd - r.yStart, length);
    trim.position.set(r.minX + 0.1, (r.yStart + r.yEnd) * 0.5 + 0.1, (r.minZ + r.maxZ) * 0.5);
    trim.rotation.x = -angle;
    scene.add(trim);
  }

  // 6. Industrial Pipes along Bunker Exterior Facade (from Screenshot 1!)
  const addPipe = (x, y, z, rx, ry, rz, len, radius, mat) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 12), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    scene.add(m);
  };
  // Horizontal teal & yellow pipes running along x = 7.75 facade
  addPipe(7.65, 5.2, 0, Math.PI / 2, 0, 0, 38, 0.24, mats.pipeTeal);
  addPipe(7.55, 5.55, 0, Math.PI / 2, 0, 0, 38, 0.14, mats.pipeYellow);
  // Vertical pipe drops at doorway pillars
  addPipe(7.65, 2.7, -11.2, 0, 0, 0, 5.2, 0.22, mats.pipeTeal);
  addPipe(7.55, 2.8, -11.2, 0, 0, 0, 5.5, 0.12, mats.pipeYellow);
  addPipe(7.65, 2.7, 11.2, 0, 0, 0, 5.2, 0.22, mats.pipeTeal);
  addPipe(7.55, 2.8, 11.2, 0, 0, 0, 5.5, 0.12, mats.pipeYellow);

  // Angled concrete buttresses along Bunker exterior
  for (const bz of [-19.4, -7.5, 7.5, 19.4]) {
    const buttress = new THREE.Mesh(new THREE.BoxGeometry(1.1, 6.6, 0.9), mats.concreteDark);
    buttress.position.set(7.6, 3.3, bz);
    buttress.castShadow = true;
    buttress.receiveShadow = true;
    scene.add(buttress);
  }

  // Blast door decorative side panels & security keypads
  for (const dz of [-14.5, 0, 14.5]) {
    const header = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 6.4), mats.doorMetal);
    header.position.set(8.6, 3.85, dz);
    scene.add(header);
    const keypad = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.36, 0.24), mats.monitor);
    keypad.position.set(7.92, 1.45, dz + 3.4);
    scene.add(keypad);
  }

  // 7. Bunker Control Room Glowing Cyan Monitor Walls + Console Desks (Screenshot 2!)
  for (const mz of [-3.4, 3.4]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.2, 5.2), mats.concreteDark);
    frame.position.set(23.82, 3.8, mz);
    scene.add(frame);

    const screen = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.6), mats.monitor);
    screen.rotation.y = -Math.PI / 2;
    screen.position.set(23.66, 3.85, mz);
    scene.add(screen);

    const desk = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.95, 5.0), mats.concreteDark);
    desk.position.set(23.45, 2.25, mz);
    scene.add(desk);
  }

  // Bunker Pendant Lights & PointLights
  const lampPositions = [
    [13.5, 5.8, -12],
    [13.5, 5.8, 0],
    [13.5, 5.8, 12],
    [20.5, 5.8, 0],
  ];
  for (const [lx, ly, lz] of lampPositions) {
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.38, 12), mats.doorMetal);
    shade.position.set(lx, ly, lz);
    scene.add(shade);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 8, 8),
      new THREE.MeshBasicMaterial({ color: '#fff3cc' })
    );
    bulb.position.set(lx, ly - 0.16, lz);
    scene.add(bulb);

    const pt = new THREE.PointLight('#ffdca8', isMobile ? 16 : 22, 18, 1.6);
    pt.position.set(lx, ly - 0.4, lz);
    scene.add(pt);
  }

  // Subtle cyan glow from monitor wall
  const monLight = new THREE.PointLight('#4ae4f5', 14, 15, 1.7);
  monLight.position.set(21.5, 3.9, 0);
  scene.add(monLight);

  // Yellow Jerrycans near ramps (Screenshot 2!)
  for (const [jx, jz] of [[18.0, -14.2], [18.0, 14.2], [11.2, -17.5]]) {
    const jcan = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.58, 0.32), mats.jerrycan);
    jcan.position.set(jx, 0.29, jz);
    jcan.rotation.y = 0.3;
    jcan.castShadow = true;
    scene.add(jcan);
  }

  // 8. Outdoor Canyon Trees & Wooden Archways (Screenshot 1!)
  const addTree = (x, z, scale = 1.0) => {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28 * scale, 0.42 * scale, 5.2 * scale, 7),
      mats.wood
    );
    trunk.position.set(x, 2.6 * scale, z);
    trunk.castShadow = true;
    scene.add(trunk);

    const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1 * scale, 0), mats.foliage);
    crown1.position.set(x, 5.6 * scale, z);
    crown1.castShadow = true;
    scene.add(crown1);

    const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.5 * scale, 0), mats.foliageWarm);
    crown2.position.set(x + 0.9 * scale, 6.2 * scale, z - 0.6 * scale);
    crown2.castShadow = true;
    scene.add(crown2);
  };

  const treeCoords = [
    [-20.5, -28, 1.15],
    [-21.2, -15, 1.0],
    [-20.0, 15, 1.1],
    [-20.8, 28, 1.2],
    [-9.5, -36, 1.0],
    [-9.5, 36, 1.0],
    [13.5, -35, 1.1],
    [13.5, 35, 1.1],
  ];
  for (const [tx, tz, sc] of treeCoords) addTree(tx, tz, sc);

  // Wooden Canyon Overhead Beams / Torii Gate (Screenshot 1!)
  const addArch = (x, z, spanW) => {
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 0.45), mats.wood);
    p1.position.set(x - spanW * 0.5, 2.7, z);
    p1.castShadow = true;
    scene.add(p1);
    const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 0.45), mats.wood);
    p2.position.set(x + spanW * 0.5, 2.7, z);
    p2.castShadow = true;
    scene.add(p2);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(spanW + 1.8, 0.48, 0.55), mats.wood);
    beam.position.set(x, 5.3, z);
    beam.castShadow = true;
    scene.add(beam);
  };
  addArch(-13.5, -24, 11.0);
  addArch(-13.5, 24, 11.0);
}
