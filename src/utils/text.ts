/**
 * 文本文件读取：自动识别 BOM / UTF-8 / GBK。
 * 国内大量 .lrc 仍是 GBK 编码，直接 file.text() 会得到一屏乱码，
 * 这里先按 UTF-8 严格解码，失败再回退到 GBK。
 */

function decodeWith(bytes: Uint8Array, label: string): string | null {
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return null;
  }
}

function decodeTextBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (!bytes.length) return '';

  // BOM 优先
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }

  // 先严格试 UTF-8：坏字节会抛错，正好用来判断
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    const gbk = decodeWith(bytes, 'gbk');
    if (gbk !== null) return gbk;
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export async function readTextFile(file: Blob): Promise<string> {
  const buffer = await file.arrayBuffer();
  return decodeTextBuffer(buffer).replace(/^\uFEFF/, '');
}