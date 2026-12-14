import type { Palette } from '../types';
import { hash } from './hash';

export const DEFAULT_PALETTE: Palette = {
  accent: '#f0c987',
  mid: '#8d6f55',
  deep: '#141018',
};

function hsl(h: number, s: number, l: number): string {
  return `hsl(${((h % 360) + 360) % 360} ${Math.round(s)}% ${Math.round(l)}%)`;
}

/**
 * 从图片像素里取主色。
 * 做法：按「饱和度² × 明度适中权重」给像素打分，再对色相做圆周加权平均，
 * 比单纯求平均色更不容易得到灰蒙蒙的结果。
 */
function paletteFromPixels(data: Uint8ClampedArray): Palette {
  let wSum = 0;
  let sinSum = 0;
  let cosSum = 0;
  let satSum = 0;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 128) continue;
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (l < 0.06 || l > 0.96) continue;
    const d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

    // 饱和度高、明度靠近中间的点最有「主色」价值
    const weight = Math.pow(s, 2) * Math.max(0.08, 1 - Math.abs(l - 0.52) * 1.6);
    if (weight <= 0.0001) continue;

    let h = 0;
    if (d !== 0) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    const rad = (h * Math.PI) / 180;
    sinSum += Math.sin(rad) * weight;
    cosSum += Math.cos(rad) * weight;
    satSum += s * weight;
    wSum += weight;
  }

  if (wSum < 0.01) return DEFAULT_PALETTE;

  const hue = (Math.atan2(sinSum / wSum, cosSum / wSum) * 180) / Math.PI;
  const sat = Math.min(1, satSum / wSum);
  // 主色不至于太素
  const accentSat = Math.max(0.52, Math.min(0.95, sat * 1.35));

  return {
    accent: hsl(hue, accentSat * 100, 64),
    mid: hsl(hue + 22, accentSat * 55, 44),
    deep: hsl(hue - 14, Math.max(24, accentSat * 42), 9),
  };
}

export async function paletteFromBlob(blob: Blob): Promise<Palette | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const size = 28;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, size, size);
    bitmap.close?.();
    const pixels = ctx.getImageData(0, 0, size, size).data;
    return paletteFromPixels(pixels);
  } catch {
    return null;
  }
}

/** 没有封面时用 seed 生成一套稳定配色 */
export function paletteFromSeed(seed: string): Palette {
  const h = hash(seed);
  const hue = h % 360;
  const sat = 0.55 + ((h >> 7) % 30) / 100;
  return {
    accent: hsl(hue, sat * 100, 66),
    mid: hsl(hue + 26, sat * 60, 42),
    deep: hsl(hue - 10, 38, 8),
  };
}
