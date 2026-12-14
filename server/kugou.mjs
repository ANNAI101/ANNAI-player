/**
 * 酷狗音乐本地代理。
 *
 * 酷狗的公开接口比 QQ 宽松：
 *  - 搜索 / 歌单 / 歌词 / 免费曲目的播放地址，匿名就能拿
 *  - 会员曲目即使登录也常是空地址（付费资源没法绕过，这里直接如实返回）
 * 注意：搜索接口只有 http://mobilecdn.kugou.com 可用，https 会 SSL 失败。
 */
const SEARCH_CDN = 'http://mobilecdn.kugou.com';
const MOBILE = 'https://m.kugou.com';
const LYRICS = 'https://lyrics.kugou.com';
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1';

const sessions = new Map();
const TTL = 12 * 60 * 60 * 1000;

function sessionOf(sid) {
  const item = sessions.get(sid);
  if (!item) return null;
  if (Date.now() - item.at > TTL) {
    sessions.delete(sid);
    return null;
  }
  return item;
}

function parseCookie(cookie) {
  const jar = new Map();
  for (const part of String(cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key) jar.set(key, value);
  }
  return jar;
}

async function request(url, { cookie, referer = MOBILE } = {}) {
  const headers = { 'User-Agent': UA, Referer: referer, Accept: 'application/json, text/plain, */*' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        /* 统一报错 */
      }
    }
    return { status: -1, error: '接口返回异常' };
  }
}

function mapSong(item) {
  const hash = (item.hash || '').toUpperCase();
  const filename = item.filename || '';
  const [maybeName] = filename.split(' - ');
  return {
    id: hash,
    title: item.songname || item.songName || maybeName || '未知歌曲',
    artist: item.singername || item.author_name || '未知歌手',
    album: item.album_name || '',
    duration: Number(item.duration || item.timeLength || 0) || 0,
    cover: '',
    coverThumb: '',
  };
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
      if (raw.length > 2e6) {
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

async function specialSongs(specialId, page, pageSize, cookie) {
  const data = await request(
    `${SEARCH_CDN}/api/v3/special/song?format=json&specialid=${specialId}&page=${page}&pagesize=${pageSize}&version=8000`,
    { cookie },
  );
  return data;
}

export async function kugouMiddleware(req, res, next) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  let path = url.pathname;
  if (path.startsWith('/api/kugou')) path = path.slice('/api/kugou'.length);
  if (!path.startsWith('/')) {
    next();
    return;
  }

  try {
    if (path === '/ping') {
      send(res, 200, { ok: true });
      return;
    }

    if (path === '/cookie' && req.method === 'POST') {
      const body = await readBody(req);
      const jar = parseCookie(body.cookie);
      const userId = jar.get('userid') || jar.get('KUGOU_API_MID') || '';
      if (!userId) {
        send(res, 400, { code: 400, message: 'Cookie 里没找到 userid，请先登录 kugou.com 再复制' });
        return;
      }
      const sid = body.sid || `kg-${userId}-${Date.now().toString(36)}`;
      sessions.set(sid, { cookie: body.cookie, at: Date.now(), uid: userId });
      send(res, 200, {
        code: 200,
        sid,
        account: { uid: userId, nickname: `酷狗用户 ${userId}`, avatar: '' },
      });
      return;
    }

    const sid = url.searchParams.get('sid') || '';
    const session = sessionOf(sid);

    if (path === '/session') {
      if (!session) {
        send(res, 401, { code: 401, message: '还没有绑定酷狗 Cookie' });
        return;
      }
      session.at = Date.now();
      send(res, 200, {
        code: 200,
        account: { uid: session.uid, nickname: `酷狗用户 ${session.uid}`, avatar: '' },
      });
      return;
    }

    if (path === '/search') {
      const q = url.searchParams.get('q') || '';
      const limit = Number(url.searchParams.get('limit') || 30);
      if (!q.trim()) {
        send(res, 400, { code: 400, message: '缺少搜索关键词' });
        return;
      }
      const data = await request(
        `${SEARCH_CDN}/api/v3/search/song?format=json&keyword=${encodeURIComponent(q)}&page=1&pagesize=${limit}&showtype=1`,
        { cookie: session?.cookie },
      );
      const songs = (data?.data?.info || []).map(mapSong).filter((item) => item.id);
      send(res, 200, { code: 200, songs });
      return;
    }

    if (path === '/song/url') {
      const hash = url.searchParams.get('id') || url.searchParams.get('hash') || '';
      if (!hash) {
        send(res, 400, { code: 400, message: '缺少歌曲 hash' });
        return;
      }
      const data = await request(
        `${MOBILE}/app/i/getSongInfo.php?cmd=playInfo&hash=${encodeURIComponent(hash)}`,
        { cookie: session?.cookie, referer: `${MOBILE}/` },
      );
      const direct = data?.url || data?.backup_url || '';
      if (!direct) {
        const paid = Number(data?.privilege || 0) >= 10 || Number(data?.pay_type || 0) === 3;
        send(res, 404, {
          code: 404,
          message: paid ? '这首是酷狗会员/付费曲目，接口拿不到播放地址' : '这首暂时没有可播放的地址',
        });
        return;
      }
      send(res, 200, { code: 200, url: direct });
      return;
    }

    if (path === '/song/lyric') {
      const hash = url.searchParams.get('id') || url.searchParams.get('hash') || '';
      if (!hash) {
        send(res, 400, { code: 400, message: '缺少歌曲 hash' });
        return;
      }
      const found = await request(
        `${LYRICS.replace('lyrics.', 'krcs.')}/search?ver=1&man=yes&client=mobi&keyword=&duration=0&hash=${encodeURIComponent(hash)}`,
        { referer: 'https://www.kugou.com/' },
      );
      const candidate = found?.candidates?.[0];
      if (!candidate?.id) {
        send(res, 404, { code: 404, message: '这首歌没有找到歌词' });
        return;
      }
      const downloaded = await request(
        `${LYRICS}/download?ver=1&client=pc&id=${candidate.id}&accesskey=${encodeURIComponent(candidate.accesskey)}&fmt=lrc&charset=utf8`,
        { referer: 'https://www.kugou.com/' },
      );
      let lrc = '';
      if (typeof downloaded?.content === 'string') {
        try {
          lrc = Buffer.from(downloaded.content, 'base64').toString('utf8');
        } catch {
          lrc = '';
        }
      }
      send(res, 200, { code: 200, lrc });
      return;
    }

    if (path === '/playlists') {
      // 有 Cookie 就拉「我创建/收藏的歌单」，没有就给官方推荐歌单兜底
      if (session?.cookie) {
        try {
          const mine = await request(`${MOBILE}/plist/list/${session.uid}?json=true`, {
            cookie: session.cookie,
            referer: `${MOBILE}/`,
          });
          const info = mine?.list?.info || mine?.info || [];
          if (Array.isArray(info) && info.length) {
            const playlists = info.map((item) => ({
              id: String(item.specialid || item.specialId || ''),
              name: item.specialname || item.specialName || '未命名歌单',
              cover: item.imgurl ? item.imgurl.replace('{size}', '400') : '',
              count: Number(item.songcount || item.song_count || 0) || 0,
              creator: item.nickname || '',
              special: 1,
              subscribed: true,
              description: item.intro || '',
            }));
            session.at = Date.now();
            send(res, 200, { code: 200, playlists });
            return;
          }
        } catch {
          /* 失败就落到推荐歌单 */
        }
      }
      const data = await request(`${MOBILE}/plist/index?json=true`, { referer: `${MOBILE}/` });
      const info = data?.plist?.list?.info || [];
      const playlists = info.map((item) => ({
        id: String(item.specialid || ''),
        name: item.specialname || '未命名歌单',
        cover: item.imgurl ? item.imgurl.replace('{size}', '400') : '',
        count: Number(item.songcount || 0) || 0,
        creator: item.nickname || '',
        special: 1,
        subscribed: false,
        description: item.intro || '',
      }));
      send(res, 200, { code: 200, playlists });
      return;
    }

    if (path === '/playlist') {
      const id = url.searchParams.get('id') || '';
      if (!id) {
        send(res, 400, { code: 400, message: '缺少歌单 id' });
        return;
      }
      const pageSize = Number(url.searchParams.get('pagesize') || 200);
      const data = await specialSongs(id, 1, pageSize, session?.cookie);
      const info = data?.data?.info || [];
      const meta = data?.data || {};
      const tracks = info.map((item) => ({
        id: (item.hash || '').toUpperCase(),
        title: item.filename ? item.filename.split(' - ')[1] || item.filename : item.songname || '未知歌曲',
        artist: item.filename ? item.filename.split(' - ')[0] : item.singername || '未知歌手',
        album: item.album_name || '',
        duration: Number(item.duration || 0) || 0,
        cover: '',
        coverThumb: '',
      })).filter((item) => item.id);
      if (!tracks.length) {
        send(res, 404, { code: 404, message: '这个歌单没拿到歌，可能已下架' });
        return;
      }
      send(res, 200, {
        code: 200,
        playlist: {
          id: String(meta.specialid || id),
          name: meta.specialname || '酷狗歌单',
          cover: '',
          count: Number(meta.total || tracks.length) || tracks.length,
          creator: '',
          special: 1,
          subscribed: false,
          description: meta.intro || '',
        },
        tracks,
      });
      return;
    }

    if (path === '/featured') {
      // 酷狗没有匿名「每日推荐」，用官方推荐歌单当精选，够撑起精选页
      const data = await request(`${MOBILE}/plist/index?json=true`, { referer: `${MOBILE}/` });
      const info = data?.plist?.list?.info || [];
      const playlists = info.slice(0, 12).map((item) => ({
        id: String(item.specialid || ''),
        name: item.specialname || '酷狗歌单',
        cover: item.imgurl ? item.imgurl.replace('{size}', '600') : '',
        count: Number(item.songcount || 0) || 0,
        creator: item.nickname || '',
        special: 1,
        subscribed: false,
        description: item.intro || '',
      }));
      send(res, 200, { code: 200, daily: [], playlists });
      return;
    }

    send(res, 404, { code: 404, message: `未知的酷狗接口 ${path}` });
  } catch (error) {
    send(res, 502, { code: -1, message: error instanceof Error ? error.message : '酷狗接口请求失败' });
  }
}
