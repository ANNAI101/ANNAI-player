/**
 * 真·全屏（整页铺满显示器）。
 *
 * - 浏览器里等同按 F11：地址栏、标签栏收起来，整页占满屏幕
 * - 打包后的 Electron 桌面壳里，窗口本身会切到全屏，标题栏和任务栏一起让开
 *
 * 只走标准 Fullscreen API，带 vendor 前缀兜底老内核。
 * 失败（浏览器策略、被拒绝）时返回 false，由调用方决定提示。
 */

type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  mozCancelFullScreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
};

type FsElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

const CHANGE_EVENTS = [
  'fullscreenchange',
  'webkitfullscreenchange',
  'mozfullscreenchange',
  'MSFullscreenChange',
];

export function isFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const d = document as FsDocument;
  return Boolean(
    document.fullscreenElement ??
      d.webkitFullscreenElement ??
      d.mozFullScreenElement ??
      d.msFullscreenElement,
  );
}

export async function enterFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as FsElement;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    else if (el.mozRequestFullScreen) await el.mozRequestFullScreen();
    else if (el.msRequestFullscreen) await el.msRequestFullscreen();
    else return false;
    return true;
  } catch {
    return false;
  }
}

export async function exitFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const d = document as FsDocument;
  try {
    if (document.exitFullscreen) await document.exitFullscreen();
    else if (d.webkitExitFullscreen) await d.webkitExitFullscreen();
    else if (d.mozCancelFullScreen) await d.mozCancelFullScreen();
    else if (d.msExitFullscreen) await d.msExitFullscreen();
  } catch {
    // 本来就不在全屏，忽略
  }
}

/** 切换全屏，返回切换后的状态（true = 已全屏） */
export async function toggleFullscreen(): Promise<boolean> {
  if (isFullscreen()) {
    await exitFullscreen();
    return isFullscreen();
  }
  const ok = await enterFullscreen();
  // 部分内核不返回 Promise，直接再读一次状态更稳
  return ok && isFullscreen();
}

/** 订阅全屏状态变化，返回取消订阅函数 */
export function onFullscreenChange(callback: (full: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const handler = () => callback(isFullscreen());
  for (const name of CHANGE_EVENTS) document.addEventListener(name, handler);
  return () => {
    for (const name of CHANGE_EVENTS) document.removeEventListener(name, handler);
  };
}
