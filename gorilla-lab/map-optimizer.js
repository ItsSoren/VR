import { parseMap } from './map-format.js';
import { terrainHeight } from './terrain-edit.js';

const encoder = new TextEncoder();
const byteLength = (value) => encoder.encode(typeof value === 'string' ? value : JSON.stringify(value)).length;

export function estimateTerrainTriangles(piece) {
  const terrain = piece?.terrain;
  if (!terrain) return 0;
  const detail = Number.isFinite(terrain.detail) ? terrain.detail : 1;
  const aspect = Math.max(piece.w || 1, piece.d || 1) / Math.max(0.01, Math.min(piece.w || 1, piece.d || 1));
  const baseCells = Math.max(1, Math.round(detail * detail * Math.min(4, Math.max(1, aspect * 0.25))));
  const cellDetailEntries = Array.isArray(terrain.cellDetail) ? terrain.cellDetail : [];
  const subdivs = cellDetailEntries.reduce((sum, entry) => {
    const lvl = Array.isArray(entry) ? Number(entry[1]) : 0;
    const clamped = Number.isFinite(lvl) ? Math.max(0, Math.min(4, Math.floor(lvl))) : 0;
    const side = 1 << clamped;
    return sum + (side * side - 1);
  }, 0);
  const holes = (Array.isArray(terrain.holes) ? terrain.holes.length : 0)
    + (Array.isArray(terrain.subHoles) ? terrain.subHoles.length : 0);
  const triHoles = Array.isArray(terrain.triHoles) ? terrain.triHoles.length : 0;
  const thicknessMul = terrain.thickness > 0 ? 2 : 1;
  return Math.max(0, ((Math.max(detail * detail, baseCells) + subdivs - holes) * 2 - triHoles) * thicknessMul);
}

function approxDataUrlBytes(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return 0;
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return dataUrl.length;
  const payload = dataUrl.length - comma - 1;
  return Math.round(payload * 0.75);
}

function dataUrlMime(dataUrl) {
  if (typeof dataUrl !== 'string') return '';
  const match = /^data:([^;,]+)/i.exec(dataUrl);
  return match ? match[1].toLowerCase() : '';
}

export function analyzeMap(map) {
  const src = typeof map === 'string' ? JSON.parse(map) : map;
  const pieces = Array.isArray(src?.pieces) ? src.pieces : [];
  const entities = Array.isArray(src?.entities) ? src.entities : [];
  const totalBytes = byteLength(src ?? {});

  let texturesBytes = 0;
  let normalMapsBytes = 0;
  let modelsBytes = 0;
  let piecesBytes = 0;
  const seenDataUrls = new Map();
  const warnings = [];
  const terrains = [];

  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p || typeof p !== 'object') continue;
    piecesBytes += byteLength(p);

    if (typeof p.texture === 'string' && p.texture.startsWith('data:')) {
      const len = p.texture.length;
      texturesBytes += len;
      const mime = dataUrlMime(p.texture);
      const rawBytes = approxDataUrlBytes(p.texture);
      if (rawBytes > 350 * 1024) {
        warnings.push({
          code: 'heavy-texture',
          severity: 'warn',
          pieceIndex: i,
          message: `Texture lourde sur « ${p.name ?? i + 1} » (${(rawBytes / 1024).toFixed(0)} Ko, ${mime || 'image'}).`,
        });
      }
      seenDataUrls.set(p.texture, (seenDataUrls.get(p.texture) ?? 0) + 1);
    }

    if (typeof p.normalMap === 'string' && p.normalMap.startsWith('data:')) {
      const len = p.normalMap.length;
      normalMapsBytes += len;
      const mime = dataUrlMime(p.normalMap);
      const rawBytes = approxDataUrlBytes(p.normalMap);
      if (mime === 'image/png' && rawBytes > 200 * 1024) {
        warnings.push({
          code: 'heavy-normal-png',
          severity: 'warn',
          pieceIndex: i,
          message: `NormalMap PNG lourde sur « ${p.name ?? i + 1} » (${(rawBytes / 1024).toFixed(0)} Ko). Convertir en WebP recommandé.`,
        });
      }
      seenDataUrls.set(p.normalMap, (seenDataUrls.get(p.normalMap) ?? 0) + 1);
    }

    if (p.model) {
      modelsBytes += byteLength(p.model);
      if (Array.isArray(p.model.parts)) {
        for (const part of p.model.parts) {
          if (typeof part?.texture === 'string' && part.texture.startsWith('data:')) {
            texturesBytes += part.texture.length;
            seenDataUrls.set(part.texture, (seenDataUrls.get(part.texture) ?? 0) + 1);
          }
        }
      }
    }

    if (p.terrain) {
      terrains.push(p);
      const tris = estimateTerrainTriangles(p);
      const maxSpan = Math.max(p.w || 0, p.d || 0);
      if (tris > 4000 && maxSpan < 32) {
        warnings.push({
          code: 'over-subdivided-terrain',
          severity: 'warn',
          pieceIndex: i,
          message: `Terrain « ${p.name ?? i + 1} » très subdivisé (~${tris} tris pour ${maxSpan.toFixed(1)} m).`,
        });
      }
    }
  }

  if (typeof src?.environment?.skyImage === 'string' && src.environment.skyImage.startsWith('data:')) {
    texturesBytes += src.environment.skyImage.length;
    seenDataUrls.set(src.environment.skyImage, (seenDataUrls.get(src.environment.skyImage) ?? 0) + 1);
  }

  let duplicateBytes = 0;
  let duplicateCount = 0;
  for (const [url, count] of seenDataUrls) {
    if (count > 1) {
      duplicateCount += count - 1;
      duplicateBytes += url.length * (count - 1);
    }
  }
  if (duplicateCount > 0) {
    warnings.push({
      code: 'duplicate-data-urls',
      severity: 'info',
      message: `${duplicateCount} image(s) dupliquée(s) (~${(duplicateBytes / 1024).toFixed(0)} Ko répétés).`,
    });
  }

  if (terrains.length > 0 && entities.length > 0) {
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (!e || !Number.isFinite(e.x) || !Number.isFinite(e.y) || !Number.isFinite(e.z)) continue;
      for (const t of terrains) {
        const hw = (t.w || 0) * 0.5;
        const hd = (t.d || 0) * 0.5;
        if (Math.abs(e.x - t.x) <= hw && Math.abs(e.z - t.z) <= hd) {
          let groundY;
          try {
            groundY = terrainHeight(t, e.x, e.z);
          } catch {
            groundY = t.y;
          }
          if (!Number.isFinite(groundY)) groundY = t.y;
          if (Number.isFinite(groundY) && groundY - e.y > 10) {
            warnings.push({
              code: 'buried-entity',
              severity: 'warn',
              entityIndex: i,
              message: `Entité « ${e.name ?? e.id ?? i + 1} » enfouie ${(groundY - e.y).toFixed(1)} m sous « ${t.name ?? 'terrain'} ».`,
            });
          }
          break;
        }
      }
    }
  }

  const environmentBytes = src?.environment ? byteLength(src.environment) : 0;
  const entitiesBytes = entities.length ? byteLength(entities) : 0;
  const audioBytes = (src?.soundZones ? byteLength(src.soundZones) : 0) + (src?.soundAssets ? byteLength(src.soundAssets) : 0);
  const otherBytes = Math.max(0, totalBytes - piecesBytes - environmentBytes - entitiesBytes - audioBytes);

  return {
    totalBytes,
    breakdown: {
      piecesBytes,
      texturesBytes,
      normalMapsBytes,
      modelsBytes,
      environmentBytes,
      entitiesBytes,
      audioBytes,
      otherBytes,
      duplicateBytes,
    },
    warnings,
  };
}

export async function browserCompressImage(dataUrl, { maxSize = 512, quality = 0.82 } = {}) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return dataUrl;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || 1) * scale));
        const h = Math.max(1, Math.round((img.height || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(dataUrl);
        ctx.drawImage(img, 0, 0, w, h);
        const webp = canvas.toDataURL('image/webp', quality);
        resolve(webp && webp.startsWith('data:image/webp') && webp.length < dataUrl.length ? webp : dataUrl);
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function optimizeMap(map, { compressImage, maxSize = 512 } = {}) {
  const rawString = typeof map === 'string' ? map : JSON.stringify(map);
  const beforeBytes = byteLength(rawString);
  const working = parseMap(typeof map === 'string' ? JSON.parse(map) : map);
  const actions = [];

  if (typeof map === 'string' && map.includes('\n')) {
    actions.push('JSON minifié (retrait des indentations et espaces superflus)');
  }

  let compressedCount = 0;
  let compressedSaved = 0;
  const compressor = typeof compressImage === 'function' ? compressImage : null;
  if (compressor) {
    const cache = new Map();
    const runCompress = async (dataUrl, kind) => {
      const key = `${kind}:${dataUrl}`;
      if (cache.has(key)) return cache.get(key);
      const next = await compressor(dataUrl, { kind, maxSize });
      const chosen = typeof next === 'string' && next.length > 0 && next.length < dataUrl.length ? next : dataUrl;
      cache.set(key, chosen);
      return chosen;
    };

    for (const p of working.pieces) {
      if (typeof p.normalMap === 'string' && /^data:image\/png;base64,/i.test(p.normalMap)) {
        const before = p.normalMap.length;
        const next = await runCompress(p.normalMap, 'normalMap');
        if (next.length < before) {
          p.normalMap = next;
          compressedCount++;
          compressedSaved += before - next.length;
        }
      }
      if (typeof p.texture === 'string' && /^data:image\/png;base64,/i.test(p.texture)) {
        const before = p.texture.length;
        const next = await runCompress(p.texture, 'texture');
        if (next.length < before) {
          p.texture = next;
          compressedCount++;
          compressedSaved += before - next.length;
        }
      }
    }
  }

  if (compressedCount > 0) {
    actions.push(`${compressedCount} image(s) PNG compressée(s) en WebP (-${(compressedSaved / 1024).toFixed(0)} Ko)`);
  }

  const normalized = parseMap(working);
  const afterBytes = byteLength(JSON.stringify(normalized));
  const savedBytes = Math.max(0, beforeBytes - afterBytes);
  const { warnings } = analyzeMap(normalized);

  if (savedBytes > 0 && actions.length === 0) {
    actions.push('Nettoyage JSON sans perte');
  }

  return {
    map: normalized,
    beforeBytes,
    afterBytes,
    savedBytes,
    actions,
    warnings,
  };
}
