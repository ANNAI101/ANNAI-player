/**
 * 桌面壳窗口控制（只有 Electron 打包版里才有 window.annaiWindow）。
 *
 * 两种全屏方式：
 * - borderless 无边框全屏：窗口真全屏，标题栏、任务栏一起让开
 * - framed 有边框全屏：原生标题栏保留，窗口最大化
 *
 * 网页版没有这个桥，调用方回落到标准 Fullscreen API。
 */

export type FullscreenStyle = 'borderless' | 'framed';

export interface DesktopWindowState {
  isFullScreen: boolean;
  isMaximized: boolean;
  /** 是否处于我们切出来的全屏/最大化流程里（Windows 从全屏回来后状态位不可靠） */
  isExpanded?: boolean;
  prefs?: {
    fullscreenStyle?: FullscreenStyle;
    alwaysOnTop?: boolean;
    rememberWindow?: boolean;
    startFullscreen?: boolean;
  };
}

interface DesktopBridge {
  isDesktop?: boolean;
  platform?: string;
  getState: () => Promise<DesktopWindowState>;
  applyPrefs: (prefs: Record<string, unknown>) => Promise<DesktopWindowState>;
  enterFullscreen: (style: FullscreenStyle) => Promise<DesktopWindowState>;
  exitFullscreen: () => Promise<DesktopWindowState>;
  toggleFullscreen: (style: FullscreenStyle) => Promise<DesktopWindowState>;
  setAlwaysOnTop: (value: boolean) => Promise<DesktopWindowState>;
  onState: (callback: (state: DesktopWindowState) => void) => () => void;
}

declare global {
  interface Window {
    annaiWindow?: DesktopBridge;
  }
}

export function desktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return window.annaiWindow ?? null;
}

export function isDesktopShell(): boolean {
  return Boolean(desktopBridge());
}

/** 把设置里的窗口偏好同步给主进程 */
export async function applyDesktopPrefs(prefs: {
  fullscreenStyle: FullscreenStyle;
  alwaysOnTop: boolean;
  rememberWindow: boolean;
}): Promise<void> {
  const bridge = desktopBridge();
  if (!bridge) return;
  try {
    await bridge.applyPrefs(prefs);
  } catch {
    // 主进程还没起来时忽略
  }
}

/** 按指定样式切换全屏，返回切换后是否处于全屏（含最大化）状态 */
export async function toggleDesktopFullscreen(style: FullscreenStyle): Promise<boolean | null> {
  const bridge = desktopBridge();
  if (!bridge) return null;
  try {
    const state = await bridge.toggleFullscreen(style);
    return state.isFullScreen || state.isMaximized || Boolean(state.isExpanded);
  } catch {
    return null;
  }
}

/** 已经处于全屏/最大化时，切换成另一种全屏样式立即生效；窗口态下不动 */
export async function applyFullscreenStyle(style: FullscreenStyle): Promise<void> {
  const bridge = desktopBridge();
  if (!bridge) return;
  try {
    const state = await bridge.getState();
    if (!state.isFullScreen && !state.isMaximized && !state.isExpanded) return;
    await bridge.enterFullscreen(style);
  } catch {
    // 忽略
  }
}

export async function exitDesktopFullscreen(): Promise<void> {  const bridge = desktopBridge();
  if (!bridge) return;
  try {
    await bridge.exitFullscreen();
  } catch {
    // 忽略
  }
}

export function onDesktopState(callback: (state: DesktopWindowState) => void): () => void {
  const bridge = desktopBridge();
  if (!bridge) return () => {};
  return bridge.onState(callback);
}
