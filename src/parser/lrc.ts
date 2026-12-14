import type { LyricLine, ParsedLyric, Word } from '../types';
import { clamp } from '../utils/format';

/**
 * LRC 解析器
 * - 标准行时间：[mm:ss.xx]
 * - 增强逐字标签：<mm:ss.xx>（A2 / 逐字 LRC 常见写法），也兼容行首标签
 * - 元信息：[ti:] [ar:] [al:] [by:] [offset:]
 * - 没有逐字标签时，按字符均分整行时长做回退，保证「逐字亮起」永远有数据
 */

const LINE_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
const META_TAG = /^\[(ti|ar|al|by|offset):([\s\S]*)\]$/i;

/** 开头常见的制作名单，不该占歌词舞台 */
const CREDIT_LINE =
  /^(作词|作曲|编曲|制作人|制作|演唱|原唱|词|曲|混音|母带|录音|和声|吉他|贝斯|鼓|键盘|弦乐|出品|监制|发行|策划|统筹|op|sp)[^：:]{0,5}\s*[:：]/i;

/** 「王以太：」这类只剩名字的行，也不是歌词 */
const NAME_LINE = /^[^：:]{1,12}\s*[:：]$/;

function toSeconds(min: string, sec: string, frac?: string): number {
  const minPart = Number(min);
  const secPart = Number(sec);
  const fracPart = frac ? Number(frac.padEnd(3, '0')) / 1000 : 0;
  return minPart * 60 + secPart + fracPart;
}

/** 没有下一行时，粗估这一行唱多久 */
function estimateDuration(text: string): number {
  return clamp(text.length * 0.22, 1.2, 6.5);
}

/**
 * 把一行歌词拆成逐字单元。
 * 有 <time> 标签时按标签切块；否则按字符均分。
 */
function buildWords(body: string, start: number, end: number): Word[] {
  const plain = body.replace(WORD_TAG, '');
  if (!plain.trim()) return [];

  const chunks: Array<{ t: number | null; text: string }> = [];
  let cursor = 0;
  let pending: number | null = null;
  let match: RegExpExecArray | null;

  WORD_TAG.lastIndex = 0;
  while ((match = WORD_TAG.exec(body)) !== null) {
    const piece = body.slice(cursor, match.index);
    if (piece) chunks.push({ t: pending, text: piece });
    pending = toSeconds(match[1], match[2], match[3]);
    cursor = match.index + match[0].length;
  }
  const tail = body.slice(cursor);
  if (tail) chunks.push({ t: pending, text: tail });

  const tagged = chunks.some((c) => c.t !== null);

  if (tagged) {
    const span = Math.max(0.2, end - start);
    return chunks.map((c, i) => {
      const raw = c.t ?? start + (i / Math.max(1, chunks.length)) * span;
      return { t: clamp(raw, start, Math.max(start, end)), text: c.text };
    });
  }

  // 回退：按字符均分。中文一个字一个时间点，英文则按字符，观感都可接受。
  const chars = Array.from(plain);
  const span = Math.max(0.6, end - start);
  const step = span / chars.length;
  return chars.map((ch, i) => ({ t: start + i * step, text: ch }));
}

export function parseLrc(raw: string): ParsedLyric {
  const text = raw.replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);

  let offsetMs = 0;
  const meta: ParsedLyric['meta'] = {};

  const timed: Array<{ time: number; body: string }> = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const metaMatch = line.match(META_TAG);
    if (metaMatch) {
      const key = metaMatch[1].toLowerCase();
      const value = metaMatch[2].trim();
      if (key === 'offset') {
        const n = Number(value);
        if (Number.isFinite(n)) offsetMs = n;
      } else if (key === 'ti') meta.title = value;
      else if (key === 'ar') meta.artist = value;
      else if (key === 'al') meta.album = value;
      else if (key === 'by') meta.by = value;
      continue;
    }

    LINE_TAG.lastIndex = 0;
    const stamps: number[] = [];
    let m: RegExpExecArray | null;
    while ((m = LINE_TAG.exec(line)) !== null) {
      stamps.push(toSeconds(m[1], m[2], m[3]));
    }
    if (!stamps.length) continue;

    const body = line.replace(LINE_TAG, '').trim();
    // 前 20 秒里的「作词：xxx」一类名单直接丢掉
    if (stamps[0] < 20 && CREDIT_LINE.test(body)) continue;
    if (NAME_LINE.test(body)) continue;
    for (const time of stamps) timed.push({ time, body });
  }

  timed.sort((a, b) => a.time - b.time);

  // 同一时间点的两行通常是「原文 + 翻译」，合并成一条：第二行作为翻译
  const merged: Array<{ time: number; body: string; translation?: string }> = [];
  for (const entry of timed) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(entry.time - last.time) < 0.04 && entry.body && last.body) {
      if (entry.body !== last.body) {
        last.translation = last.translation ? `${last.translation} / ${entry.body}` : entry.body;
      }
      continue;
    }
    merged.push({ time: entry.time, body: entry.body });
  }

  const result: LyricLine[] = merged.map((entry, i) => {
    const next = merged[i + 1]?.time;
    const end = next !== undefined ? next : entry.time + estimateDuration(entry.body);
    return {
      time: entry.time,
      end,
      text: entry.body.replace(WORD_TAG, ''),
      translation: entry.translation?.replace(WORD_TAG, ''),
      words: buildWords(entry.body, entry.time, end),
    };
  });

  return { lines: result, offsetMs, meta };
}

/** 二分查找当前时间所在行；返回 -1 表示还没到第一句 */
export function findActiveLine(lyricLines: LyricLine[], time: number): number {
  if (!lyricLines.length) return -1;
  let lo = 0;
  let hi = lyricLines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lyricLines[mid].time <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}
