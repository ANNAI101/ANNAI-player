/**
 * 列表里只需要 32~40px 的小图，套网易云的 param 参数缩一下，
 * 别让 800×800 的原图把长列表拖死。不是网易云图（本地 blob / data URL）就原样返回。
 */
export function thumbCover(cover?: string, size = 96): string | undefined {
  if (!cover) return undefined;
  if (cover.startsWith('data:') || cover.startsWith('blob:')) return cover;
  if (/param=\d+y\d+/.test(cover)) return cover.replace(/param=\d+y\d+/, `param=${size}y${size}`);
  return cover;
}