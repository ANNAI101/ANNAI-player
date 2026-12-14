/**
 * Spotify 本地代理（OAuth PKCE）。
 *
 * Spotify 不对外提供音频文件，Web API 只给元数据：歌单、搜索、封面、时长。
 * 能播的只有 Web Playback SDK（要 Premium + 浏览器端联网授权），
 * 所以这里播放策略是：解析到曲目 → 跳转到 Spotify 官方页面播放。
 *
 * 需要用户在 https://developer.spotify.com/dashboard 建一个 App，
 * 把 Client ID 填进来，并把 Redirect URI 填成当前站点 + /api/spotify/callback。
 */
const API = 'https://api.spotify.com/v1';
const ACCOUNTS = 'https://accounts.spotify.com';
const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID || '';
const REDIRECT_URI = process.env.SPOTIFY_REDIRECT_URI || '';

const tokens = new Map(); // sid → { accessToken, refreshToken, expireAt, account }
const SCOPES = [
  'user-read-private',
  'user-read-email',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
].join(' ');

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

function redirectUriOf(req) {
  if (REDIRECT_URI) return REDIRECT_URI;
  const host = req.headers.host || '127.0.0.1:5273';
  return `http://${host}/api/spotify/callback`;
}

async function callApi(token, path, params = {}) {
  const url = new URL(`${API}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      message = JSON.parse(text)?.error?.message || message;
    } catch {
      /* ignore */
    }
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }
  return text ? JSON.parse(text) : {};
}

async function ensureToken(sid) {
  const item = tokens.get(sid);
  if (!item) return null;
  if (item.expireAt - 60000 > Date.now()) return item;
  if (!item.refreshToken) return item;
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: item.refreshToken,
    client_id: CLIENT_ID,
  });
  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();
  if (!res.ok) {
    tokens.delete(sid);
    return null;
  }
  item.accessToken = data.access_token;
  if (data.refresh_token) item.refreshToken = data.refresh_token;
  item.expireAt = Date.now() + (Number(data.expires_in || 3600) * 1000);
  tokens.set(sid, item);
  return item;
}

function mapTrack(track) {
  if (!track || !track.id) return null;
  return {
    id: track.id,
    title: track.name || '',
    artist: (track.artists || []).map((a) => a.name).join(' / ') || '未知歌手',
    album: track.album?.name || '',
    duration: Math.round((Number(track.duration_ms || 0) || 0) / 1000),
    cover: track.album?.images?.[0]?.url || '',
    coverThumb: track.album?.images?.[track.album.images.length - 1]?.url || '',
  };
}

export async function spotifyMiddleware(req, res, next) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  let path = url.pathname;
  if (path.startsWith('/api/spotify')) path = path.slice('/api/spotify'.length);
  if (!path.startsWith('/')) {
    next();
    return;
  }

  try {
    if (path === '/ping') {
      send(res, 200, { ok: true, clientId: Boolean(CLIENT_ID) });
      return;
    }

    if (path === '/config') {
      send(res, 200, {
        code: 200,
        clientId: CLIENT_ID,
        redirectUri: redirectUriOf(req),
        scopes: SCOPES,
        ready: Boolean(CLIENT_ID),
        message: CLIENT_ID ? '' : '还没有配置 SPOTIFY_CLIENT_ID，Spotify 无法授权',
      });
      return;
    }

    // Spotify 授权完成后回跳到这里：把 code 交回给打开它的播放器窗口
    if (path === '/callback') {
      const code = url.searchParams.get('code') || '';
      const state = url.searchParams.get('state') || '';
      const error = url.searchParams.get('error') || '';
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html><meta charset="utf-8"><title>Spotify 授权</title>
<body style="font:14px/1.6 -apple-system,Segoe UI,sans-serif;padding:32px;background:#0e0f13;color:#e8e8ef">
<p>${error ? `授权失败：${error}` : code ? '授权成功，正在回到 ANNAI…' : '没有拿到授权码'}</p>
<script>
  try {
    if (window.opener) {
      window.opener.postMessage({ source: 'annai-spotify', code: ${JSON.stringify(code)}, state: ${JSON.stringify(state)}, error: ${JSON.stringify(error)} }, '*');
      setTimeout(function(){ window.close(); }, 600);
    } else {
      document.body.insertAdjacentHTML('beforeend', '<p>可以直接关掉这个页面，回到播放器。</p>');
    }
  } catch (e) {}
</script>`);
      return;
    }

    if (path === '/token' && req.method === 'POST') {
      const body = await readBody(req);
      if (!CLIENT_ID) {
        send(res, 400, { code: 400, message: '缺少 SPOTIFY_CLIENT_ID' });
        return;
      }
      const form = new URLSearchParams({
        grant_type: 'authorization_code',
        code: body.code || '',
        redirect_uri: body.redirectUri || redirectUriOf(req),
        client_id: CLIENT_ID,
        code_verifier: body.verifier || '',
      });
      const r = await fetch(`${ACCOUNTS}/api/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
        signal: AbortSignal.timeout(15000),
      });
      const data = await r.json();
      if (!r.ok) {
        send(res, 400, { code: 400, message: data?.error_description || data?.error || '换取 token 失败' });
        return;
      }
      const sid = body.sid || `sp-${Date.now().toString(36)}`;
      const item = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || '',
        expireAt: Date.now() + Number(data.expires_in || 3600) * 1000,
      };
      let account = { uid: '', nickname: 'Spotify 用户', avatar: '' };
      try {
        const me = await callApi(item.accessToken, '/me');
        account = { uid: me.id || '', nickname: me.display_name || me.id || 'Spotify 用户', avatar: me.images?.[0]?.url || '' };
      } catch {
        /* 拿不到资料也不影响用 */
      }
      item.account = account;
      tokens.set(sid, item);
      send(res, 200, { code: 200, sid, account });
      return;
    }

    const sid = url.searchParams.get('sid') || '';
    const token = await ensureToken(sid);

    const needAuth = () => send(res, 401, { code: 401, message: 'Spotify 还没授权，先点连接完成登录' });

    if (path === '/session') {
      if (!token) {
        needAuth();
        return;
      }
      let account = token.account;
      if (!account) {
        try {
          const me = await callApi(token.accessToken, '/me');
          account = { uid: me.id, nickname: me.display_name || me.id, avatar: me.images?.[0]?.url || '' };
          token.account = account;
        } catch {
          /* ignore */
        }
      }
      send(res, 200, { code: 200, account });
      return;
    }

    if (path === '/playlists') {
      if (!token) {
        needAuth();
        return;
      }
      const data = await callApi(token.accessToken, '/me/playlists', { limit: 50 });
      const playlists = (data.items || []).map((item) => ({
        id: item.id || '',
        name: item.name || '未命名歌单',
        cover: item.images?.[0]?.url || '',
        count: Number(item.tracks?.total || 0) || 0,
        creator: item.owner?.display_name || '',
        special: 0,
        subscribed: false,
        description: item.description || '',
      }));
      send(res, 200, { code: 200, playlists });
      return;
    }

    if (path === '/playlist') {
      if (!token) {
        needAuth();
        return;
      }
      const id = url.searchParams.get('id') || '';
      const [meta, tracks] = await Promise.all([
        callApi(token.accessToken, `/playlists/${encodeURIComponent(id)}`, { fields: 'id,name,images,tracks(total),owner(display_name),description' }),
        callApi(token.accessToken, `/playlists/${encodeURIComponent(id)}/tracks`, { limit: 100 }),
      ]);
      const songs = (tracks.items || [])
        .map((item) => mapTrack(item?.track))
        .filter(Boolean);
      send(res, 200, {
        code: 200,
        playlist: {
          id: meta.id || id,
          name: meta.name || 'Spotify 歌单',
          cover: meta.images?.[0]?.url || '',
          count: Number(meta.tracks?.total || songs.length) || songs.length,
          creator: meta.owner?.display_name || '',
          special: 0,
          subscribed: false,
          description: meta.description || '',
        },
        tracks: songs,
      });
      return;
    }

    if (path === '/search') {
      if (!token) {
        needAuth();
        return;
      }
      const q = url.searchParams.get('q') || '';
      const limit = Number(url.searchParams.get('limit') || 30);
      if (!q.trim()) {
        send(res, 400, { code: 400, message: '缺少搜索关键词' });
        return;
      }
      const data = await callApi(token.accessToken, '/search', { q, type: 'track', limit, market: 'from_token' });
      const songs = (data?.tracks?.items || []).map(mapTrack).filter(Boolean);
      send(res, 200, { code: 200, songs });
      return;
    }

    if (path === '/song/url') {
      if (!token) {
        needAuth();
        return;
      }
      // Spotify 不开放音频文件，这里如实报错，前端会转成「去 Spotify 播放」
      send(res, 404, { code: 404, message: 'Spotify 不提供音频流，点开这首歌会跳到 Spotify 播放' });
      return;
    }

    if (path === '/song/lyric') {
      send(res, 404, { code: 404, message: 'Spotify 没有对外歌词接口' });
      return;
    }

    if (path === '/featured') {
      send(res, 200, { code: 200, daily: [], playlists: [] });
      return;
    }

    send(res, 404, { code: 404, message: `未知的 Spotify 接口 ${path}` });
  } catch (error) {
    const status = Number(error?.status) === 401 ? 401 : 502;
    send(res, status, { code: status === 401 ? 401 : -1, message: error instanceof Error ? error.message : 'Spotify 接口请求失败' });
  }
}
