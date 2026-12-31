// Shared alpha detection & material configuration for transparent PNG/WebP textures.

export function classifyAlphaPixels(pixels) {
  let transparent = 0;
  let visible = 0;
  let midTranslucent = 0;
  for (let i = 3; i < pixels.length; i += 4) {
    const a = pixels[i];
    if (a < 250) transparent++;
    if (a > 12) {
      visible++;
      if (a > 24 && a < 215) midTranslucent++;
    }
  }
  if (transparent === 0) return 'opaque';
  // Only use blended transparency (depthWrite:false) when a large share of *visible* pixels
  // are genuinely semi-transparent (stained glass, smoke, fog). Anti-aliased foliage, trees,
  // fences, grates, and decals MUST use cutout alphaTest so crossed planes sort cleanly in 3D.
  return visible > 0 && midTranslucent > visible * 0.35 ? 'translucent' : 'cutout';
}

export function detectImageAlpha(image) {
  if (!image || typeof document === 'undefined') return 'opaque';
  const srcW = image.width || image.naturalWidth || 0;
  const srcH = image.height || image.naturalHeight || 0;
  if (srcW <= 0 || srcH <= 0) return 'opaque';
  const w = Math.min(64, srcW);
  const h = Math.min(64, srcH);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) return 'opaque';
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(image, 0, 0, w, h);
    return classifyAlphaPixels(ctx.getImageData(0, 0, w, h).data);
  } catch {
    return 'opaque';
  }
}

export function findAlphaBounds(pixels, width, height, threshold = 8) {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return {x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1};
}

export function applyTextureAlpha(material, mode, doubleSide = 2) {
  if (!material || mode === 'opaque') return false;
  let changed = false;
  const explicitOpacity = typeof material.opacity === 'number' && material.opacity < 1;
  if (mode === 'cutout' && !explicitOpacity) {
    if (material.alphaTest !== 0.45) { material.alphaTest = 0.45; changed = true; }
    if (material.transparent !== false) { material.transparent = false; changed = true; }
    if (material.depthWrite !== true) { material.depthWrite = true; changed = true; }
    if ((material.roughness ?? 0.7) >= 0.6 && (material.metalness ?? 0) < 0.1 && (material.clearcoat ?? 0) < 0.1) {
      if ('envMapIntensity' in material && material.envMapIntensity !== 0) { material.envMapIntensity = 0; changed = true; }
      if ('specularIntensity' in material && material.specularIntensity !== 0.08) { material.specularIntensity = 0.08; changed = true; }
      if (material.roughness < 0.94) { material.roughness = 0.94; changed = true; }
    }
  } else {
    if (!material.transparent) { material.transparent = true; changed = true; }
    if (material.depthWrite !== false) { material.depthWrite = false; changed = true; }
    if (material.alphaTest !== 0.01) { material.alphaTest = 0.01; changed = true; }
  }
  if (material.side !== doubleSide) { material.side = doubleSide; changed = true; }
  if (material.shadowSide !== doubleSide) { material.shadowSide = doubleSide; changed = true; }
  if (changed) material.needsUpdate = true;
  return changed;
}
