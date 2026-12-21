import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function createCanvas(size = 512): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function heightToNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.4): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d')!;
  const out = oCtx.createImageData(w, h);
  const dst = out.data;

  const sample = (x: number, y: number) => {
    const cx = (x + w) % w;
    const cy = (y + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hU = sample(x, y - 1);
      const hD = sample(x, y + 1);
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz);
      const idx = (y * w + x) * 4;
      dst[idx] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  oCtx.putImageData(out, 0, 0);
  return outCanvas;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  maxAniso: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

// Deterministic pseudo-random helper for repeatable realistic grime
function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createWallTextures(maxAniso: number): PbrTextureSet {
  const size = 512;
  const rand = seededRand(1337);
  const { canvas: colorC, ctx: cCtx } = createCanvas(size);
  const { canvas: heightC, ctx: hCtx } = createCanvas(size);
  const { canvas: roughC, ctx: rCtx } = createCanvas(size);

  // Base institutional damp concrete/plaster
  cCtx.fillStyle = '#2b302d';
  cCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  // Lower wainscoting tile band
  cCtx.fillStyle = '#1e2422';
  cCtx.fillRect(0, size * 0.56, size, size * 0.44);
  cCtx.fillStyle = '#131615';
  cCtx.fillRect(0, size * 0.54, size, 10);
  hCtx.fillStyle = '#9a9a9a';
  hCtx.fillRect(0, size * 0.54, size, 10);

  // Tile grid lines on lower half
  cCtx.strokeStyle = 'rgba(10, 12, 11, 0.75)';
  cCtx.lineWidth = 2;
  hCtx.strokeStyle = '#383838';
  hCtx.lineWidth = 2;
  for (let x = 0; x <= size; x += 64) {
    cCtx.beginPath();
    cCtx.moveTo(x, size * 0.56);
    cCtx.lineTo(x, size);
    cCtx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(x, size * 0.56);
    hCtx.lineTo(x, size);
    hCtx.stroke();
  }
  for (let y = Math.floor(size * 0.56); y <= size; y += 64) {
    cCtx.beginPath();
    cCtx.moveTo(0, y);
    cCtx.lineTo(size, y);
    cCtx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(0, y);
    hCtx.lineTo(size, y);
    hCtx.stroke();
  }

  // Peeling plaster patches & moisture stains
  for (let i = 0; i < 480; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 4 + rand() * 30;
    const dark = rand() > 0.45;
    cCtx.fillStyle = dark
      ? `rgba(14, 16, 15, ${0.06 + rand() * 0.14})`
      : `rgba(88, 92, 82, ${0.04 + rand() * 0.08})`;
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();

    hCtx.fillStyle = dark ? 'rgba(40,40,40,0.18)' : 'rgba(200,200,200,0.12)';
    hCtx.beginPath();
    hCtx.arc(x, y, r * 0.75, 0, Math.PI * 2);
    hCtx.fill();

    // Wet streaks have lower roughness (darker in roughness map)
    if (dark && rand() > 0.65) {
      rCtx.fillStyle = 'rgba(70,70,70,0.28)';
      rCtx.fillRect(x - 3, y, 6, r * 1.8);
    }
  }

  // Vertical water/rust drips from top
  for (let i = 0; i < 36; i++) {
    const x = rand() * size;
    const len = 60 + rand() * 240;
    const grad = cCtx.createLinearGradient(x, 0, x, len);
    grad.addColorStop(0, 'rgba(18, 13, 10, 0.55)');
    grad.addColorStop(1, 'rgba(18, 13, 10, 0)');
    cCtx.fillStyle = grad;
    cCtx.fillRect(x, 0, 3 + rand() * 8, len);
  }

  // Hairline cracks
  cCtx.strokeStyle = 'rgba(10, 10, 10, 0.6)';
  hCtx.strokeStyle = '#181818';
  for (let c = 0; c < 14; c++) {
    let cx = rand() * size;
    let cy = rand() * size * 0.6;
    cCtx.lineWidth = 1 + rand() * 1.4;
    hCtx.lineWidth = cCtx.lineWidth;
    cCtx.beginPath();
    hCtx.beginPath();
    cCtx.moveTo(cx, cy);
    hCtx.moveTo(cx, cy);
    for (let s = 0; s < 8; s++) {
      cx += (rand() - 0.5) * 28;
      cy += rand() * 24;
      cCtx.lineTo(cx, cy);
      hCtx.lineTo(cx, cy);
    }
    cCtx.stroke();
    hCtx.stroke();
  }

  const normalC = heightToNormalCanvas(heightC, 2.8);
  return {
    map: finalizeTexture(colorC, true, 1, 1, maxAniso),
    normalMap: finalizeTexture(normalC, false, 1, 1, maxAniso),
    roughnessMap: finalizeTexture(roughC, false, 1, 1, maxAniso),
  };
}

export function createFloorTextures(maxAniso: number): PbrTextureSet {
  const size = 512;
  const rand = seededRand(9001);
  const { canvas: colorC, ctx: cCtx } = createCanvas(size);
  const { canvas: heightC, ctx: hCtx } = createCanvas(size);
  const { canvas: roughC, ctx: rCtx } = createCanvas(size);

  const tile = 64;
  for (let y = 0; y < size; y += tile) {
    for (let x = 0; x < size; x += tile) {
      const alt = ((x / tile) + (y / tile)) % 2 === 0;
      const shade = alt ? 32 : 24;
      const jitter = Math.floor((rand() - 0.5) * 8);
      cCtx.fillStyle = `rgb(${shade + jitter}, ${shade + jitter + 2}, ${shade + jitter})`;
      cCtx.fillRect(x, y, tile, tile);

      hCtx.fillStyle = alt ? '#888888' : '#808080';
      hCtx.fillRect(x, y, tile, tile);

      rCtx.fillStyle = alt ? '#b8b8b8' : '#c8c8c8';
      rCtx.fillRect(x, y, tile, tile);
    }
  }

  // Grout seams
  cCtx.strokeStyle = '#0d0e0d';
  cCtx.lineWidth = 3;
  hCtx.strokeStyle = '#252525';
  hCtx.lineWidth = 3;
  for (let i = 0; i <= size; i += tile) {
    cCtx.beginPath();
    cCtx.moveTo(i, 0);
    cCtx.lineTo(i, size);
    cCtx.stroke();
    cCtx.beginPath();
    cCtx.moveTo(0, i);
    cCtx.lineTo(size, i);
    cCtx.stroke();

    hCtx.beginPath();
    hCtx.moveTo(i, 0);
    hCtx.lineTo(i, size);
    hCtx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(0, i);
    hCtx.lineTo(size, i);
    hCtx.stroke();
  }

  // Scuffs, dust, and glossy damp puddles
  for (let i = 0; i < 320; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 6 + rand() * 26;
    cCtx.fillStyle = `rgba(10, 11, 10, ${0.08 + rand() * 0.14})`;
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();
  }

  // Glossy puddles for realistic specular flashlight bounce
  for (let p = 0; p < 8; p++) {
    const px = rand() * size;
    const py = rand() * size;
    const pr = 24 + rand() * 44;
    rCtx.fillStyle = 'rgba(28, 28, 28, 0.85)';
    rCtx.beginPath();
    rCtx.ellipse(px, py, pr, pr * 0.72, rand() * Math.PI, 0, Math.PI * 2);
    rCtx.fill();

    cCtx.fillStyle = 'rgba(8, 12, 14, 0.35)';
    cCtx.beginPath();
    cCtx.ellipse(px, py, pr, pr * 0.72, 0, 0, Math.PI * 2);
    cCtx.fill();
  }

  const normalC = heightToNormalCanvas(heightC, 2.2);
  return {
    map: finalizeTexture(colorC, true, 24, 24, maxAniso),
    normalMap: finalizeTexture(normalC, false, 24, 24, maxAniso),
    roughnessMap: finalizeTexture(roughC, false, 24, 24, maxAniso),
  };
}

export function createMetalTextures(maxAniso: number, baseHex = '#373c40', rust = true): PbrTextureSet {
  const size = 256;
  const rand = seededRand(4242);
  const { canvas: colorC, ctx: cCtx } = createCanvas(size);
  const { canvas: heightC, ctx: hCtx } = createCanvas(size);
  const { canvas: roughC, ctx: rCtx } = createCanvas(size);

  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#686868';
  rCtx.fillRect(0, 0, size, size);

  // Brushed horizontal streaks
  for (let i = 0; i < 400; i++) {
    const y = rand() * size;
    const x = rand() * size;
    const w = 20 + rand() * 80;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
    cCtx.fillRect(x, y, w, 1.5);
  }

  if (rust) {
    for (let i = 0; i < 55; i++) {
      const rx = rand() * size;
      const ry = rand() * size;
      const rr = 4 + rand() * 18;
      cCtx.fillStyle = `rgba(92, 42, 20, ${0.14 + rand() * 0.25})`;
      cCtx.beginPath();
      cCtx.arc(rx, ry, rr, 0, Math.PI * 2);
      cCtx.fill();

      rCtx.fillStyle = 'rgba(225, 225, 225, 0.55)';
      rCtx.beginPath();
      rCtx.arc(rx, ry, rr, 0, Math.PI * 2);
      rCtx.fill();

      hCtx.fillStyle = 'rgba(55, 55, 55, 0.45)';
      hCtx.beginPath();
      hCtx.arc(rx, ry, rr, 0, Math.PI * 2);
      hCtx.fill();
    }
  }

  const normalC = heightToNormalCanvas(heightC, 2.0);
  return {
    map: finalizeTexture(colorC, true, 1, 1, maxAniso),
    normalMap: finalizeTexture(normalC, false, 1, 1, maxAniso),
    roughnessMap: finalizeTexture(roughC, false, 1, 1, maxAniso),
  };
}

export function createBloodDecalTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = createCanvas(256);
  const rand = seededRand(666);
  ctx.clearRect(0, 0, 256, 256);

  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 96);
  grad.addColorStop(0, 'rgba(72, 4, 6, 0.92)');
  grad.addColorStop(0.55, 'rgba(54, 4, 6, 0.72)');
  grad.addColorStop(1, 'rgba(30, 2, 4, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 28; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = 35 + rand() * 75;
    const r = 4 + rand() * 14;
    ctx.fillStyle = `rgba(66, 6, 8, ${0.4 + rand() * 0.45})`;
    ctx.beginPath();
    ctx.arc(128 + Math.cos(angle) * dist, 128 + Math.sin(angle) * dist, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createCeilingTextures(maxAniso: number): PbrTextureSet {
  const size = 256;
  const rand = seededRand(777);
  const { canvas: colorC, ctx: cCtx } = createCanvas(size);
  const { canvas: heightC, ctx: hCtx } = createCanvas(size);
  const { canvas: roughC, ctx: rCtx } = createCanvas(size);

  cCtx.fillStyle = '#15181a';
  cCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e0e0e0';
  rCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 32) {
    cCtx.fillStyle = '#0c0e10';
    cCtx.fillRect(0, y, size, 3);
    hCtx.fillStyle = '#303030';
    hCtx.fillRect(0, y, size, 3);
  }
  for (let i = 0; i < 80; i++) {
    const x = rand() * size;
    const y = rand() * size;
    cCtx.fillStyle = 'rgba(10,12,10,0.22)';
    cCtx.beginPath();
    cCtx.arc(x, y, 8 + rand() * 20, 0, Math.PI * 2);
    cCtx.fill();
  }

  const normalC = heightToNormalCanvas(heightC, 1.8);
  return {
    map: finalizeTexture(colorC, true, 24, 24, maxAniso),
    normalMap: finalizeTexture(normalC, false, 24, 24, maxAniso),
    roughnessMap: finalizeTexture(roughC, false, 24, 24, maxAniso),
  };
}

export function createCctvStandbyTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 512;
  const h = 320;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Phosphor CRT deep green-black backdrop
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, w * 0.7);
  bg.addColorStop(0, '#0a261e');
  bg.addColorStop(1, '#030a08');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Perspective corridor wireframe graphic
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.beginPath();
  ctx.moveTo(18, 18);
  ctx.lineTo(w * 0.36, h * 0.36);
  ctx.moveTo(w - 18, 18);
  ctx.lineTo(w * 0.64, h * 0.36);
  ctx.moveTo(18, h - 18);
  ctx.lineTo(w * 0.36, h * 0.64);
  ctx.moveTo(w - 18, h - 18);
  ctx.lineTo(w * 0.64, h * 0.64);
  ctx.strokeRect(w * 0.36, h * 0.36, w * 0.28, h * 0.28);
  ctx.stroke();

  // Horizontal CRT scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  for (let y = 0; y < h; y += 4) {
    ctx.fillRect(0, y, w, 2);
  }

  // Crisp terminal label
  ctx.fillStyle = '#6ee7b7';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('WARDEN CCTV · LINK READY', 34, 54);
  ctx.fillStyle = 'rgba(110, 231, 183, 0.72)';
  ctx.font = '15px monospace';
  ctx.fillText('CH 01-05 // PRESS [E] TO VIEW PATROL FEED', 34, h - 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}
