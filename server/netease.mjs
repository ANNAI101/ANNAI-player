/**
 * 本地网易云登录代理（只在 dev / preview 里跑，不暴露到公网）
 *
 * 浏览器直接请求 music.163.com 会被 CORS 拦住，这里由 Node 转发并保存每个会话的 Cookie：
 *   /api/netease/ping
 *   /api/netease/qr/new                  -> { sid, key, qrurl }
 *   /api/netease/qr/check?sid=&key=      -> { code, message, account? }
 *   /api/netease/sms                     -> { code, message }
 *   /api/netease/login/cellphone         -> { code, message, account? }
 *   /api/netease/logout
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://music.163.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const SESSION_TTL = 30 * 60 * 1000;

/** sid -> { jar: Map<string,string>, at: number } */
const sessions = new Map();

/**
 * 会话落盘：dev 重启、热更新后不用重新扫码。
 * 必须放在项目目录之外的用户缓存目录 —— 只要文件落在项目里，
 * 每次写入都会被 Vite 的 watcher 命中并触发整页刷新（页面反复重载、播放被打断）。
 */
const CACHE_ROOT =
  process.env.LOCALAPPDATA || process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
const STORE_FILE = join(CACHE_ROOT, 'ANNAI', 'netease-sessions.json');
/** 旧位置，读到就迁移，然后删掉，避免继续被 watcher 命中 */
const LEGACY_FILES = [
  fileURLToPath(new URL('../node_modules/.cache/annai/netease-sessions.json', import.meta.url)),
  fileURLToPath(new URL('./.netease-sessions.json', import.meta.url)),
];

function readStore(file) {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    let added = 0;
    for (const [sid, value] of Object.entries(raw || {})) {
      if (!value || typeof value !== 'object') continue;
      if (sessions.has(sid)) continue;
      sessions.set(sid, {
        jar: new Map(Object.entries(value.jar || {})),
        // 落盘的 at 只是参考值；从磁盘读回来的会话一律当作此刻活跃，否则重启就把人踢下线
        at: Date.now(),
      });
      added++;
    }
    return added;
  } catch {
    // 首次运行没有文件
    return 0;
  }
}

function writeStoreNow() {
  try {
    const out = {};
    for (const [sid, s] of sessions) {
      out[sid] = { at: s.at, jar: Object.fromEntries(s.jar) };
    }
    const text = JSON.stringify(out);
    mkdirSync(dirname(STORE_FILE), { recursive: true });
    writeFileSync(STORE_FILE, text, 'utf8');
    lastSaved = text;
    return true;
  } catch {
    return false;
  }
}

function loadSessions() {
  readStore(STORE_FILE);
  // 只在旧文件成功搬进新位置后删除，避免迁移过程中丢会话（丢了就得重新扫码）
  for (const file of LEGACY_FILES) {
    if (readStore(file) > 0 && writeStoreNow()) {
      try {
        rmSync(file);
      } catch {
        // 删不掉也无所谓
      }
    }
  }
}

let saveTimer = null;
let lastSaved = '';
function saveSessions() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const out = {};
      for (const [sid, s] of sessions) {
        out[sid] = { at: s.at, jar: Object.fromEntries(s.jar) };
      }
      const text = JSON.stringify(out);
      // 内容没变就不写盘，避免无意义的文件变动
      if (text === lastSaved) return;
      mkdirSync(dirname(STORE_FILE), { recursive: true });
      writeFileSync(STORE_FILE, text, 'utf8');
      lastSaved = text;
    } catch {
      // 落盘失败不影响登录
    }
  }, 1500);
  if (typeof saveTimer.unref === 'function') saveTimer.unref();
}

loadSessions();

function gc() {
  const now = Date.now();
  let changed = false;
  for (const [sid, s] of sessions) {
    if (now - s.at > SESSION_TTL) {
      sessions.delete(sid);
      changed = true;
    }
  }
  if (changed) saveSessions();
}

function getSession(sid) {
  gc();
  if (!sid) return null;
  const s = sessions.get(sid);
  if (!s) return null;
  // 只刷新内存里的活跃时间，不落盘：每次请求都写文件会让 dev server 反复触发整页刷新
  s.at = Date.now();
  return s;
}

function absorbSetCookie(headers, jar) {
  let lines = [];
  if (typeof headers.getSetCookie === 'function') {
    lines = headers.getSetCookie();
  } else {
    const raw = headers.get('set-cookie');
    if (raw) lines = raw.split(/,(?=[^;,]+=[^;,]+)/);
  }
  for (const line of lines) {
    const pair = String(line).split(';')[0];
    const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}

function absorbCookieString(text, jar) {
  if (!text) return;
  for (const part of String(text).split(';')) {
    const i = part.indexOf('=');
    if (i > 0) jar.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
}

function cookieHeader(jar) {
  const parts = [...jar.entries()].map(([k, v]) => `${k}=${v}`);
  if (!jar.has('os')) parts.push('os=pc');
  if (!jar.has('appver')) parts.push('appver=2.9.7');
  return parts.join('; ');
}

async function call(session, path, options = {}) {
  const url = new URL(BASE + path);
  const { method = 'GET', form, query } = options;
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
  }

  const headers = {
    'User-Agent': UA,
    Referer: 'https://music.163.com/',
    Cookie: cookieHeader(session.jar),
  };
  let body;
  if (form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  }

  const res = await fetch(url, {
    method,
    headers,
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(12000),
  });
  absorbSetCookie(res.headers, session.jar);

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { code: res.status, message: '网易云返回了非 JSON 内容' };
  }
  if (data && typeof data.cookie === 'string') absorbCookieString(data.cookie, session.jar);
  return data;
}

async function fetchProfile(session) {
  const data = await call(session, '/api/nuser/account/get');
  const profile = data && data.profile;
  if (!profile) return null;
  return {
    uid: String(profile.userId),
    nickname: profile.nickname || '网易云用户',
    avatar: typeof profile.avatarUrl === 'string' ? profile.avatarUrl.replace(/^http:/, 'https:') : '',
  };
}

/* ---------------- 歌单 / 搜索 ---------------- */

/** 网易云图片支持用 param 取指定尺寸，统一换成高清方图 */
function hiRes(url, size = 800) {
  if (!url) return '';
  const base = String(url).split('?')[0].replace(/^https?:\/\//, '');
  if (!base) return '';
  // 页面跑在 https 隧道里，混着 http 图会被浏览器拦掉，统一升到 https
  return `https://${base}?param=${size}y${size}`;
}

function mapSong(song) {
  const artists = song.ar || song.artists || [];
  const album = song.al || song.album || {};
  const pic = album.picUrl || song.picUrl || '';
  return {
    id: String(song.id),
    title: song.name || '未知歌曲',
    artist: artists.map((a) => a.name).filter(Boolean).join(' / ') || '未知歌手',
    album: album.name || '',
    duration: Math.round((song.dt || song.duration || 0) / 1000),
    cover: hiRes(pic, 800),
    // 列表缩略图：别让每一行都去拉 800px 大图
    coverThumb: hiRes(pic, 160),
  };
}

/** 中文翻译按时间戳插到原文下一行，前端解析时会合并成「原文 + 小字翻译」 */
function mergeLyric(lrc, tlyric) {
  if (!lrc) return '';
  if (!tlyric) return lrc;
  const trans = new Map();
  for (const line of tlyric.split('\n')) {
    const m = line.match(/^\[(\d+:\d+(?:\.\d+)?)\](.*)$/);
    const text = m && m[2].trim();
    if (m && text) trans.set(m[1], text);
  }
  if (!trans.size) return lrc;
  return lrc
    .split('\n')
    .map((line) => {
      const m = line.match(/^\[(\d+:\d+(?:\.\d+)?)\](.*)$/);
      if (!m) return line;
      const t = trans.get(m[1]);
      return t ? `${line}\n[${m[1]}]${t}` : line;
    })
    .join('\n');
}

/** 没登录也要能查公开数据，用一次性 jar 顶一下 */
function pickSession(sid) {
  const effective = effectiveSession(sid);
  if (effective.session) {
    effective.session.at = Date.now();
    saveSessions();
    return effective.session;
  }
  return { jar: new Map(), at: Date.now() };
}

/**
 * 多标签页 / 重新扫码会生成多个会话，页面可能拿着一个没有登录态的 sid。
 * 这里兜底：自身没有 MUSIC_U 时，用最近一次登录成功的会话，免得整站退化成匿名（30 秒试听）。
 */
function effectiveSession(sid) {
  const own = sid ? sessions.get(sid) : null;
  if (own && own.jar.get('MUSIC_U')) return { sid, session: own };
  let bestSid = '';
  let bestAt = 0;
  for (const [key, value] of sessions) {
    if (!value.jar.get('MUSIC_U')) continue;
    if (value.at > bestAt) {
      bestAt = value.at;
      bestSid = key;
    }
  }
  if (bestSid) return { sid: bestSid, session: sessions.get(bestSid) };
  return { sid: '', session: own };
}

/**
 * 公开数据（搜索 / 音频地址 / 歌词）不登录也要能用。
 * 登录态过期时服务端会一直拿一个失效的 MUSIC_U 去请求，网易云回 -462/需要登录，
 * 这时退回一个干净的匿名 jar 再试一次，免得整站看起来「必须登录才能搜」。
 */
async function callPublic(sid, path, options = {}) {
  const session = pickSession(sid);
  const data = await call(session, path, options);
  const broken =
    !data ||
    (typeof data.code === 'number' && data.code !== 200 && data.code !== 404) ||
    (path === '/api/cloudsearch/pc' && !data.result);
  if (!broken) return data;
  if (!session.jar.get('MUSIC_U')) return data;
  const anon = { jar: new Map(), at: Date.now() };
  return call(anon, path, options);
}

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    };
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
        done = true;
        resolve({});
        req.destroy();
      }
    });
    req.on('end', finish);
    req.on('error', finish);
    setTimeout(finish, 5000);
  });
}

export async function neteaseMiddleware(req, res, next) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  let path = url.pathname;
  if (path.startsWith('/api/netease')) path = path.slice('/api/netease'.length);

  if (!path.startsWith('/')) {
    next();
    return;
  }

  try {
    if (path === '/ping') {
      send(res, 200, { ok: true });
      return;
    }

    if (path === '/session/new') {
      const sid = randomUUID();
      sessions.set(sid, { jar: new Map(), at: Date.now() });
      saveSessions();
      send(res, 200, { sid });
      return;
    }

    if (path === '/qr/new') {
      // 复用页面已有的会话：换二维码不该把登录态换成另一个 sid
      const reuse = url.searchParams.get('sid') || '';
      const sid = reuse && sessions.has(reuse) ? reuse : randomUUID();
      let session = sessions.get(sid);
      if (!session) {
        session = { jar: new Map(), at: Date.now() };
        sessions.set(sid, session);
      }
      session.at = Date.now();
      saveSessions();

      const data = await call(session, '/api/login/qrcode/unikey', { query: { type: 1 } });
      if (data.code !== 200 || !data.unikey) {
        send(res, 502, { code: -1, message: data.message || '取二维码失败' });
        return;
      }
      send(res, 200, {
        sid,
        key: data.unikey,
        qrurl: `https://music.163.com/login?codekey=${data.unikey}`,
      });
      return;
    }

    if (path === '/qr/check') {
      const sid = url.searchParams.get('sid') || '';
      const key = url.searchParams.get('key') || '';
      const session = getSession(sid);
      if (!session) {
        send(res, 410, { code: 410, message: '会话已过期，刷新二维码' });
        return;
      }
      if (!key) {
        send(res, 400, { code: 400, message: '缺少二维码 key' });
        return;
      }

      const data = await call(session, '/api/login/qrcode/client/login', { query: { key, type: 1 } });
      const payload = { code: data.code, message: data.message };
      if (data.code === 803) {
        saveSessions();
        const account = await fetchProfile(session);
        if (account) payload.account = account;
      }
      send(res, 200, payload);
      return;
    }

    if (path === '/sms') {
      const body = await readBody(req);
      const session = getSession(body.sid);
      if (!session) {
        send(res, 410, { code: 410, message: '会话已过期，重新打开登录面板' });
        return;
      }
      const phone = String(body.phone || '').trim();
      if (!/^1\d{10}$/.test(phone)) {
        send(res, 400, { code: 400, message: '手机号格式不对' });
        return;
      }
      const data = await call(session, '/api/sms/captcha/sent', {
        query: { cellphone: phone, ctcode: 86 },
      });
      send(res, 200, { code: data.code, message: data.message || '' });
      return;
    }

    if (path === '/login/cellphone') {
      const body = await readBody(req);
      const session = getSession(body.sid);
      if (!session) {
        send(res, 410, { code: 410, message: '会话已过期，重新打开登录面板' });
        return;
      }
      const phone = String(body.phone || '').trim();
      const captcha = String(body.captcha || '').trim();
      if (!/^1\d{10}$/.test(phone)) {
        send(res, 400, { code: 400, message: '手机号格式不对' });
        return;
      }
      if (!/^\d{4,6}$/.test(captcha)) {
        send(res, 400, { code: 400, message: '验证码是 4-6 位数字' });
        return;
      }

      const data = await call(session, '/api/login/cellphone', {
        method: 'POST',
        form: { phone, captcha, countrycode: '86', rememberLogin: 'true' },
      });
      const payload = { code: data.code, message: data.message || '' };
      if (data.code === 200) {
        saveSessions();
        const account = await fetchProfile(session);
        if (account) payload.account = account;
      }
      send(res, 200, payload);
      return;
    }

    if (path === '/logout') {
      const body = await readBody(req);
      const target = body.sid ? effectiveSession(String(body.sid)).sid || String(body.sid) : '';
      if (target) sessions.delete(target);
      if (body.sid) sessions.delete(String(body.sid));
      saveSessions();
      send(res, 200, { ok: true });
      return;
    }

    if (path === '/session/check') {
      const sid = url.searchParams.get('sid') || '';
      const effective = effectiveSession(sid);
      const loggedIn = Boolean(effective.session && effective.session.jar.get('MUSIC_U'));
      send(res, 200, { code: 200, loggedIn, sid: loggedIn ? effective.sid : '' });
      return;
    }

    if (path === '/playlists') {
      const sid = url.searchParams.get('sid') || '';
      const uid = String(url.searchParams.get('uid') || '').trim();
      if (!/^\d+$/.test(uid)) {
        send(res, 400, { code: 400, message: '缺少用户 ID' });
        return;
      }
      const data = await callPublic(sid, '/api/user/playlist', {
        query: { uid, limit: 1000, offset: 0 },
      });
      if (!Array.isArray(data.playlist)) {
        send(res, 502, { code: data.code || -1, message: data.message || '取歌单失败' });
        return;
      }
      const playlists = data.playlist.map((p) => ({
        id: String(p.id),
        name: p.name || '未命名歌单',
        cover: hiRes(p.coverImgUrl, 800),
        count: p.trackCount || 0,
        creator: (p.creator && p.creator.nickname) || '',
        special: p.specialType || 0,
        subscribed: Boolean(p.subscribed),
        description: p.description || '',
      }));
      send(res, 200, { code: 200, playlists });
      return;
    }

    if (path === '/playlist') {
      const sid = url.searchParams.get('sid') || '';
      const id = String(url.searchParams.get('id') || '').trim();
      if (!/^\d+$/.test(id)) {
        send(res, 400, { code: 400, message: '缺少歌单 ID' });
        return;
      }
      const data = await callPublic(sid, '/api/v6/playlist/detail', {
        query: { id, n: 1000 },
      });
      const playlist = data.playlist;
      if (!playlist) {
        send(res, 502, { code: data.code || -1, message: data.message || '取歌单详情失败' });
        return;
      }
      const tracks = (playlist.tracks || []).map(mapSong).filter((s) => s.id && s.id !== 'undefined');
      send(res, 200, {
        code: 200,
        playlist: {
          id: String(playlist.id),
          name: playlist.name || '未命名歌单',
          cover: hiRes(playlist.coverImgUrl, 800),
          count: playlist.trackCount || tracks.length,
          creator: (playlist.creator && playlist.creator.nickname) || '',
        },
        tracks,
      });
      return;
    }

    if (path === '/song/url') {
      const sid = url.searchParams.get('sid') || '';
      const id = String(url.searchParams.get('id') || '').trim();
      if (!/^\d+$/.test(id)) {
        send(res, 400, { code: 400, message: '缺少歌曲 ID' });
        return;
      }
      const brParam = Number(url.searchParams.get('br') || 0);
      // 只放行三档标准码率，别让前端随手传个怪值
      const br = [128000, 192000, 320000].includes(brParam) ? brParam : 320000;
      const data = await callPublic(sid, '/api/song/enhance/player/url', {
        query: { ids: `[${id}]`, br },
      });
      const item = Array.isArray(data.data) ? data.data[0] : null;
      const raw = item && typeof item.url === 'string' ? item.url : '';
      if (!raw) {
        send(res, 200, { code: 404, message: '这首歌没有可播放的地址（可能需要会员或已下架）' });
        return;
      }
      send(res, 200, {
        code: 200,
        url: raw.replace(/^http:/, 'https:'),
        br: item.br || 0,
        size: item.size || 0,
      });
      return;
    }

    if (path === '/song/lyric') {
      const sid = url.searchParams.get('sid') || '';
      const id = String(url.searchParams.get('id') || '').trim();
      if (!/^\d+$/.test(id)) {
        send(res, 400, { code: 400, message: '缺少歌曲 ID' });
        return;
      }
      const data = await callPublic(sid, '/api/song/lyric', {
        query: { os: 'pc', id, lv: -1, kv: -1, tv: -1 },
      });
      const lrc = (data.lrc && data.lrc.lyric) || '';
      const tlyric = (data.tlyric && data.tlyric.lyric) || '';
      send(res, 200, { code: 200, lrc: mergeLyric(lrc, tlyric) });
      return;
    }

    if (path === '/search') {
      const sid = url.searchParams.get('sid') || '';
      const keyword = String(url.searchParams.get('q') || '').trim();
      if (!keyword) {
        send(res, 400, { code: 400, message: '请输入搜索词' });
        return;
      }
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 30));
      const data = await callPublic(sid, '/api/cloudsearch/pc', {
        query: { s: keyword, type: 1, limit, offset: 0 },
      });
      const songs = data.result && Array.isArray(data.result.songs) ? data.result.songs : [];
      send(res, 200, { code: 200, songs: songs.map(mapSong) });
      return;
    }

    if (path === '/featured') {
      // 精选必须登录：每日推荐 / 私人推荐歌单都是按账号算的，换账号内容就不同
      const sid = url.searchParams.get('sid') || '';
      const effective = effectiveSession(sid);
      const session = effective.session;
      if (!session || !session.jar.get('MUSIC_U')) {
        send(res, 200, { code: 401, message: '登录网易云后才能看精选' });
        return;
      }
      session.at = Date.now();
      const [dailyRaw, resourceRaw] = await Promise.all([
        call(session, '/api/v3/discovery/recommend/songs', { query: {} }),
        call(session, '/api/v1/discovery/recommend/resource', { query: {} }),
      ]);
      const daily =
        (dailyRaw && dailyRaw.data && dailyRaw.data.dailySongs) ||
        (dailyRaw && dailyRaw.recommend) ||
        [];
      const resource = (resourceRaw && resourceRaw.recommend) || [];
      if (!Array.isArray(daily) && !Array.isArray(resource)) {
        send(res, 502, {
          code: (dailyRaw && dailyRaw.code) || -1,
          message: (dailyRaw && dailyRaw.message) || '取精选失败，试试重新登录',
        });
        return;
      }
      send(res, 200, {
        code: 200,
        daily: (Array.isArray(daily) ? daily : []).map(mapSong).slice(0, 40),
        playlists: (Array.isArray(resource) ? resource : [])
          .map((p) => ({
            id: String(p.id),
            name: p.name || '未命名歌单',
            cover: hiRes(p.picUrl, 600),
            count: p.trackCount || 0,
            creator: (p.creator && p.creator.nickname) || '网易云音乐',
            special: 0,
            subscribed: Boolean(p.subscribed),
            description: p.copywriter || '',
          }))
          .slice(0, 12),
      });
      return;
    }

    send(res, 404, { code: 404, message: '接口不存在' });
  } catch (error) {
    send(res, 502, {
      code: -1,
      message: error && error.name === 'TimeoutError' ? '网易云接口超时' : '连不上网易云，检查网络',
    });
  }
}