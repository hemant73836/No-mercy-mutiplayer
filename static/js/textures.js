import * as THREE from '../vendor/three.module.min.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function noiseFill(ctx, w, h, baseRgb, variance, grainSize = 2) {
  const [r0, g0, b0] = baseRgb;
  ctx.fillStyle = `rgb(${r0},${g0},${b0})`;
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += grainSize) {
    for (let x = 0; x < w; x += grainSize) {
      const n = (Math.random() - 0.5) * 2 * variance;
      const r = Math.max(0, Math.min(255, Math.round(r0 + n)));
      const g = Math.max(0, Math.min(255, Math.round(g0 + n * 0.85)));
      const b = Math.max(0, Math.min(255, Math.round(b0 + n * 0.7)));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x, y, grainSize, grainSize);
    }
  }
}

function wrapTex(canvas, repeatX = 1, repeatY = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createMaterials() {
  // 1. Reddish-brown canyon dirt
  const [cDirt, ctxDirt] = makeCanvas(256, 256);
  noiseFill(ctxDirt, 256, 256, [122, 68, 42], 18, 4);
  for (let i = 0; i < 120; i++) {
    ctxDirt.fillStyle = Math.random() > 0.5 ? 'rgba(84,42,24,0.32)' : 'rgba(158,96,60,0.25)';
    ctxDirt.beginPath();
    ctxDirt.arc(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 8, 0, Math.PI * 2);
    ctxDirt.fill();
  }
  const dirtMat = new THREE.MeshStandardMaterial({
    map: wrapTex(cDirt, 10, 16),
    roughness: 0.94,
    metalness: 0.02,
  });

  // 2. Grass strip
  const [cGrass, ctxGrass] = makeCanvas(256, 256);
  noiseFill(ctxGrass, 256, 256, [88, 114, 48], 16, 4);
  for (let i = 0; i < 180; i++) {
    ctxGrass.fillStyle = Math.random() > 0.5 ? 'rgba(116,142,56,0.35)' : 'rgba(58,82,32,0.35)';
    ctxGrass.fillRect(Math.random() * 256, Math.random() * 256, 3, 7);
  }
  const grassMat = new THREE.MeshStandardMaterial({
    map: wrapTex(cGrass, 6, 14),
    roughness: 0.95,
    metalness: 0.0,
  });

  // 3. Mossy Canyon Cliff Rock
  const [cCliff, ctxCliff] = makeCanvas(256, 256);
  noiseFill(ctxCliff, 256, 256, [118, 98, 72], 22, 4);
  for (let i = 0; i < 32; i++) {
    ctxCliff.fillStyle = i % 3 === 0 ? 'rgba(72,96,52,0.28)' : 'rgba(78,62,46,0.26)';
    ctxCliff.fillRect(0, Math.random() * 256, 256, 4 + Math.random() * 14);
  }
  const cliffMat = new THREE.MeshStandardMaterial({
    map: wrapTex(cCliff, 2, 2),
    roughness: 0.92,
    metalness: 0.04,
  });

  // 4. Industrial Concrete Panels
  const [cConc, ctxConc] = makeCanvas(256, 256);
  noiseFill(ctxConc, 256, 256, [132, 134, 130], 11, 4);
  ctxConc.strokeStyle = 'rgba(70,74,76,0.55)';
  ctxConc.lineWidth = 3;
  ctxConc.strokeRect(2, 2, 252, 252);
  ctxConc.beginPath();
  ctxConc.moveTo(128, 0);
  ctxConc.lineTo(128, 256);
  ctxConc.moveTo(0, 128);
  ctxConc.lineTo(256, 128);
  ctxConc.stroke();
  const concreteMat = new THREE.MeshStandardMaterial({
    map: wrapTex(cConc, 2, 2),
    roughness: 0.85,
    metalness: 0.08,
  });

  // 5. Dark Concrete
  const [cConcD, ctxConcD] = makeCanvas(256, 256);
  noiseFill(ctxConcD, 256, 256, [76, 80, 84], 10, 4);
  ctxConcD.strokeStyle = 'rgba(40,44,48,0.65)';
  ctxConcD.lineWidth = 4;
  ctxConcD.strokeRect(2, 2, 252, 252);
  const concreteDarkMat = new THREE.MeshStandardMaterial({
    map: wrapTex(cConcD, 2, 2),
    roughness: 0.82,
    metalness: 0.14,
  });

  // 6. Bunker Gridded Metal Floor
  const [cFloor, ctxFloor] = makeCanvas(256, 256);
  noiseFill(ctxFloor, 256, 256, [68, 74, 80], 7, 4);
  ctxFloor.strokeStyle = 'rgba(34,38,44,0.85)';
  ctxFloor.lineWidth = 3;
  for (let i = 0; i <= 256; i += 64) {
    ctxFloor.beginPath();
    ctxFloor.moveTo(i, 0);
    ctxFloor.lineTo(i, 256);
    ctxFloor.moveTo(0, i);
    ctxFloor.lineTo(256, i);
    ctxFloor.stroke();
  }
  const metalFloorMat = new THREE.MeshStandardMaterial({
    map: wrapTex(cFloor, 4, 8),
    roughness: 0.55,
    metalness: 0.35,
  });

  // 7. Wooden Crate
  const [cCrate, ctxCrate] = makeCanvas(128, 128);
  noiseFill(ctxCrate, 128, 128, [142, 98, 56], 12, 2);
  ctxCrate.strokeStyle = '#4e331c';
  ctxCrate.lineWidth = 8;
  ctxCrate.strokeRect(4, 4, 120, 120);
  ctxCrate.beginPath();
  ctxCrate.moveTo(8, 8);
  ctxCrate.lineTo(120, 120);
  ctxCrate.moveTo(120, 8);
  ctxCrate.lineTo(8, 120);
  ctxCrate.stroke();
  const crateMat = new THREE.MeshStandardMaterial({
    map: wrapTex(cCrate, 1, 1),
    roughness: 0.86,
    metalness: 0.05,
  });

  // 8. Military Metal Supply Crate
  const [cMetalCrate, ctxMC] = makeCanvas(128, 128);
  noiseFill(ctxMC, 128, 128, [68, 78, 66], 9, 2);
  ctxMC.strokeStyle = '#2d352e';
  ctxMC.lineWidth = 6;
  ctxMC.strokeRect(4, 4, 120, 120);
  ctxMC.fillStyle = '#d49a35';
  ctxMC.fillRect(14, 56, 100, 12);
  const crateMetalMat = new THREE.MeshStandardMaterial({
    map: wrapTex(cMetalCrate, 1, 1),
    roughness: 0.62,
    metalness: 0.35,
  });

  // 9. Glowing Cyan Monitor Screen (Screenshot 2)
  const [cMon, ctxMon] = makeCanvas(256, 256);
  const grad = ctxMon.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#5ef0f5');
  grad.addColorStop(0.5, '#2dc5d4');
  grad.addColorStop(1, '#1e8a9c');
  ctxMon.fillStyle = grad;
  ctxMon.fillRect(0, 0, 256, 256);
  ctxMon.strokeStyle = 'rgba(255,255,255,0.22)';
  ctxMon.lineWidth = 2;
  for (let y = 16; y < 256; y += 18) {
    ctxMon.beginPath();
    ctxMon.moveTo(12, y);
    ctxMon.lineTo(244, y);
    ctxMon.stroke();
  }
  ctxMon.strokeStyle = 'rgba(255,255,255,0.45)';
  ctxMon.lineWidth = 3;
  ctxMon.beginPath();
  ctxMon.moveTo(20, 160);
  ctxMon.lineTo(70, 120);
  ctxMon.lineTo(125, 145);
  ctxMon.lineTo(185, 85);
  ctxMon.lineTo(235, 105);
  ctxMon.stroke();
  const monitorTex = wrapTex(cMon, 1, 1);
  const monitorMat = new THREE.MeshStandardMaterial({
    map: monitorTex,
    emissive: new THREE.Color('#27c8d8'),
    emissiveMap: monitorTex,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.1,
  });

  return {
    dirt: dirtMat,
    grass: grassMat,
    cliff: cliffMat,
    concrete: concreteMat,
    concreteDark: concreteDarkMat,
    metalFloor: metalFloorMat,
    crate: crateMat,
    crateMetal: crateMetalMat,
    monitor: monitorMat,
    pipeYellow: new THREE.MeshStandardMaterial({ color: '#d49b38', roughness: 0.45, metalness: 0.35 }),
    pipeTeal: new THREE.MeshStandardMaterial({ color: '#397478', roughness: 0.5, metalness: 0.35 }),
    wood: new THREE.MeshStandardMaterial({ color: '#7a4829', roughness: 0.88, metalness: 0.04 }),
    foliage: new THREE.MeshStandardMaterial({ color: '#6b943a', roughness: 0.88, metalness: 0.0 }),
    foliageWarm: new THREE.MeshStandardMaterial({ color: '#8ba842', roughness: 0.86, metalness: 0.0 }),
    doorMetal: new THREE.MeshStandardMaterial({ color: '#2b3036', roughness: 0.48, metalness: 0.65 }),
    jerrycan: new THREE.MeshStandardMaterial({ color: '#a89432', roughness: 0.5, metalness: 0.25 }),
  };
}
