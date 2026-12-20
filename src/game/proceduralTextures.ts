import * as THREE from 'three';

function hash2D(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createMercuryTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);
  ctx.fillStyle = '#7e7d7b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Broad regolith mottling
  for (let i = 0; i < 420; i++) {
    const x = hash2D(i, 1, 11) * canvas.width;
    const y = hash2D(i, 2, 11) * canvas.height;
    const r = 18 + hash2D(i, 3, 11) * 70;
    const tone = Math.floor(92 + hash2D(i, 4, 11) * 62);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${tone},${tone - 2},${tone - 4},0.28)`);
    g.addColorStop(1, 'rgba(126,125,123,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Impact craters with bright rims and dark floors
  for (let i = 0; i < 240; i++) {
    const x = hash2D(i, 5, 29) * canvas.width;
    const y = hash2D(i, 6, 29) * canvas.height;
    const r = 3 + Math.pow(hash2D(i, 7, 29), 2.4) * 44;
    const floor = Math.floor(66 + hash2D(i, 8, 29) * 38);
    const rim = Math.floor(155 + hash2D(i, 9, 29) * 48);

    const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    g.addColorStop(0, `rgba(${floor},${floor},${floor + 2},0.75)`);
    g.addColorStop(0.7, `rgba(${floor + 14},${floor + 14},${floor + 14},0.5)`);
    g.addColorStop(0.88, `rgba(${rim},${rim - 2},${rim - 5},0.65)`);
    g.addColorStop(1, 'rgba(126,125,123,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Occasional ejecta rays
    if (r > 18 && i % 4 === 0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.strokeStyle = 'rgba(205,202,196,0.22)';
      for (let ray = 0; ray < 9; ray++) {
        const ang = (ray / 9) * Math.PI * 2 + hash2D(i, ray, 5) * 0.5;
        ctx.lineWidth = 1 + hash2D(i, ray, 6) * 2.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * r * 0.85, Math.sin(ang) * r * 0.85);
        ctx.lineTo(Math.cos(ang) * r * (2.2 + hash2D(i, ray, 7) * 1.4), Math.sin(ang) * r * (2.2 + hash2D(i, ray, 7) * 1.4));
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createUranusTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0.0, '#c8f0f5');
  grad.addColorStop(0.18, '#a0dde6');
  grad.addColorStop(0.42, '#78c9d6');
  grad.addColorStop(0.65, '#86d1de');
  grad.addColorStop(0.84, '#6bb8c7');
  grad.addColorStop(1.0, '#bfeaf0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle zonal atmospheric bands
  for (let y = 0; y < canvas.height; y += 6) {
    const wave = Math.sin(y * 0.045) * 0.5 + Math.cos(y * 0.11) * 0.3;
    const alpha = 0.04 + Math.abs(wave) * 0.06;
    ctx.fillStyle = wave > 0 ? `rgba(225,250,255,${alpha})` : `rgba(56,120,136,${alpha})`;
    ctx.fillRect(0, y, canvas.width, 5);
  }

  // Faint methane cloud wisps
  for (let i = 0; i < 90; i++) {
    const x = hash2D(i, 1, 77) * canvas.width;
    const y = hash2D(i, 2, 77) * canvas.height;
    const rw = 50 + hash2D(i, 3, 77) * 140;
    const rh = 3 + hash2D(i, 4, 77) * 10;
    ctx.fillStyle = `rgba(230,252,255,${0.05 + hash2D(i, 5, 77) * 0.08})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rw, rh, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createRingTexture(colorA: string, colorB: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 32);
  const steps = 256;
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    const x = t * canvas.width;
    const w = canvas.width / steps + 1;

    // Cassini & Encke style divisions
    let alpha = 0.85;
    if (t < 0.08) alpha = t / 0.08 * 0.35;
    else if (t > 0.56 && t < 0.63) alpha = 0.06;
    else if (t > 0.84 && t < 0.86) alpha = 0.14;
    else if (t > 0.94) alpha = (1 - t) / 0.06 * 0.55;
    else alpha = 0.45 + 0.4 * Math.sin(t * 95) * Math.cos(t * 23);

    const mix = 0.5 + 0.5 * Math.sin(t * 48 + Math.cos(t * 17) * 1.4);
    ctx.fillStyle = mix > 0.5 ? colorA : colorB;
    ctx.globalAlpha = Math.max(0.03, Math.min(0.95, alpha));
    ctx.fillRect(x, 0, w, canvas.height);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCloudLayerTexture(tint = '#ffffff', density = 0.45): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 256);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const count = Math.floor(260 * density + 80);
  for (let i = 0; i < count; i++) {
    const x = hash2D(i, 1, 91) * canvas.width;
    const y = hash2D(i, 2, 91) * canvas.height;
    const rx = 18 + hash2D(i, 3, 91) * 58;
    const ry = 6 + hash2D(i, 4, 91) * 18;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rx);
    g.addColorStop(0, tint);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.globalAlpha = 0.14 + hash2D(i, 5, 91) * 0.25;
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createTerrainDetailTexture(
  primaryHex: string,
  secondaryHex: string,
  kind: 'rock' | 'dust' | 'ice' | 'grass' | 'metal',
  maxAnisotropy = 4
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, 512, 512);

  if (kind === 'metal') {
    // Deck plating grid
    ctx.strokeStyle = secondaryHex;
    ctx.lineWidth = 3;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let x = 0; x < 512; x += 64) {
      for (let y = 0; y < 512; y += 64) {
        if ((x + y) % 128 === 0) ctx.fillRect(x + 6, y + 6, 52, 52);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x + 4, y + 4, 4, 4);
        ctx.fillRect(x + 56, y + 56, 4, 4);
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
      }
    }
  } else {
    // Organic patches
    for (let i = 0; i < 650; i++) {
      const x = hash2D(i, 1, 33) * 512;
      const y = hash2D(i, 2, 33) * 512;
      const r = 6 + hash2D(i, 3, 33) * 26;
      ctx.globalAlpha = 0.08 + hash2D(i, 4, 33) * 0.22;
      ctx.fillStyle = i % 2 === 0 ? secondaryHex : '#ffffff';
      if (i % 2 !== 0) ctx.globalAlpha *= 0.25;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Fine speckles
    for (let i = 0; i < 2400; i++) {
      const x = hash2D(i, 5, 44) * 512;
      const y = hash2D(i, 6, 44) * 512;
      const sz = 1 + hash2D(i, 7, 44) * 2.5;
      ctx.globalAlpha = kind === 'ice' ? 0.35 : 0.22;
      ctx.fillStyle = i % 3 === 0 ? '#ffffff' : secondaryHex;
      ctx.fillRect(x, y, sz, sz);
    }
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(kind === 'metal' ? 8 : 26, kind === 'metal' ? 8 : 26);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createSoftParticleTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.14)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  g.addColorStop(0, 'rgba(0,0,0,0.6)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

export function createConsoleScreenTexture(title: string, accentHex: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#07111e';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, 244, 116);

  ctx.fillStyle = accentHex;
  ctx.font = 'bold 16px monospace';
  ctx.fillText(title.toUpperCase().slice(0, 18), 16, 30);

  // Waveform / telemetry bars
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 16; x < 236; x += 6) {
    const y = 70 + Math.sin(x * 0.1) * 14 + Math.cos(x * 0.27) * 6;
    if (x === 16) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  for (let i = 0; i < 6; i++) {
    const h = 10 + ((i * 19) % 24);
    ctx.fillStyle = i % 2 === 0 ? accentHex : 'rgba(255,255,255,0.45)';
    ctx.fillRect(18 + i * 36, 112 - h, 24, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGasBandSkyTexture(
  topHex: string,
  midHex: string,
  botHex: string,
  stripeHex: string
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, topHex);
  g.addColorStop(0.5, midHex);
  g.addColorStop(1, botHex);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 512);

  for (let y = 0; y < 512; y += 8) {
    const alpha = 0.08 + Math.abs(Math.sin(y * 0.07)) * 0.18;
    ctx.fillStyle = stripeHex;
    ctx.globalAlpha = alpha;
    ctx.fillRect(0, y, 1024, 3 + (y % 7));
  }
  // Iconic swirl eye for Jupiter-like feel
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = stripeHex;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(320, 340, 88, 34, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createLandingPadTexture(accentHex: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#2b3038';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(256, 256, 224, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#cbd5e1';
  ctx.setLineDash([24, 18]);
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(256, 256, 178, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 170px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', 256, 262);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
