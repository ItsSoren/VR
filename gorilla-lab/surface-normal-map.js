export function heightToNormalMap(pixels, width, height, strength = 3, options = {}) {
  const {invert = false, smooth = false} = options;
  const normal = new Uint8ClampedArray(width * height * 4);
  const raw = (x, y) => {
    const wx = ((x % width) + width) % width;
    const wy = ((y % height) + height) % height;
    const index = (wy * width + wx) * 4;
    return (.2126 * pixels[index] + .7152 * pixels[index + 1] + .0722 * pixels[index + 2]) / 255;
  };
  let field = null;
  if (smooth) {
    field = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        field[y * width + x] = (
          raw(x, y) * 4 +
          raw(x - 1, y) + raw(x + 1, y) + raw(x, y - 1) + raw(x, y + 1)
        ) / 8;
      }
    }
  }
  const sample = field
    ? (x, y) => field[(((y % height) + height) % height) * width + (((x % width) + width) % width)]
    : raw;
  const sign = invert ? -1 : 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tl = sample(x - 1, y - 1), t = sample(x, y - 1), tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y), r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1), b = sample(x, y + 1), br = sample(x + 1, y + 1);
      const dx = ((tl + 2 * l + bl) - (tr + 2 * r + br)) * .25 * strength * sign;
      const dy = ((bl + 2 * b + br) - (tl + 2 * t + tr)) * .25 * strength * sign;
      const length = Math.hypot(dx, dy, 1), offset = (y * width + x) * 4;
      normal[offset] = Math.round((dx / length * .5 + .5) * 255);
      normal[offset + 1] = Math.round((dy / length * .5 + .5) * 255);
      normal[offset + 2] = Math.round((1 / length * .5 + .5) * 255);
      normal[offset + 3] = 255;
    }
  }
  return normal;
}

function scaledCanvasFromSource(source, maxSize = 512) {
  const srcW = source.width || source.videoWidth || 1;
  const srcH = source.height || source.videoHeight || 1;
  const scale = Math.min(1, maxSize / Math.max(srcW, srcH));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(srcW * scale));
  canvas.height = Math.max(1, Math.round(srcH * scale));
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return {canvas, context: ctx};
}

function encodeNormalCanvas(canvas, maxBytes = 1_000_000) {
  let source = canvas.toDataURL('image/png');
  if (source.length > maxBytes) source = canvas.toDataURL('image/webp', .92);
  if (source.length > maxBytes) source = canvas.toDataURL('image/webp', .80);
  if (source.length > maxBytes) throw Error('La carte de normales dépasse 1 Mo.');
  return source;
}

export function normalCanvasFromCanvas(sourceCanvas, options = {}) {
  const {strength = 2.6, invert = false, smooth = false, maxSize = 512} = options;
  const {canvas, context} = scaledCanvasFromSource(sourceCanvas, maxSize);
  const {width, height} = canvas;
  const image = context.getImageData(0, 0, width, height);
  image.data.set(heightToNormalMap(image.data, width, height, strength, {invert, smooth}));
  context.putImageData(image, 0, 0);
  return canvas;
}

export function normalMapFromCanvas(sourceCanvas, options = {}) {
  const {maxBytes = 1_000_000} = options;
  return encodeNormalCanvas(normalCanvasFromCanvas(sourceCanvas, options), maxBytes);
}

export async function normalMapFromSource(sourceUrl, options = {}) {
  if (!sourceUrl || typeof sourceUrl !== 'string') throw Error('Aucune texture source à convertir en relief.');
  const img = new Image();
  if (!sourceUrl.startsWith('data:')) img.crossOrigin = 'anonymous';
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(Error('Impossible de charger la texture source.'));
    img.src = sourceUrl;
  });
  return normalMapFromCanvas(img, {smooth: true, ...options});
}

export async function surfaceNormalImage(file, fromHeight, options = {}) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw Error('Choisis un PNG, JPG ou WebP.');
  const bitmap = await createImageBitmap(file, {colorSpaceConversion: 'none'});
  const {canvas, context} = scaledCanvasFromSource(bitmap, options.maxSize ?? 512);
  bitmap.close();
  if (fromHeight) {
    const {width, height} = canvas;
    const image = context.getImageData(0, 0, width, height);
    image.data.set(heightToNormalMap(image.data, width, height, options.strength ?? 3, options));
    context.putImageData(image, 0, 0);
  }
  return encodeNormalCanvas(canvas, options.maxBytes ?? 1_000_000);
}
