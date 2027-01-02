import { normalMapFromSource } from './surface-normal-map.js';

export const maxNormalStrength = 12;

const WORK_SIZE = 512;
const MAX_UNDO = 20;
const MAX_DATA_URL_LENGTH = 1_000_000;
const MIN_NZ = 0.08;
const MAX_TANGENT = Math.sqrt(1 - MIN_NZ * MIN_NZ);

let stylesInjected = false;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function wrapCoord(v, size) {
  const m = v % size;
  return m < 0 ? m + size : m;
}

function decodeNormal(pixels, offset) {
  return [
    (pixels[offset] / 255) * 2 - 1,
    (pixels[offset + 1] / 255) * 2 - 1,
    (pixels[offset + 2] / 255) * 2 - 1,
  ];
}

function normalizeNormal(nx, ny, nz) {
  let len = Math.hypot(nx, ny, nz);
  if (!Number.isFinite(len) || len < 1e-6) return [0, 0, 1];
  let x = nx / len;
  let y = ny / len;
  let z = nz / len;
  if (z < MIN_NZ) {
    z = MIN_NZ;
    const xyLen = Math.hypot(x, y);
    if (xyLen > 1e-6) {
      const scale = MAX_TANGENT / xyLen;
      x *= scale;
      y *= scale;
    } else {
      x = 0;
      y = 0;
      z = 1;
    }
  }
  return [x, y, z];
}

function writeNormal(pixels, offset, nx, ny, nz) {
  const [x, y, z] = normalizeNormal(nx, ny, nz);
  pixels[offset] = clamp(Math.round((x * 0.5 + 0.5) * 255), 0, 255);
  pixels[offset + 1] = clamp(Math.round((y * 0.5 + 0.5) * 255), 0, 255);
  pixels[offset + 2] = clamp(Math.round((z * 0.5 + 0.5) * 255), 0, 255);
  pixels[offset + 3] = 255;
}

function fillFlatNormals(pixels) {
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = 128;
    pixels[i + 1] = 128;
    pixels[i + 2] = 255;
    pixels[i + 3] = 255;
  }
}

export function paintNormalStroke(
  pixels,
  width,
  height,
  x,
  y,
  radius,
  mode,
  strength = 0.6,
  options = {},
) {
  if (!pixels || !width || !height || radius <= 0) return pixels;
  const { seamless = true, dirX = 0, dirY = 0 } = options;
  const s = clamp(Number(strength) || 0, 0, 1);
  if (s <= 0) return pixels;

  const r = Math.max(1, Number(radius));
  const rCeil = Math.ceil(r);
  const cx = Math.round(x);
  const cy = Math.round(y);

  let tiltX = 0;
  let tiltY = 0;
  if (mode === 'tilt') {
    const dirLen = Math.hypot(dirX, dirY);
    if (dirLen < 1e-5) return pixels;
    tiltX = dirX / dirLen;
    tiltY = dirY / dirLen;
  }

  // Snapshot before smoothing so neighbors aren't polluted in-place.
  const source = mode === 'smooth' ? new Uint8ClampedArray(pixels) : pixels;

  const sampleCoord = (px, py) => {
    if (seamless) return [wrapCoord(px, width), wrapCoord(py, height)];
    if (px < 0 || py < 0 || px >= width || py >= height) return null;
    return [px, py];
  };

  for (let dy = -rCeil; dy <= rCeil; dy++) {
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;

      const coords = sampleCoord(cx + dx, cy + dy);
      if (!coords) continue;
      const [px, py] = coords;
      const offset = (py * width + px) * 4;

      const t = dist / r;
      const falloff = (1 - t) * (1 - t);
      const [nx, ny, nz] = decodeNormal(pixels, offset);

      if (mode === 'bump' || mode === 'dent') {
        if (dist < 1e-4) {
          pixels[offset + 3] = 255;
          continue;
        }
        const sign = mode === 'bump' ? 1 : -1;
        const bevel = Math.sin(t * Math.PI);
        const weight = bevel * s * 0.9;
        const ux = (dx / dist) * sign;
        const uy = (dy / dist) * sign;
        writeNormal(pixels, offset, nx + ux * weight, ny + uy * weight, nz);
      } else if (mode === 'tilt') {
        const w = falloff * s * 0.65;
        const tx = nx * (1 - w) + tiltX * 0.85 * w;
        const ty = ny * (1 - w) + tiltY * 0.85 * w;
        const tz = nz * (1 - w) + 0.55 * w;
        writeNormal(pixels, offset, tx, ty, tz);
      } else if (mode === 'smooth') {
        let sumX = 0;
        let sumY = 0;
        let sumZ = 0;
        let count = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const sc = seamless
              ? [wrapCoord(px + ox, width), wrapCoord(py + oy, height)]
              : [clamp(px + ox, 0, width - 1), clamp(py + oy, 0, height - 1)];
            const sOff = (sc[1] * width + sc[0]) * 4;
            const [sx, sy, sz] = decodeNormal(source, sOff);
            sumX += sx;
            sumY += sy;
            sumZ += sz;
            count++;
          }
        }
        const w = falloff * s;
        const ax = sumX / count;
        const ay = sumY / count;
        const az = sumZ / count;
        writeNormal(
          pixels,
          offset,
          nx * (1 - w) + ax * w,
          ny * (1 - w) + ay * w,
          nz * (1 - w) + az * w,
        );
      } else if (mode === 'flatten') {
        const w = falloff * s;
        if (w >= 0.999) {
          pixels[offset] = 128;
          pixels[offset + 1] = 128;
          pixels[offset + 2] = 255;
          pixels[offset + 3] = 255;
        } else {
          writeNormal(
            pixels,
            offset,
            nx * (1 - w),
            ny * (1 - w),
            nz * (1 - w) + w,
          );
        }
      }
    }
  }

  return pixels;
}

export function scaleNormalStrength(pixels, width, height, factor) {
  const f = Math.max(0, Number.isFinite(factor) ? factor : 1);
  const total = Math.min(pixels.length, width * height * 4);
  for (let i = 0; i < total; i += 4) {
    const [nx, ny, nz] = decodeNormal(pixels, i);
    writeNormal(pixels, i, nx * f, ny * f, Math.max(MIN_NZ, nz));
  }
  return pixels;
}

export function invertNormalMap(pixels, width, height) {
  const total = Math.min(pixels.length, width * height * 4);
  for (let i = 0; i < total; i += 4) {
    pixels[i] = 255 - pixels[i];
    pixels[i + 1] = 255 - pixels[i + 1];
    pixels[i + 3] = 255;
  }
  return pixels;
}

export function renderNormalLightingPreview(
  srcPixels,
  dstPixels,
  width,
  height,
  lightDir = [-0.45, 0.55, 0.7],
) {
  const lLen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]) || 1;
  const lx = lightDir[0] / lLen;
  const ly = lightDir[1] / lLen;
  const lz = lightDir[2] / lLen;

  // Blinn-Phong half vector with view = (0, 0, 1)
  const hxRaw = lx;
  const hyRaw = ly;
  const hzRaw = lz + 1;
  const hLen = Math.hypot(hxRaw, hyRaw, hzRaw) || 1;
  const hx = hxRaw / hLen;
  const hy = hyRaw / hLen;
  const hz = hzRaw / hLen;

  const total = Math.min(srcPixels.length, dstPixels.length, width * height * 4);
  for (let i = 0; i < total; i += 4) {
    const [rawX, rawY, rawZ] = decodeNormal(srcPixels, i);
    const [nx, ny, nz] = normalizeNormal(rawX, rawY, rawZ);
    const diff = Math.max(0, nx * lx + ny * ly + nz * lz);
    const ndh = Math.max(0, nx * hx + ny * hy + nz * hz);
    const spec = Math.pow(ndh, 20) * 0.28;
    const shade = clamp(0.14 + diff * 0.78 + spec, 0, 1);
    const v = Math.round(shade * 255);
    dstPixels[i] = v;
    dstPixels[i + 1] = v;
    dstPixels[i + 2] = v;
    dstPixels[i + 3] = 255;
  }
  return dstPixels;
}

function encodeCanvasDataUrl(canvas) {
  let dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    dataUrl = canvas.toDataURL('image/webp', 0.92);
  }
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    dataUrl = canvas.toDataURL('image/webp', 0.8);
  }
  return dataUrl;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Impossible de charger l’image.'));
    img.src = src;
  });
}

function injectStyles() {
  if (stylesInjected || typeof document === 'undefined') return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .es-normal-modal{position:fixed;inset:0;z-index:130;background:rgba(10,12,16,.8);display:flex;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(4px);font-family:inherit}
    .es-normal-window{width:min(960px,100%);max-height:min(94vh,860px);display:flex;flex-direction:column;background:#1e2229;border:1px solid #48505e;border-radius:10px;color:#e6ebf2;box-shadow:0 24px 64px rgba(0,0,0,.6);overflow:hidden}
    .es-normal-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;background:#262b34;border-bottom:1px solid #3c4350}
    .es-normal-head h2{margin:0;font-size:15px;color:#f3c48e}
    .es-normal-body{display:grid;grid-template-columns:minmax(280px,1fr) 290px;gap:14px;padding:14px;overflow-y:auto;align-items:start}
    @media (max-width:780px){.es-normal-body{grid-template-columns:1fr}}
    .es-normal-stage{display:flex;flex-direction:column;gap:8px;align-items:center}
    .es-normal-canvas-wrap{position:relative;width:min(100%,512px);aspect-ratio:1/1;background:#8080ff;border:1px solid #48505e;border-radius:8px;overflow:hidden;touch-action:none;user-select:none}
    .es-normal-canvas-wrap canvas{display:block;width:100%;height:100%;image-rendering:auto;cursor:none}
    .es-normal-cursor{position:absolute;pointer-events:none;border:1.5px solid rgba(255,255,255,.92);border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 0 1px rgba(0,0,0,.65);display:none}
    .es-normal-view-bar{display:flex;flex-wrap:wrap;gap:6px;width:100%;max-width:512px;align-items:center;justify-content:space-between}
    .es-normal-seg{display:inline-flex;border:1px solid #4d5666;border-radius:6px;overflow:hidden}
    .es-normal-seg button{border:0;border-radius:0;background:#2c323d;color:#d6deea;padding:5px 10px;font-size:12px;cursor:pointer}
    .es-normal-seg button.active{background:#d9944a;color:#17181b;font-weight:600}
    .es-normal-light-row{display:flex;flex-wrap:wrap;gap:6px;width:100%;max-width:512px;align-items:center;font-size:11px;color:#adb7c6}
    .es-normal-light-row input[type=range]{flex:1;min-width:110px}
    .es-normal-panel{display:grid;gap:10px}
    .es-normal-box{border:1px solid #343b48;background:#232830;border-radius:6px;padding:9px 10px;display:grid;gap:8px}
    .es-normal-box h3{margin:0;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#e0a35f}
    .es-normal-tools{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
    .es-normal-btn{min-height:30px;padding:4px 9px;font-size:12px;border-radius:5px;border:1px solid #4d5666;background:#2c323d;color:#e6ebf2;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px}
    .es-normal-btn:hover:not(:disabled){background:#38404e}
    .es-normal-btn:disabled{opacity:.45;cursor:not-allowed}
    .es-normal-btn.active{background:#d9944a;border-color:#e6ac68;color:#17181b;font-weight:600}
    .es-normal-btn.primary{background:#d9944a;border-color:#e6ac68;color:#17181b;font-weight:600}
    .es-normal-btn.primary:hover:not(:disabled){background:#e3a25b}
    .es-normal-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
    .es-normal-actions .full{grid-column:1 / -1}
    .es-normal-field{display:grid;gap:3px;font-size:11px;color:#b8c2d0}
    .es-normal-field-head{display:flex;justify-content:space-between;align-items:center}
    .es-normal-field input[type=range]{width:100%}
    .es-normal-strength-row{display:flex;gap:8px;align-items:center}
    .es-normal-strength-row input[type=range]{flex:1}
    .es-normal-strength-row input[type=number]{width:62px;background:#171a20;color:#e6ebf2;border:1px solid #4d5666;border-radius:5px;padding:3px 6px;font-size:12px}
    .es-normal-check{display:flex;align-items:center;gap:7px;font-size:12px;color:#d6deea;cursor:pointer;user-select:none}
    .es-normal-check input{margin:0;width:auto}
    .es-normal-status{font-size:11px;color:#adb7c6;min-height:16px}
    .es-normal-foot{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 14px;background:#262b34;border-top:1px solid #3c4350}
    .es-normal-foot-actions{display:flex;gap:8px}
  `;
  document.head.append(style);
}

const TOOL_OPTIONS = [
  { id: 'bump', label: 'Bosse' },
  { id: 'dent', label: 'Creux' },
  { id: 'tilt', label: 'Sillon' },
  { id: 'smooth', label: 'Lisser' },
  { id: 'flatten', label: 'Aplatir' },
];

export function openNormalMapStudio({
  initialNormalUrl = null,
  sourceTextureUrl = null,
  initialStrength = 1,
  title = 'Normal Map',
  onApply = () => {},
} = {}) {
  injectStyles();

  let currentTool = 'bump';
  let brushRadius = 28;
  let brushStrength = 0.6;
  let seamless = true;
  let viewMode = 'rgb';
  let normalStrength = clamp(Number(initialStrength) || 0, 0, maxNormalStrength);
  let lightAngleDeg = 130;
  let lightElevation = 0.7;
  let lightDir = [-0.45, 0.55, 0.7];
  let undoStack = [];
  let isDrawing = false;
  let isDraggingLight = false;
  let lastDrawX = 0;
  let lastDrawY = 0;

  const workCanvas = document.createElement('canvas');
  workCanvas.width = WORK_SIZE;
  workCanvas.height = WORK_SIZE;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  const workImage = workCtx.createImageData(WORK_SIZE, WORK_SIZE);
  fillFlatNormals(workImage.data);
  workCtx.putImageData(workImage, 0, 0);

  const previewImage = workCtx.createImageData(WORK_SIZE, WORK_SIZE);

  const backdrop = document.createElement('div');
  backdrop.className = 'es-normal-modal';
  backdrop.innerHTML = `
    <section class="es-normal-window" role="dialog" aria-modal="true" aria-label="${String(title).replace(/"/g, '&quot;')}">
      <header class="es-normal-head">
        <h2>${String(title).replace(/</g, '&lt;')} · Studio Normal Map</h2>
        <button type="button" class="es-normal-btn" data-close>Fermer</button>
      </header>
      <div class="es-normal-body">
        <div class="es-normal-stage">
          <div class="es-normal-view-bar">
            <div class="es-normal-seg" role="tablist">
              <button type="button" data-view="rgb" class="active">Normal Map (RVB)</button>
              <button type="button" data-view="lit">Aperçu relief éclairé</button>
            </div>
            <span class="es-normal-status" data-status>512×512 px · Prêt</span>
          </div>
          <div class="es-normal-canvas-wrap" data-wrap>
            <canvas width="${WORK_SIZE}" height="${WORK_SIZE}" data-canvas></canvas>
            <div class="es-normal-cursor" data-cursor></div>
          </div>
          <div class="es-normal-light-row" data-light-row>
            <span>Lumière :</span>
            <button type="button" class="es-normal-btn" data-light-preset="130,0.7">Haut-G</button>
            <button type="button" class="es-normal-btn" data-light-preset="45,0.65">Haut-D</button>
            <button type="button" class="es-normal-btn" data-light-preset="160,0.3">Rasante</button>
            <input type="range" min="0" max="360" step="1" value="${lightAngleDeg}" data-light-angle aria-label="Angle de lumière">
          </div>
        </div>
        <div class="es-normal-panel">
          <div class="es-normal-box">
            <h3>Pinceau relief</h3>
            <div class="es-normal-tools">
              ${TOOL_OPTIONS.map(
                (t) =>
                  `<button type="button" class="es-normal-btn${t.id === currentTool ? ' active' : ''}" data-tool="${t.id}">${t.label}</button>`,
              ).join('')}
            </div>
            <label class="es-normal-field">
              <span class="es-normal-field-head"><span>Rayon</span><span data-radius-val>${brushRadius} px</span></span>
              <input type="range" min="4" max="96" step="1" value="${brushRadius}" data-radius>
            </label>
            <label class="es-normal-field">
              <span class="es-normal-field-head"><span>Force pinceau</span><span data-strength-val>${Math.round(brushStrength * 100)} %</span></span>
              <input type="range" min="0.1" max="1" step="0.02" value="${brushStrength}" data-brush-strength>
            </label>
            <label class="es-normal-check">
              <input type="checkbox" data-seamless checked>
              Répétition sans couture
            </label>
          </div>
          <div class="es-normal-box">
            <h3>Intensité 3D (0 – ${maxNormalStrength})</h3>
            <div class="es-normal-strength-row">
              <input type="range" min="0" max="${maxNormalStrength}" step="0.1" value="${normalStrength}" data-normal-range aria-label="Intensité 3D">
              <input type="number" min="0" max="${maxNormalStrength}" step="0.1" value="${normalStrength}" data-normal-num aria-label="Intensité 3D numérique">
            </div>
          </div>
          <div class="es-normal-box">
            <h3>Actions rapides</h3>
            <div class="es-normal-actions">
              <button type="button" class="es-normal-btn full" data-generate${sourceTextureUrl ? '' : ' disabled'}>Générer depuis texture</button>
              <button type="button" class="es-normal-btn" data-invert>Inverser creux/bosses</button>
              <button type="button" class="es-normal-btn" data-boost>Booster ×1.5</button>
              <button type="button" class="es-normal-btn" data-soften>Adoucir ×0.6</button>
              <button type="button" class="es-normal-btn" data-flat>Plat</button>
              <button type="button" class="es-normal-btn full" data-undo disabled>Annuler</button>
            </div>
          </div>
        </div>
      </div>
      <footer class="es-normal-foot">
        <span class="es-normal-status">Clic gauche : peindre · Clic droit (aperçu) : orienter la lumière</span>
        <div class="es-normal-foot-actions">
          <button type="button" class="es-normal-btn" data-close>Fermer</button>
          <button type="button" class="es-normal-btn primary" data-apply>Appliquer</button>
        </div>
      </footer>
    </section>
  `;

  const displayCanvas = backdrop.querySelector('[data-canvas]');
  const displayCtx = displayCanvas.getContext('2d', { willReadFrequently: true });
  const wrapEl = backdrop.querySelector('[data-wrap]');
  const cursorEl = backdrop.querySelector('[data-cursor]');
  const statusEl = backdrop.querySelector('[data-status]');
  const undoBtn = backdrop.querySelector('[data-undo]');
  const radiusVal = backdrop.querySelector('[data-radius-val]');
  const strengthVal = backdrop.querySelector('[data-strength-val]');
  const normalRange = backdrop.querySelector('[data-normal-range]');
  const normalNum = backdrop.querySelector('[data-normal-num]');
  const lightAngleInput = backdrop.querySelector('[data-light-angle]');

  const setStatus = (msg) => {
    statusEl.textContent = msg;
  };

  const updateLightFromAngles = () => {
    const rad = (lightAngleDeg * Math.PI) / 180;
    const elev = clamp(lightElevation, 0.12, 1);
    const xyScale = Math.sqrt(Math.max(0, 1 - elev * elev));
    lightDir = [Math.cos(rad) * xyScale, -Math.sin(rad) * xyScale, elev];
  };

  const renderDisplay = () => {
    if (viewMode === 'lit') {
      renderNormalLightingPreview(workImage.data, previewImage.data, WORK_SIZE, WORK_SIZE, lightDir);
      displayCtx.putImageData(previewImage, 0, 0);
    } else {
      displayCtx.putImageData(workImage, 0, 0);
    }
  };

  const pushUndo = () => {
    undoStack.push(new Uint8ClampedArray(workImage.data));
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    undoBtn.disabled = undoStack.length === 0;
  };

  const syncNormalToCanvas = () => {
    workCtx.putImageData(workImage, 0, 0);
    renderDisplay();
  };

  const getCanvasPoint = (event) => {
    const rect = displayCanvas.getBoundingClientRect();
    const scaleX = WORK_SIZE / Math.max(1, rect.width);
    const scaleY = WORK_SIZE / Math.max(1, rect.height);
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
      rect,
    };
  };

  const updateCursor = (event) => {
    const rect = displayCanvas.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const diameter = (brushRadius * 2 * rect.width) / WORK_SIZE;
    cursorEl.style.display = 'block';
    cursorEl.style.left = `${px}px`;
    cursorEl.style.top = `${py}px`;
    cursorEl.style.width = `${diameter}px`;
    cursorEl.style.height = `${diameter}px`;
  };

  const applyStrokeSegment = (x0, y0, x1, y1) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(1, brushRadius * 0.28);
    const steps = Math.max(1, Math.ceil(dist / step));
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      paintNormalStroke(
        workImage.data,
        WORK_SIZE,
        WORK_SIZE,
        x0 + dx * f,
        y0 + dy * f,
        brushRadius,
        currentTool,
        brushStrength,
        { seamless, dirX: dx, dirY: dy },
      );
    }
    syncNormalToCanvas();
  };

  const closeModal = () => {
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal();
    }
  };

  // Wire view toggle
  backdrop.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewMode = btn.dataset.view;
      backdrop.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b === btn));
      renderDisplay();
    });
  });

  // Wire light presets & slider
  backdrop.querySelectorAll('[data-light-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [deg, elev] = btn.dataset.lightPreset.split(',').map(Number);
      lightAngleDeg = deg;
      lightElevation = elev;
      lightAngleInput.value = String(deg);
      updateLightFromAngles();
      if (viewMode !== 'lit') {
        viewMode = 'lit';
        backdrop.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === 'lit'));
      }
      renderDisplay();
    });
  });

  lightAngleInput.addEventListener('input', () => {
    lightAngleDeg = Number(lightAngleInput.value);
    updateLightFromAngles();
    if (viewMode === 'lit') renderDisplay();
  });

  // Wire tools
  backdrop.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentTool = btn.dataset.tool;
      backdrop.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  backdrop.querySelector('[data-radius]').addEventListener('input', (e) => {
    brushRadius = Number(e.target.value);
    radiusVal.textContent = `${brushRadius} px`;
  });

  backdrop.querySelector('[data-brush-strength]').addEventListener('input', (e) => {
    brushStrength = Number(e.target.value);
    strengthVal.textContent = `${Math.round(brushStrength * 100)} %`;
  });

  backdrop.querySelector('[data-seamless]').addEventListener('change', (e) => {
    seamless = Boolean(e.target.checked);
  });

  // Sync normal strength controls
  const setStrength = (val) => {
    const clamped = clamp(Number.isFinite(val) ? val : 0, 0, maxNormalStrength);
    normalStrength = Math.round(clamped * 10) / 10;
    normalRange.value = String(normalStrength);
    normalNum.value = String(normalStrength);
  };
  normalRange.addEventListener('input', () => setStrength(Number(normalRange.value)));
  normalNum.addEventListener('input', () => setStrength(Number(normalNum.value)));

  // Quick actions
  backdrop.querySelector('[data-generate]').addEventListener('click', async () => {
    if (!sourceTextureUrl) return;
    setStatus('Génération depuis texture…');
    try {
      const url = await normalMapFromSource(sourceTextureUrl, { maxSize: WORK_SIZE });
      const img = await loadImage(url);
      pushUndo();
      workCtx.drawImage(img, 0, 0, WORK_SIZE, WORK_SIZE);
      workImage.data.set(workCtx.getImageData(0, 0, WORK_SIZE, WORK_SIZE).data);
      renderDisplay();
      setStatus('Générée depuis la texture.');
    } catch (err) {
      setStatus(err?.message || 'Erreur lors de la génération.');
    }
  });

  backdrop.querySelector('[data-invert]').addEventListener('click', () => {
    pushUndo();
    invertNormalMap(workImage.data, WORK_SIZE, WORK_SIZE);
    syncNormalToCanvas();
    setStatus('Creux et bosses inversés.');
  });

  backdrop.querySelector('[data-boost]').addEventListener('click', () => {
    pushUndo();
    scaleNormalStrength(workImage.data, WORK_SIZE, WORK_SIZE, 1.5);
    syncNormalToCanvas();
    setStatus('Relief renforcé ×1.5.');
  });

  backdrop.querySelector('[data-soften]').addEventListener('click', () => {
    pushUndo();
    scaleNormalStrength(workImage.data, WORK_SIZE, WORK_SIZE, 0.6);
    syncNormalToCanvas();
    setStatus('Relief adouci ×0.6.');
  });

  backdrop.querySelector('[data-flat]').addEventListener('click', () => {
    pushUndo();
    fillFlatNormals(workImage.data);
    syncNormalToCanvas();
    setStatus('Carte réinitialisée à plat.');
  });

  undoBtn.addEventListener('click', () => {
    const prev = undoStack.pop();
    if (!prev) return;
    workImage.data.set(prev);
    undoBtn.disabled = undoStack.length === 0;
    syncNormalToCanvas();
    setStatus('Modification annulée.');
  });

  // Pointer drawing & right-click light dragging
  displayCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

  displayCanvas.addEventListener('pointerdown', (e) => {
    displayCanvas.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    if (e.button === 2) {
      isDraggingLight = true;
      const nx = clamp((pt.x / WORK_SIZE) * 2 - 1, -1, 1);
      const ny = clamp((pt.y / WORK_SIZE) * 2 - 1, -1, 1);
      lightDir = normalizeNormal(nx, ny, 0.55);
      lightAngleDeg = Math.round(((Math.atan2(-ny, nx) * 180) / Math.PI + 360) % 360);
      lightAngleInput.value = String(lightAngleDeg);
      if (viewMode === 'lit') renderDisplay();
      return;
    }
    if (e.button !== 0) return;
    pushUndo();
    isDrawing = true;
    lastDrawX = pt.x;
    lastDrawY = pt.y;
    applyStrokeSegment(pt.x, pt.y, pt.x, pt.y);
  });

  displayCanvas.addEventListener('pointermove', (e) => {
    updateCursor(e);
    const pt = getCanvasPoint(e);
    if (isDraggingLight) {
      const nx = clamp((pt.x / WORK_SIZE) * 2 - 1, -1, 1);
      const ny = clamp((pt.y / WORK_SIZE) * 2 - 1, -1, 1);
      lightDir = normalizeNormal(nx, ny, 0.55);
      lightAngleDeg = Math.round(((Math.atan2(-ny, nx) * 180) / Math.PI + 360) % 360);
      lightAngleInput.value = String(lightAngleDeg);
      if (viewMode === 'lit') renderDisplay();
      return;
    }
    if (!isDrawing) return;
    applyStrokeSegment(lastDrawX, lastDrawY, pt.x, pt.y);
    lastDrawX = pt.x;
    lastDrawY = pt.y;
  });

  const endPointer = () => {
    isDrawing = false;
    isDraggingLight = false;
  };
  displayCanvas.addEventListener('pointerup', endPointer);
  displayCanvas.addEventListener('pointercancel', endPointer);
  wrapEl.addEventListener('pointerleave', () => {
    cursorEl.style.display = 'none';
  });

  // Close & Apply
  backdrop.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', closeModal);
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  backdrop.querySelector('[data-apply]').addEventListener('click', () => {
    workCtx.putImageData(workImage, 0, 0);
    const normalMap = encodeCanvasDataUrl(workCanvas);
    closeModal();
    onApply({ normalMap, normalStrength });
  });

  window.addEventListener('keydown', onKeyDown);
  document.body.append(backdrop);
  updateLightFromAngles();
  renderDisplay();

  // Load initial normal map if provided
  if (initialNormalUrl) {
    setStatus('Chargement de la normal map…');
    loadImage(initialNormalUrl)
      .then((img) => {
        workCtx.drawImage(img, 0, 0, WORK_SIZE, WORK_SIZE);
        workImage.data.set(workCtx.getImageData(0, 0, WORK_SIZE, WORK_SIZE).data);
        renderDisplay();
        setStatus('512×512 px · Prêt');
      })
      .catch(() => {
        setStatus('Impossible de charger la carte initiale (base plate).');
      });
  }

  return { close: closeModal, element: backdrop };
}
