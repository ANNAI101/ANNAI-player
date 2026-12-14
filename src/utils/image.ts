import { hash } from './hash';

/** 把封面缩成小尺寸 JPEG data URL，用于持久化与列表展示 */
export async function smallCoverDataUrl(blob: Blob, size = 112, quality = 0.72): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const scale = Math.max(size / bitmap.width, size / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
    bitmap.close?.();
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return null;
  }
}

/**
 * 无内嵌封面时，用文件名种子画一张几何封面（离线、确定性）。
 * 这样「封面取色」对任何文件都能给出氛围色，不会出现一块死板的白。
 */
export function surrogateCover(seed: string, size = 224): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const h = hash(seed);
  const hueA = h % 360;
  const hueB = (hueA + 40 + ((h >> 6) % 80)) % 360;

  ctx.fillStyle = `hsl(${(hueB + 210) % 360} 24% 12%)`;
  ctx.fillRect(0, 0, size, size);

  const g1 = ctx.createRadialGradient(size * 0.3, size * 0.26, 0, size * 0.3, size * 0.26, size * 0.78);
  g1.addColorStop(0, `hsl(${hueA} 70% 60%)`);
  g1.addColorStop(1, `hsla(${hueA} 70% 60% / 0)`);
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, size, size);

  const g2 = ctx.createRadialGradient(size * 0.78, size * 0.8, 0, size * 0.78, size * 0.8, size * 0.72);
  g2.addColorStop(0, `hsl(${hueB} 76% 48%)`);
  g2.addColorStop(1, `hsla(${hueB} 76% 48% / 0)`);
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, size, size);

  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1;
  for (let r = size * 0.1; r < size * 0.72; r += size * 0.032) {
    ctx.beginPath();
    ctx.arc(size * 0.58, size * 0.36, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  return canvas.toDataURL('image/jpeg', 0.82);
}
