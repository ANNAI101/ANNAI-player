import type { AudioMeta } from '../types';

/**
 * 极简 ID3v2 读取器（只做本项目需要的三件事）：标题、歌手、专辑、内嵌封面(APIC)。
 * 说明：
 * - 只解析文件头部若干 MB，不会把整个音频读进内存；
 * - 没有 ID3 头（wav / flac / 纯裸流）时直接返回空对象，由调用方回退到文件名；
 * - 任何异常都吞掉，返回已解析到的字段，绝不让一个坏文件拖垮批量导入。
 */

const MAX_HEADER_BYTES = 4 * 1024 * 1024;

function syncSafe(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function uint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0
  );
}

function latin1(bytes: Uint8Array, start = 0, end = bytes.length): string {
  let out = '';
  for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

function decodeUtf16(bytes: Uint8Array): string {
  let start = 0;
  let littleEndian = true;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    littleEndian = true;
    start = 2;
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    littleEndian = false;
    start = 2;
  }
  try {
    return new TextDecoder(littleEndian ? 'utf-16le' : 'utf-16be').decode(bytes.subarray(start));
  } catch {
    return '';
  }
}

/** 解码一个文本帧：首字节是编码标识 */
function decodeTextFrame(data: Uint8Array): string {
  if (!data.length) return '';
  const encoding = data[0];
  const body = data.subarray(1);
  let text = '';
  try {
    if (encoding === 0) text = latin1(body);
    else if (encoding === 3) text = new TextDecoder('utf-8').decode(body);
    else if (encoding === 1) text = decodeUtf16(body);
    else if (encoding === 2) text = new TextDecoder('utf-16be').decode(body);
  } catch {
    text = '';
  }
  return text.replace(/\u0000/g, '').trim();
}

/** 解析 APIC / PIC 帧，取出图片 Blob */
function parsePictureFrame(data: Uint8Array, isV22: boolean): Blob | null {
  if (data.length < 4) return null;
  const encoding = data[0];
  let i = 1;

  let mime = '';
  if (isV22) {
    // v2.2 用 3 字符图片格式（如 JPG / PNG）
    mime = latin1(data, i, i + 3).toLowerCase();
    mime = mime.includes('png') ? 'image/png' : 'image/jpeg';
    i += 3;
  } else {
    let start = i;
    while (i < data.length && data[i] !== 0) i++;
    mime = latin1(data, start, i);
    i++; // 跳过 0 终止符
  }

  i += 1; // 图片类型（封面 / 封底 / 艺人照…）本处不区分
  if (i >= data.length) return null;

  // 描述文本：UTF-16 时以双字节 0 结束
  if (encoding === 1 || encoding === 2) {
    while (i + 1 < data.length && !(data[i] === 0 && data[i + 1] === 0)) i += 2;
    i += 2;
  } else {
    while (i < data.length && data[i] !== 0) i++;
    i += 1;
  }

  if (i >= data.length) return null;
  const image = data.subarray(i);
  if (image.length < 64) return null;

  const type = mime && mime.includes('/') ? mime : 'image/jpeg';
  try {
    // 复制到独立 ArrayBuffer：subarray 的底层缓冲可能是 SharedArrayBuffer，
    // 不能直接交给 Blob 构造函数
    const copy = new Uint8Array(image.byteLength);
    copy.set(image);
    return new Blob([copy], { type });
  } catch {
    return null;
  }
}

export async function readAudioMeta(file: File): Promise<AudioMeta> {
  const meta: AudioMeta = {};
  let bytes: Uint8Array;

  try {
    const head = await file.slice(0, Math.min(file.size, MAX_HEADER_BYTES)).arrayBuffer();
    bytes = new Uint8Array(head);
  } catch {
    return meta;
  }

  if (bytes.length < 10) return meta;
  // "ID3"
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return meta;

  const version = bytes[3];
  const flags = bytes[5];
  const tagSize = syncSafe(bytes, 6);
  const limit = Math.min(bytes.length, 10 + tagSize);
  let pos = 10;

  try {
    if (flags & 0x40) {
      // 扩展头
      pos += version === 4 ? syncSafe(bytes, pos) : 4 + uint32(bytes, pos);
    }

    const isV22 = version === 2;
    const idLen = isV22 ? 3 : 4;
    const headerLen = isV22 ? 6 : 10;

    while (pos + headerLen <= limit) {
      let id = '';
      for (let k = 0; k < idLen; k++) id += String.fromCharCode(bytes[pos + k]);
      if (!/^[A-Z0-9]{3,4}$/.test(id)) break;

      const size = isV22
        ? (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5]
        : version === 4
          ? syncSafe(bytes, pos + 4)
          : uint32(bytes, pos + 4);

      const start = pos + headerLen;
      if (size <= 0 || start + size > limit) break;

      const body = bytes.subarray(start, start + size);

      if (id === 'TIT2' || id === 'TT2') meta.title = decodeTextFrame(body) || meta.title;
      else if (id === 'TPE1' || id === 'TP1') meta.artist = decodeTextFrame(body) || meta.artist;
      else if (id === 'TALB' || id === 'TAL') meta.album = decodeTextFrame(body) || meta.album;
      else if ((id === 'APIC' || id === 'PIC') && !meta.cover) {
        const cover = parsePictureFrame(body, isV22);
        if (cover) meta.cover = cover;
      }

      pos = start + size;
    }
  } catch {
    // 帧结构损坏时保留已读到的字段
  }

  return meta;
}
