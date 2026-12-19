const { app, BrowserWindow, ipcMain, shell, screen, Menu } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

/**
 * 桌面壳：主进程内置一个只监听 127.0.0.1 的 http 服务，
 * 同时提供 dist 静态文件和 /api/netease 代理。
 * 这样打包后页面仍然和服务同源，扫码登录、在线音源、歌词都能正常工作。
 */

const DIST_DIR = path.join(__dirname, '..', 'dist');
const PRELOAD = path.join(__dirname, 'preload.cjs');

/**
 * portable 版每次启动都会解包到新的临时目录，Electron 默认的 userData 也跟着变，
 * 结果就是登录状态、外观设置、窗口记忆每次重启都丢。
 * 这里把数据固定放到 exe 同级的 ANNAI-Data 目录，跟着 exe 走。
 */
function pinPortableUserData() {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (!portableDir) return;
  const target = path.join(portableDir, 'ANNAI-Data');
  try {
    fs.mkdirSync(target, { recursive: true });
    fs.accessSync(target, fs.constants.W_OK);
    app.setPath('userData', target);
  } catch {
    // 目录不可写（比如放在只读盘）就退回默认位置，至少不崩
  }
}

pinPortableUserData();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function serveStatic(pathname, res) {
  let relative = decodeURIComponent(pathname);
  if (relative === '/' || relative === '') relative = '/index.html';

  const file = path.normalize(path.join(DIST_DIR, relative));
  // 不允许跳出 dist 目录
  if (!file.startsWith(DIST_DIR)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  fs.readFile(file, (error, data) => {
    if (error) {
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }
    res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
    res.end(data);
  });
}

async function startLocalServer() {
  const { neteaseMiddleware } = await import('../server/netease.mjs');

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (url.pathname.startsWith('/api/netease')) {
      neteaseMiddleware(req, res, () => {
        res.statusCode = 404;
        res.end('Not Found');
      });
      return;
    }

    serveStatic(url.pathname, res);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  return server;
}

let localServer = null;
let win = null;

/* ---------------- 窗口偏好（渲染层设置同步过来） ---------------- */

const DEFAULT_PREFS = {
  /** 全屏方式：borderless = 无边框全屏（整屏铺满，无标题栏）；framed = 有边框（原生标题栏 + 最大化） */
  fullscreenStyle: 'borderless',
  alwaysOnTop: false,
  /** 记住窗口位置与大小 */
  rememberWindow: true,
  /** 启动后直接进入上次的全屏方式 */
  startFullscreen: false,
};

let prefs = { ...DEFAULT_PREFS };

function stateFile() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    return {};
  }
}

function writeState(patch) {
  try {
    const next = { ...readState(), ...patch };
    fs.writeFileSync(stateFile(), JSON.stringify(next), 'utf8');
  } catch {
    // 写不进去也不影响使用
  }
}

function windowState() {
  if (!win || win.isDestroyed()) {
    return { isFullScreen: false, isMaximized: false, isExpanded: false, prefs };
  }
  return {
    isFullScreen: win.isFullScreen(),
    isMaximized: win.isMaximized(),
    isExpanded: isExpanded(),
    prefs,
  };
}

function broadcastState() {
  if (win && !win.isDestroyed()) {
    win.webContents.send('win:state', windowState());
  }
}

/** 有边框全屏 = 原生最大化（保留标题栏和任务栏）；无边框全屏 = 真全屏（标题栏、任务栏一起让开） */
let restoreState = null;

function rememberWindow() {
  if (!win || win.isDestroyed() || restoreState) return;
  restoreState = {
    maximized: win.isMaximized(),
    bounds: win.getBounds(),
  };
}

function restoreWindow() {
  const saved = restoreState;
  restoreState = null;
  if (!win || win.isDestroyed()) return;
  if (saved?.maximized) {
    win.maximize();
    return;
  }
  win.unmaximize();
  if (saved?.bounds) win.setBounds(saved.bounds);
}

function enterFull(style) {
  if (!win || win.isDestroyed()) return windowState();
  rememberWindow();
  if (style === 'framed') {
    if (win.isFullScreen()) win.setFullScreen(false);
    win.maximize();
  } else {
    if (win.isMaximized()) win.unmaximize();
    win.setFullScreen(true);
  }
  return windowState();
}

function exitFull() {
  if (!win || win.isDestroyed()) return windowState();
  if (win.isFullScreen()) win.setFullScreen(false);
  restoreWindow();
  return windowState();
}

function isExpanded() {
  if (!win || win.isDestroyed()) return false;
  return Boolean(restoreState) || win.isFullScreen() || win.isMaximized();
}

function clampBounds(bounds) {
  if (!bounds || typeof bounds.width !== 'number' || typeof bounds.height !== 'number') return null;
  const area = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.max(940, Math.min(bounds.width, area.width));
  const height = Math.max(620, Math.min(bounds.height, area.height));
  const x = typeof bounds.x === 'number' ? Math.min(Math.max(bounds.x, -width + 120), area.width - 120) : undefined;
  const y = typeof bounds.y === 'number' ? Math.min(Math.max(bounds.y, 0), area.height - 80) : undefined;
  return { x, y, width, height };
}

async function createWindow() {
  if (!localServer) localServer = await startLocalServer();
  const { port } = localServer.address();

  const saved = readState();
  const bounds = prefs.rememberWindow === false ? null : clampBounds(saved.bounds);

  win = new BrowserWindow({
    width: bounds?.width ?? 1280,
    height: bounds?.height ?? 840,
    x: bounds?.x,
    y: bounds?.y,
    minWidth: 940,
    minHeight: 620,
    backgroundColor: '#07060a',
    autoHideMenuBar: true,
    title: 'ANNAI音乐',
    frame: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  await win.loadURL(`http://127.0.0.1:${port}/`);

  // 按上次的窗口状态还原：全屏（按上次的全屏样式）/ 最大化 / 普通窗口
  if (saved.mode === 'fullscreen') {
    // 全屏样式以渲染层同步过来的 prefs 为准，state 里的只做兜底
    const style = prefs.fullscreenStyle || saved.fullscreenStyle || 'borderless';
    if (style === 'framed') win.maximize();
    else win.setFullScreen(true);
  } else if (saved.mode === 'maximized') {
    win.maximize();
  }
  if (prefs.alwaysOnTop) win.setAlwaysOnTop(true);

  for (const event of ['enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize']) {
    win.on(event, () => {
      broadcastState();
      if (!prefs.rememberWindow) return;
      if (win.isFullScreen()) {
        writeState({ mode: 'fullscreen', fullscreenStyle: 'borderless' });
      } else if (win.isMaximized()) {
        writeState({ mode: 'maximized', fullscreenStyle: 'framed' });
      } else {
        writeState({ mode: 'windowed', bounds: win.getBounds() });
      }
    });
  }

  win.on('resize', () => {
    if (!prefs.rememberWindow || win.isMaximized() || win.isFullScreen()) return;
    writeState({ bounds: win.getBounds(), mode: 'windowed' });
  });

  win.on('close', () => {
    if (prefs.rememberWindow && !win.isMaximized() && !win.isFullScreen()) {
      writeState({ bounds: win.getBounds(), mode: 'windowed' });
    }
  });

  win.on('closed', () => {
    win = null;
  });

  // F11 直接在主进程接管：按设置走无边框全屏 / 有边框最大化，
  // 这样即使焦点在输入框、或者页面的 keydown 被输入法吃掉，也一定能切。
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    if (input.key === 'F11') {
      event.preventDefault();
      toggleWindowFull();
    }
  });

  // 外链一律交给系统浏览器，窗口内不做站外跳转
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`http://127.0.0.1:${port}`)) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
}

/* ---------------- IPC ---------------- */

ipcMain.handle('win:get-state', () => windowState());

ipcMain.handle('win:apply-prefs', (_event, patch) => {
  if (patch && typeof patch === 'object') {
    prefs = { ...prefs, ...patch };
    if (win && !win.isDestroyed()) {
      win.setAlwaysOnTop(Boolean(prefs.alwaysOnTop));
    }
    writeState({ prefs });
    broadcastState();
  }
  return windowState();
});

ipcMain.handle('win:enter-fullscreen', (_event, style) => {
  const result = enterFull(style === 'framed' ? 'framed' : 'borderless');
  return result;
});

ipcMain.handle('win:exit-fullscreen', () => exitFull());

ipcMain.handle('win:toggle-fullscreen', (_event, style) => toggleWindowFull(style));

function toggleWindowFull(style) {
  if (!win || win.isDestroyed()) return windowState();
  if (isExpanded()) return exitFull();
  return enterFull((style || prefs.fullscreenStyle) === 'framed' ? 'framed' : 'borderless');
}

ipcMain.handle('win:set-always-on-top', (_event, value) => {
  prefs.alwaysOnTop = Boolean(value);
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(prefs.alwaysOnTop);
  writeState({ prefs });
  broadcastState();
  return windowState();
});

ipcMain.handle('win:minimize', () => {
  if (win && !win.isDestroyed()) win.minimize();
});

ipcMain.handle('win:toggle-maximize', () => {
  if (!win || win.isDestroyed()) return windowState();
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
  return windowState();
});

ipcMain.handle('win:close', () => {
  if (win && !win.isDestroyed()) win.close();
});

app.setAppUserModelId('com.annai.player');

app.whenReady().then(() => {
  const saved = readState();
  if (saved.prefs && typeof saved.prefs === 'object') prefs = { ...prefs, ...saved.prefs };

  // 默认菜单里的 “Toggle Full Screen” 抢了 F11 这个加速键，会把无边框全屏强行拉成
  // 系统全屏，页面的 F11 逻辑（按设置走无边框全屏 / 有边框最大化）就失效了。
  // 直接去掉应用菜单：F11 交给页面自己处理，标题栏按钮仍然可用。
  Menu.setApplicationMenu(null);

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (localServer) {
    localServer.close();
    localServer = null;
  }
});
