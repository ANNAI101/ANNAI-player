/** FNV-1a 32 位哈希：把任意字符串映射成稳定的整数种子 */
export function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 稳定的十六进制串，用作 id 片段 */
export function hashHex(input: string): string {
  return hash(input).toString(36);
}
