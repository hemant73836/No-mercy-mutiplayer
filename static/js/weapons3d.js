import * as THREE from '../vendor/three.module.min.js';

const M = {
  olive: new THREE.MeshStandardMaterial({ color: '#6b7e3e', roughness: 0.52, metalness: 0.16 }),
  oliveDark: new THREE.MeshStandardMaterial({ color: '#4d5c2b', roughness: 0.6, metalness: 0.12 }),
  blackMetal: new THREE.MeshStandardMaterial({ color: '#1b1f24', roughness: 0.38, metalness: 0.78 }),
  gunMetal: new THREE.MeshStandardMaterial({ color: '#39404a', roughness: 0.34, metalness: 0.82 }),
  steel: new THREE.MeshStandardMaterial({ color: '#7a8391', roughness: 0.28, metalness: 0.88 }),
  brass: new THREE.MeshStandardMaterial({ color: '#d4a644', roughness: 0.32, metalness: 0.85 }),
  wood: new THREE.MeshStandardMaterial({ color: '#8f4c24', roughness: 0.65, metalness: 0.06 }),
  woodDark: new THREE.MeshStandardMaterial({ color: '#5e3116', roughness: 0.7, metalness: 0.05 }),
  whiteBody: new THREE.MeshStandardMaterial({ color: '#eceff4', roughness: 0.36, metalness: 0.18 }),
  lens: new THREE.MeshStandardMaterial({ color: '#183a4a', roughness: 0.08, metalness: 0.92, emissive: '#0e2d3b' }),
  redDot: new THREE.MeshBasicMaterial({ color: '#ff3838' }),
  sleeve: new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.82, metalness: 0.05 }),
  cuff: new THREE.MeshStandardMaterial({ color: '#eef2f6', roughness: 0.62, metalness: 0.05 }),
  glove: new THREE.MeshStandardMaterial({ color: '#242930', roughness: 0.74, metalness: 0.12 }),
};

function box(w, h, d, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}

function cyl(rt, rb, h, seg, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}

export function buildWeaponMesh(weaponId) {
  const g = new THREE.Group();
  // Weapon points forward along -Z
  if (weaponId === 'sniper') {
    // Olive AWP chassis + thumbhole stock + cheek riser + buttpad
    g.add(box(0.068, 0.088, 0.44, M.olive, 0, -0.008, 0.02));
    g.add(box(0.062, 0.042, 0.24, M.oliveDark, 0, -0.015, -0.22)); // forend
    g.add(box(0.056, 0.045, 0.22, M.olive, 0, 0.006, 0.31)); // stock top bridge
    g.add(box(0.052, 0.036, 0.18, M.olive, 0, -0.072, 0.32)); // stock lower strut
    g.add(box(0.058, 0.112, 0.055, M.olive, 0, -0.034, 0.42)); // rear stock
    g.add(box(0.06, 0.118, 0.025, M.blackMetal, 0, -0.034, 0.46)); // rubber buttpad
    g.add(box(0.056, 0.022, 0.12, M.blackMetal, 0, 0.034, 0.33)); // cheek rest
    g.add(box(0.048, 0.078, 0.056, M.blackMetal, 0, -0.078, 0.14, 0.26, 0, 0)); // grip
    g.add(box(0.042, 0.082, 0.095, M.blackMetal, 0, -0.088, -0.04)); // magazine
    g.add(box(0.044, 0.012, 0.098, M.steel, 0, -0.13, -0.04)); // mag baseplate
    // Free-float fluted barrel + slotted muzzle brake
    g.add(cyl(0.017, 0.02, 0.64, 12, M.blackMetal, 0, 0.026, -0.44, Math.PI / 2, 0, 0));
    g.add(box(0.038, 0.036, 0.072, M.gunMetal, 0, 0.026, -0.76));
    g.add(box(0.042, 0.016, 0.015, M.blackMetal, 0, 0.026, -0.755));
    // Folded bipod legs under forend
    g.add(box(0.056, 0.022, 0.04, M.blackMetal, 0, -0.044, -0.31));
    g.add(cyl(0.008, 0.008, 0.18, 8, M.steel, -0.028, -0.048, -0.22, Math.PI / 2, 0, 0));
    g.add(cyl(0.008, 0.008, 0.18, 8, M.steel, 0.028, -0.048, -0.22, Math.PI / 2, 0, 0));
    // Picatinny rail + dual-ring olive/black sniper scope + turrets
    g.add(box(0.034, 0.02, 0.22, M.blackMetal, 0, 0.048, -0.01));
    g.add(cyl(0.027, 0.027, 0.024, 12, M.blackMetal, 0, 0.095, -0.06, Math.PI / 2, 0, 0));
    g.add(cyl(0.027, 0.027, 0.024, 12, M.blackMetal, 0, 0.095, 0.05, Math.PI / 2, 0, 0));
    g.add(cyl(0.022, 0.022, 0.24, 14, M.blackMetal, 0, 0.095, 0.0, Math.PI / 2, 0, 0));
    g.add(cyl(0.038, 0.024, 0.12, 16, M.olive, 0, 0.095, -0.155, Math.PI / 2, 0, 0));
    g.add(cyl(0.033, 0.024, 0.095, 16, M.olive, 0, 0.095, 0.14, -Math.PI / 2, 0, 0));
    g.add(cyl(0.031, 0.031, 0.01, 14, M.lens, 0, 0.095, 0.188, Math.PI / 2, 0, 0));
    g.add(cyl(0.036, 0.036, 0.01, 14, M.lens, 0, 0.095, -0.215, Math.PI / 2, 0, 0));
    // Elevation & windage turrets + bolt handle
    g.add(cyl(0.014, 0.014, 0.022, 10, M.blackMetal, 0, 0.122, -0.005));
    g.add(cyl(0.013, 0.013, 0.02, 10, M.blackMetal, 0.026, 0.095, -0.005, 0, 0, Math.PI / 2));
    g.add(cyl(0.007, 0.007, 0.048, 8, M.steel, 0.038, 0.032, 0.08, 0, 0, Math.PI / 2));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 8), M.blackMetal)).position.set(0.062, 0.032, 0.08);
  } else if (weaponId === 'ar') {
    // Matte black M4/MK18 receiver + quad-rail handguard + STANAG mag
    g.add(box(0.056, 0.086, 0.27, M.blackMetal, 0, 0, 0.02));
    g.add(box(0.052, 0.072, 0.26, M.gunMetal, 0, 0.008, -0.25)); // rail handguard
    // Quad rail ribs along handguard
    for (let rz = -0.15; rz >= -0.35; rz -= 0.04) {
      g.add(box(0.058, 0.014, 0.016, M.blackMetal, 0, 0.008, rz));
      g.add(box(0.022, 0.078, 0.016, M.blackMetal, 0, 0.008, rz));
    }
    // Angled foregrip
    g.add(box(0.034, 0.052, 0.085, M.blackMetal, 0, -0.046, -0.24, -0.45, 0, 0));
    // Barrel + gas block + flash hider
    g.add(cyl(0.013, 0.014, 0.24, 12, M.blackMetal, 0, 0.01, -0.46, Math.PI / 2, 0, 0));
    g.add(box(0.028, 0.044, 0.035, M.steel, 0, 0.018, -0.41)); // front sight / gas block
    g.add(cyl(0.019, 0.017, 0.056, 10, M.gunMetal, 0, 0.01, -0.58, Math.PI / 2, 0, 0));
    // Pistol grip + trigger guard
    g.add(box(0.042, 0.112, 0.052, M.blackMetal, 0, -0.074, 0.11, 0.26, 0, 0));
    g.add(box(0.016, 0.008, 0.055, M.blackMetal, 0, -0.055, 0.045));
    // Curved STANAG magazine
    g.add(box(0.036, 0.12, 0.066, M.gunMetal, 0, -0.085, -0.055, -0.1, 0, 0));
    g.add(box(0.035, 0.09, 0.064, M.gunMetal, 0, -0.165, -0.075, -0.26, 0, 0));
    g.add(box(0.04, 0.014, 0.068, M.blackMetal, 0, -0.205, -0.088, -0.26, 0, 0));
    // Buffer tube + crane buttstock
    g.add(cyl(0.017, 0.017, 0.22, 10, M.gunMetal, 0, 0.01, 0.24, Math.PI / 2, 0, 0));
    g.add(box(0.052, 0.112, 0.13, M.blackMetal, 0, -0.012, 0.34));
    g.add(box(0.054, 0.118, 0.02, M.gunMetal, 0, -0.012, 0.405));
    // Top Picatinny rail + Holographic sight with lens + red dot
    g.add(box(0.032, 0.014, 0.40, M.steel, 0, 0.048, -0.08));
    g.add(box(0.044, 0.052, 0.085, M.blackMetal, 0, 0.078, 0.01));
    g.add(box(0.034, 0.034, 0.01, M.lens, 0, 0.082, 0.045));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.004, 6, 6), M.redDot)).position.set(0, 0.082, 0.04);
  } else if (weaponId === 'shotgun') {
    // Sculpted receiver + break lever + trigger guard
    g.add(box(0.054, 0.074, 0.18, M.gunMetal, 0, 0, 0.06));
    g.add(box(0.056, 0.016, 0.06, M.steel, 0, 0.038, 0.11)); // break-action lever
    g.add(box(0.018, 0.01, 0.065, M.blackMetal, 0, -0.048, 0.1));
    // Rich walnut stock + dark buttplate + angled wrist
    g.add(box(0.046, 0.062, 0.13, M.wood, 0, -0.022, 0.19, 0.22, 0, 0));
    g.add(box(0.048, 0.098, 0.22, M.wood, 0, -0.056, 0.34, 0.12, 0, 0));
    g.add(box(0.05, 0.104, 0.022, M.woodDark, 0, -0.068, 0.45, 0.12, 0, 0));
    // Walnut forend + twin side-by-side steel barrels + ventilated rib + brass bead sight
    g.add(box(0.054, 0.048, 0.24, M.wood, 0, -0.016, -0.15));
    g.add(cyl(0.017, 0.018, 0.58, 12, M.steel, -0.018, 0.022, -0.30, Math.PI / 2, 0, 0));
    g.add(cyl(0.017, 0.018, 0.58, 12, M.steel, 0.018, 0.022, -0.30, Math.PI / 2, 0, 0));
    g.add(box(0.012, 0.014, 0.54, M.blackMetal, 0, 0.037, -0.30));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.0055, 8, 8), M.brass)).position.set(0, 0.048, -0.56);
  } else {
    // KRISS Vector white/black compact SMG
    g.add(box(0.064, 0.056, 0.31, M.whiteBody, 0, 0.016, -0.01)); // upper housing
    g.add(box(0.058, 0.088, 0.17, M.whiteBody, 0, -0.048, -0.075, -0.18, 0, 0)); // Super-V magwell
    g.add(box(0.066, 0.046, 0.15, M.blackMetal, 0, 0.02, 0.04)); // black ejection side plate
    // Ventilated barrel shroud + short threaded barrel
    g.add(box(0.044, 0.044, 0.09, M.blackMetal, 0, 0.012, -0.19));
    g.add(cyl(0.013, 0.014, 0.12, 10, M.gunMetal, 0, 0.012, -0.26, Math.PI / 2, 0, 0));
    // Pistol grip + extended angled stick mag
    g.add(box(0.042, 0.12, 0.052, M.blackMetal, 0, -0.086, 0.095, 0.24, 0, 0));
    g.add(box(0.034, 0.19, 0.046, M.blackMetal, 0, -0.135, -0.09, -0.18, 0, 0));
    g.add(box(0.038, 0.016, 0.05, M.steel, 0, -0.225, -0.106, -0.18, 0, 0));
    // Folding skeleton stock
    g.add(box(0.026, 0.022, 0.22, M.blackMetal, 0, 0.016, 0.23));
    g.add(box(0.022, 0.018, 0.20, M.blackMetal, 0, -0.048, 0.23, -0.18, 0, 0));
    g.add(box(0.04, 0.108, 0.036, M.whiteBody, 0, -0.022, 0.34));
    // Top rail + compact reflex red-dot
    g.add(box(0.03, 0.012, 0.24, M.steel, 0, 0.048, -0.02));
    g.add(box(0.036, 0.036, 0.056, M.blackMetal, 0, 0.068, -0.01));
    g.add(box(0.026, 0.024, 0.008, M.lens, 0, 0.072, 0.016));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.0035, 6, 6), M.redDot)).position.set(0, 0.072, 0.012);
  }
  return g;
}

export function buildFirstPersonRig(weaponId) {
  const root = new THREE.Group();
  const gun = buildWeaponMesh(weaponId);
  gun.position.set(0, 0, 0);
  root.add(gun);

  // Right arm (sleeve + white cuff + gloved hand holding grip)
  const rArm = new THREE.Group();
  rArm.add(box(0.085, 0.085, 0.34, M.sleeve, 0.05, -0.11, 0.34, -0.15, -0.18, 0));
  rArm.add(box(0.076, 0.076, 0.05, M.cuff, 0.02, -0.09, 0.17, -0.15, -0.18, 0));
  rArm.add(box(0.065, 0.07, 0.085, M.glove, 0.0, -0.07, 0.11));
  root.add(rArm);

  // Left support arm reaching forward under forend
  const lArm = new THREE.Group();
  lArm.add(box(0.08, 0.08, 0.34, M.sleeve, -0.14, -0.12, 0.10, -0.22, 0.42, 0));
  lArm.add(box(0.072, 0.072, 0.048, M.cuff, -0.065, -0.085, -0.05, -0.22, 0.42, 0));
  lArm.add(box(0.065, 0.058, 0.085, M.glove, -0.01, -0.055, -0.13));
  root.add(lArm);

  // Starburst 3D Muzzle Flash at barrel tip
  const flashMat = new THREE.MeshBasicMaterial({
    color: '#ffcf66',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const flash = new THREE.Group();
  const f1 = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 6), flashMat);
  f1.rotation.x = -Math.PI / 2;
  f1.position.z = -0.06;
  const f2 = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), flashMat);
  const f3 = f2.clone();
  f3.rotation.z = Math.PI / 4;
  flash.add(f1, f2, f3);

  const muzzleZ = weaponId === 'sniper' ? -0.81 : weaponId === 'ar' ? -0.62 : weaponId === 'shotgun' ? -0.60 : -0.34;
  flash.position.set(0, 0.022, muzzleZ);
  flash.userData.mat = flashMat;
  root.add(flash);

  return { root, flash };
}

export function buildThirdPersonPlayer(team, weaponId, name, skin = 'default', tag = '') {
  const root = new THREE.Group();

  let teamHex = team === 'blue' ? '#2e7cf6' : team === 'red' ? '#e64545' : '#53624e';
  let accentHex = team === 'blue' ? '#70a8ff' : team === 'red' ? '#ff8585' : '#d49a35';
  let armorHex = '#20252c';

  if (team === 'ffa') {
    if (skin === 'recon') {
      teamHex = '#335c81';
      accentHex = '#38bdf8';
      armorHex = '#1e293b';
    } else if (skin === 'heavy') {
      teamHex = '#9c7848';
      accentHex = '#eab308';
      armorHex = '#3b3328';
    } else if (skin === 'ghost') {
      teamHex = '#2b2d34';
      accentHex = '#f43f5e';
      armorHex = '#14161a';
    }
  }

  const torsoMat = new THREE.MeshStandardMaterial({ color: teamHex, roughness: 0.65, metalness: 0.1 });
  const armorMat = new THREE.MeshStandardMaterial({ color: armorHex, roughness: 0.58, metalness: 0.28 });
  const headMat = new THREE.MeshStandardMaterial({ color: '#d8b494', roughness: 0.72, metalness: 0.02 });
  const helmMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.45, metalness: 0.22 });

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Legs
  const legW = skin === 'heavy' ? 0.21 : 0.18;
  const legL = box(legW, 0.74, 0.21, armorMat, -0.13, 0.37, 0);
  const legR = box(legW, 0.74, 0.21, armorMat, 0.13, 0.37, 0);
  legL.castShadow = true;
  legR.castShadow = true;
  bodyGroup.add(legL, legR);

  // Torso + tactical vest (heavier shoulder pads for 'heavy', sleek rig for 'ghost')
  const torsoW = skin === 'heavy' ? 0.52 : 0.46;
  const torso = box(torsoW, 0.62, 0.27, torsoMat, 0, 1.05, 0);
  torso.castShadow = true;
  const vest = box(torsoW + 0.03, 0.44, 0.30, armorMat, 0, 1.08, 0);
  bodyGroup.add(torso, vest);
  if (skin === 'heavy') {
    bodyGroup.add(box(0.16, 0.22, 0.26, helmMat, -0.32, 1.28, 0));
    bodyGroup.add(box(0.16, 0.22, 0.26, helmMat, 0.32, 1.28, 0));
  } else if (skin === 'recon') {
    bodyGroup.add(box(0.28, 0.32, 0.12, armorMat, 0, 1.1, 0.18)); // tactical backpack
  }

  // Head + Helmet / Hood (aligned with server headshot sphere around y = 1.57)
  const head = box(0.28, 0.30, 0.28, headMat, 0, 1.54, 0);
  head.castShadow = true;
  const helmet = box(0.32, skin === 'ghost' ? 0.22 : 0.16, 0.32, helmMat, 0, skin === 'ghost' ? 1.63 : 1.65, 0);
  const visorMat = skin === 'ghost' ? helmMat : armorMat;
  const visor = box(0.26, 0.08, 0.05, visorMat, 0, 1.58, -0.14);
  bodyGroup.add(head, helmet, visor);

  // Arms + Weapon pivot (rotates with pitch)
  const aimGroup = new THREE.Group();
  aimGroup.position.set(0, 1.28, 0);
  bodyGroup.add(aimGroup);

  const armR = box(0.13, 0.13, 0.44, torsoMat, 0.26, -0.05, -0.16);
  const armL = box(0.13, 0.13, 0.40, torsoMat, -0.22, -0.06, -0.18, 0, -0.35, 0);
  aimGroup.add(armR, armL);

  const weaponHolder = new THREE.Group();
  weaponHolder.position.set(0.16, -0.05, -0.32);
  let weaponMesh = buildWeaponMesh(weaponId);
  weaponMesh.scale.setScalar(0.95);
  weaponHolder.add(weaponMesh);
  aimGroup.add(weaponHolder);

  // Floating Nameplate sprite
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 300;
  labelCanvas.height = 64;
  const ctx = labelCanvas.getContext('2d');
  const tex = new THREE.CanvasTexture(labelCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(spriteMat);
  sprite.position.set(0, 2.08, 0);
  sprite.scale.set(1.75, 0.38, 1);
  root.add(sprite);

  let lastKey = '';
  const drawLabel = (playerName, hp, playerTeam, playerTag = '') => {
    const key = `${playerName}|${hp}|${playerTeam}|${playerTag}`;
    if (key === lastKey) return;
    lastKey = key;
    const text = playerTag ? `[${playerTag}] ${playerName}` : playerName;
    ctx.clearRect(0, 0, 300, 64);
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.fillText(text, 151, 28);
    ctx.fillStyle = playerTeam === 'blue' ? '#60a5fa' : playerTeam === 'red' ? '#f87171' : '#f3f4f6';
    ctx.fillText(text, 150, 27);
    // Tiny HP bar
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(90, 36, 120, 9);
    const pct = Math.max(0, Math.min(1, hp / 100));
    ctx.fillStyle = pct > 0.4 ? '#4ade80' : '#f87171';
    ctx.fillRect(92, 38, 116 * pct, 5);
    tex.needsUpdate = true;
  };
  drawLabel(name, 100, team, tag);

  return {
    root,
    bodyGroup,
    aimGroup,
    legL,
    legR,
    weaponHolder,
    sprite,
    currentWeapon: weaponId,
    dyingUntil: 0,
    setWeapon(newWid) {
      if (this.currentWeapon === newWid) return;
      this.currentWeapon = newWid;
      this.weaponHolder.clear();
      const nm = buildWeaponMesh(newWid);
      nm.scale.setScalar(0.95);
      this.weaponHolder.add(nm);
    },
    updateLabel(n, hp, tm, tg = '') {
      drawLabel(n, hp, tm, tg);
    },
  };
}

export function renderWeaponThumbnails(weaponIds) {
  const w = 260;
  const h = 150;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(w, h);
  renderer.setPixelRatio(1);

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(34, w / h, 0.1, 20);
  cam.position.set(0.62, 0.24, 0.65);
  cam.lookAt(0, -0.02, -0.05);

  const amb = new THREE.HemisphereLight('#ffffff', '#444444', 1.3);
  const key = new THREE.DirectionalLight('#fff2db', 2.0);
  key.position.set(2, 3, 2);
  scene.add(amb, key);

  const thumbs = {};
  for (const wid of weaponIds) {
    const mesh = buildWeaponMesh(wid);
    mesh.rotation.y = Math.PI * 0.18;
    // Center bounding box cleanly
    const box3 = new THREE.Box3().setFromObject(mesh);
    const center = box3.getCenter(new THREE.Vector3());
    mesh.position.sub(center);
    const size = box3.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    const scale = 0.72 / Math.max(0.2, maxDim);
    mesh.scale.setScalar(scale);

    scene.add(mesh);
    renderer.render(scene, cam);
    thumbs[wid] = renderer.domElement.toDataURL('image/png');
    scene.remove(mesh);
  }
  renderer.dispose();
  return thumbs;
}
