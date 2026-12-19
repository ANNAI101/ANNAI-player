const { app, BrowserWindow, ipcMain, shell, screen } = require('electron');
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
    return { isFullScreen: false, isMaximized: false, prefs };
  }
  return {
    isFullScreen: win.isFullScreen(),
    isMaximized: win.isMaximized(),
    prefs,
  };
}

function broadcastState() {
  if (win && !win.isDestroyed()) {
    win.webContents.send('win:state', windowState());
  }
}

/** 有边框全屏 = 原生最大化（保留标题栏和任务栏）；无边框全屏 = 真全屏（标题栏、任务栏一起让开） */
function enterFull(style) {
  if (!win || win.isDestroyed()) return windowState();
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
  if (win.isMaximized()) win.unmaximize();
  return windowState();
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

  if (saved.mode === 'fullscreen' && saved.fullscreenStyle === 'framed') win.maximize();
  else if (saved.mode === 'fullscreen') win.setFullScreen(true);
  if (prefs.alwaysOnTop) win.setAlwaysOnTop(true);

  for (const event of ['enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize']) {
    win.on(event, () => {
      broadcastState();
      if (prefs.rememberWindow) {
        writeState({
          mode: win.isFullScreen() || win.isMaximized() ? 'fullscreen' : 'windowed',
          fullscreenStyle: win.isFullScreen() ? 'borderless' : 'framed',
        });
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

ipcMain.handle('win:toggle-fullscreen', (_event, style) => {
  if (!win || win.isDestroyed()) return windowState();
  if (win.isFullScreen() || win.isMaximized()) return exitFull();
  return enterFull(style === 'framed' ? 'framed' : 'borderless');
});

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
