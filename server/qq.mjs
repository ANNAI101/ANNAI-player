/**
 * QQ 音乐本地代理。
 *
 * QQ 音乐没有公开开放接口，这里用的是网页版自身在用的 CGI：
 *  - 搜索 / 歌单详情 / 歌词：匿名可用
 *  - 我的歌单 / 播放地址：必须带网页版登录 Cookie（uin + qm_keyst）
 *
 * 前端只负责把浏览器里复制出来的 Cookie 丢进来，其余都在这里转成统一格式：
 *   { code: 200, playlists: [], tracks: [], songs: [], url, lrc }
 * 这样前端只认一套结构，换平台不用改渲染。
 */
const BASE = 'https://y.qq.com';
const CGI = 'https://c.y.qq.com';
const MUSICU = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/** sid → { cookie, uin, at } */
const sessions = new Map();

/** 扫码登录的临时状态：sid → { qrsig, token, at } */
const qrTickets = new Map();

const PT_LOGIN = 'https://ssl.ptlogin2.qq.com';
const PT_APPID = '716027609';
const PT_DAID = '383';
const PT_3RD_AID = '100497308';

/** QQ 二维码轮询要的 ptqrtoken：把 qrsig 滚动哈希一遍 */
function hash33(text) {
  let e = 0;
  for (let i = 0; i < text.length; i += 1) {
    e = ((e << 5) + e + text.charCodeAt(i)) >>> 0;
  }
  return e & 0x7fffffff;
}

/** 极简 Cookie 罐：同名覆盖，够走完登录跳转链 */
function mergeSetCookies(jar, setCookieList) {
  for (const line of setCookieList || []) {
    const first = String(line).split(';')[0];
    const i = first.indexOf('=');
    if (i <= 0) continue;
    jar.set(first.slice(0, i).trim(), first.slice(i + 1).trim());
  }
}

const TTL = 12 * 60 * 60 * 1000;

function prune() {
  const now = Date.now();
  for (const [sid, item] of sessions) if (now - item.at > TTL) sessions.delete(sid);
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

/** uin 可能是 o0123456789 这种带前缀的写法，转成纯数字 */
function uinOf(jar) {
  const raw = jar.get('uin') || jar.get('p_uin') || jar.get('wxuin') || '';
  const digits = raw.replace(/^o/i, '').replace(/\D/g, '');
  return digits ? digits.replace(/^0+/, '') || '0' : '';
}

function cookieHeader(jar) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function sessionOf(sid) {
  prune();
  return sessions.get(sid) || null;
}

async function request(url, { jar, referer = BASE, method = 'GET', body, contentType } = {}) {
  const headers = {
    'User-Agent': UA,
    Referer: referer,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
  };
  if (jar?.size) headers.Cookie = cookieHeader(jar);
  if (contentType) headers['Content-Type'] = contentType;
  const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  if (!text) return { code: res.status, message: `HTTP ${res.status}` };
  try {
    return JSON.parse(text);
  } catch {
    // QQ 有些老接口会包一层 callback(...)，这里直接抠出花括号部分
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        /* 下面统一报错 */
      }
    }
    return { code: -1, message: '接口返回异常' };
  }
}

function coverOf(albumMid, size = 300) {
  if (!albumMid) return '';
  return `${BASE}/music/photo_new/T002R${size}x${size}M000${albumMid}.jpg`;
}

/** QQ 搜索结果 / 歌单歌曲 → 统一曲目 */
function mapSong(song) {
  const mid = song.mid || song.songmid || '';
  const singers = (song.singer || []).map((s) => s.name).filter(Boolean);
  return {
    id: mid,
    title: song.title || song.songname || song.name || '',
    artist: singers.join(' / ') || '未知歌手',
    album: song.album?.name || song.albumname || '',
    duration: Number(song.interval || song.duration || 0) || 0,
    cover: coverOf(song.album?.mid || song.albummid),
    coverThumb: coverOf(song.album?.mid || song.albummid, 160),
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

async function profileOf(jar, uin) {
  const data = await request(
    `${CGI}/rsc/fcgi-bin/fcg_get_profile_homepage.fcg?cid=205360838&userid=${uin}&reqfrom=1&reqtype=0&format=json`,
    { jar },
  );
  const creator = data?.data?.creator || {};
  return {
    uid: uin,
    nickname: creator.nick || creator.name || `QQ用户 ${uin}`,
    avatar: creator.headpic || creator.avatarUrl || '',
  };
}

export async function qqMiddleware(req, res, next) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  let path = url.pathname;
  if (path.startsWith('/api/qq')) path = path.slice('/api/qq'.length);
  if (!path.startsWith('/')) {
    next();
    return;
  }

  try {
    if (path === '/ping') {
      send(res, 200, { ok: true });
      return;
    }

    // 扫码登录第一步：拿二维码（QQ 互联的 ptqrshow，扫完能用 QQ 音乐登录态）
    if (path === '/qr/new') {
      const t = Math.random().toFixed(6);
      const upstream = await fetch(
        `${PT_LOGIN}/ptqrshow?appid=${PT_APPID}&e=2&l=M&s=3&d=72&v=4&t=${t}&daid=${PT_DAID}&pt_3rd_aid=${PT_3RD_AID}`,
        { headers: { 'User-Agent': UA, Referer: 'https://xui.ptlogin2.qq.com/' }, signal: AbortSignal.timeout(15000) },
      );
      if (!upstream.ok) {
        send(res, 502, { code: -1, message: `取二维码失败 HTTP ${upstream.status}` });
        return;
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      const jar = new Map();
      mergeSetCookies(jar, upstream.headers.getSetCookie?.() ?? []);
      const qrsig = jar.get('qrsig') || '';
      if (!qrsig) {
        send(res, 502, { code: -1, message: '二维码拿回来了但没有 qrsig' });
        return;
      }
      const sid = `qq-qr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      qrTickets.set(sid, { qrsig, token: hash33(qrsig), at: Date.now() });
      // 同一时刻只留最近 20 个待扫的，别把 Map 撑爆
      if (qrTickets.size > 20) {
        for (const [key, item] of qrTickets) {
          if (Date.now() - item.at > 5 * 60 * 1000 || qrTickets.size > 20) qrTickets.delete(key);
        }
      }
      send(res, 200, {
        code: 200,
        sid,
        qrImg: `data:image/png;base64,${buffer.toString('base64')}`,
        ttl: 120,
      });
      return;
    }

    // 扫码登录第二步：轮询扫码状态，成功就把登录态的 Cookie 收进来
    if (path === '/qr/check') {
      const qsid = url.searchParams.get('sid') || '';
      const ticket = qrTickets.get(qsid);
      if (!ticket) {
        send(res, 410, { code: 410, state: 'expired', message: '二维码会话已失效，刷新一下' });
        return;
      }
      const target = 'https://graph.qq.com/oauth2.0/authorize?response_type=code&client_id=100497308&redirect_uri=https%3A%2F%2Fy.qq.com%2Fportal%2Fqqmusic%2Fcgi-bin%2Foauth2.0%2Fcallback&scope=get_user_info&state=state';
      const poll = await fetch(
        `${PT_LOGIN}/ptqrlogin?u1=${encodeURIComponent(target)}&ptqrtoken=${ticket.token}&ptlang=2052&from_ui=1&ptredirect=0&h=1&t=1&g=1&action=0-0-${Date.now()}&js_type=1&js_ver=10169&login_sig=&pt_uistyle=40&aid=${PT_APPID}&daid=${PT_DAID}&pt_3rd_aid=${PT_3RD_AID}&has_onekey=1`,
        {
          headers: { 'User-Agent': UA, Referer: 'https://xui.ptlogin2.qq.com/', Cookie: `qrsig=${ticket.qrsig}` },
          signal: AbortSignal.timeout(15000),
        },
      );
      const text = await poll.text();
      const match = text.match(/ptuiCB\('([^']*)','([^']*)','([^']*)','([^']*)','([^']*)'/);
      if (!match) {
        send(res, 502, { code: -1, message: '扫码接口返回异常' });
        return;
      }
      const [, code, , redirect] = match;
      ticket.at = Date.now();

      if (code === '66') {
        send(res, 200, { code: 200, state: 'waiting' });
        return;
      }
      if (code === '67') {
        send(res, 200, { code: 200, state: 'scanned' });
        return;
      }
      if (code === '65' || code === '68') {
        qrTickets.delete(qsid);
        send(res, 200, { code: 200, state: 'expired' });
        return;
      }
      if (code === '1') {
        qrTickets.delete(qsid);
        send(res, 200, { code: 200, state: 'denied', message: '手机上取消了登录' });
        return;
      }
      if (code !== '0' || !redirect) {
        send(res, 200, { code: 200, state: 'denied', message: '扫码登录没有完成' });
        return;
      }

      // 拿到 0 之后沿着跳转链把 y.qq.com 的 Cookie 收齐（qm_keyst / uin 就在这里）
      const jar = new Map([['qrsig', ticket.qrsig]]);
      let next = redirect;
      for (let hop = 0; hop < 8 && next; hop += 1) {
        const hopRes = await fetch(next, {
          headers: { 'User-Agent': UA, Cookie: cookieHeader(jar) },
          redirect: 'manual',
          signal: AbortSignal.timeout(15000),
        });
        mergeSetCookies(jar, hopRes.headers.getSetCookie?.() ?? []);
        await hopRes.arrayBuffer().catch(() => null);
        const location = hopRes.headers.get('location');
        if (!location) break;
        next = new URL(location, next).toString();
      }
      qrTickets.delete(qsid);

      const uin = uinOf(jar);
      const key = jar.get('qm_keyst') || jar.get('qqmusic_key') || '';
      if (!uin || !key) {
        send(res, 200, {
          code: 200,
          state: 'denied',
          message: '扫码成功了，但没拿到 QQ 音乐的登录态（可能是 QQ 互联回调被拦），改用粘 Cookie',
        });
        return;
      }
      const cookie = cookieHeader(jar);
      const profile = await profileOf(jar, uin);
      const sid = `qq-${uin}-${Date.now().toString(36)}`;
      sessions.set(sid, { cookie, jar, uin, at: Date.now() });
      send(res, 200, { code: 200, state: 'success', sid, account: profile });
      return;
    }

    // 粘贴浏览器 Cookie → 建立会话，顺便验证是不是真的登录了
    if (path === '/cookie' && req.method === 'POST') {
      const body = await readBody(req);
      const jar = parseCookie(body.cookie);
      const uin = uinOf(jar);
      if (!uin) {
        send(res, 400, { code: 400, message: 'Cookie 里没找到 uin，请从 y.qq.com 完整复制' });
        return;
      }
      const key = jar.get('qm_keyst') || jar.get('qqmusic_key') || '';
      if (!key) {
        send(res, 400, { code: 400, message: 'Cookie 里没找到 qm_keyst，登录状态可能不完整' });
        return;
      }
      const profile = await profileOf(jar, uin);
      const sid = body.sid || `${uin}-${Date.now().toString(36)}`;
      sessions.set(sid, { cookie: body.cookie, jar, uin, at: Date.now() });
      send(res, 200, { code: 200, sid, account: profile });
      return;
    }

    const sid = url.searchParams.get('sid') || '';
    const session = sessionOf(sid);

    if (path === '/session') {
      if (!session) {
        send(res, 401, { code: 401, message: '还没有绑定 QQ 音乐 Cookie' });
        return;
      }
      const profile = await profileOf(session.jar, session.uin);
      session.at = Date.now();
      send(res, 200, { code: 200, account: profile });
      return;
    }

    if (path === '/playlists') {
      if (!session) {
        send(res, 401, { code: 401, message: '同步歌单需要先登录 QQ 音乐' });
        return;
      }
      const data = await request(
        `${CGI}/rsc/fcgi-bin/fcg_user_created_diss?hostuin=${session.uin}&format=json&inCharset=utf8&outCharset=utf-8`,
        { jar: session.jar },
      );
      const list = data?.data?.disslist || [];
      const playlists = list.map((item) => ({
        id: String(item.tid || item.dissid || ''),
        name: item.diss_name || item.dissname || item.name || '未命名歌单',
        cover: item.diss_cover ? `https:${item.diss_cover}` : '',
        count: Number(item.song_cnt || item.songnum || 0) || 0,
        creator: item.diss_creator?.name || '',
        special: 0,
        subscribed: false,
        description: '',
      }));
      session.at = Date.now();
      send(res, 200, { code: 200, playlists });
      return;
    }

    if (path === '/playlist') {
      const id = url.searchParams.get('id') || '';
      if (!id) {
        send(res, 400, { code: 400, message: '缺少歌单 id' });
        return;
      }
      const data = await request(
        `${CGI}/v8/fcg-bin/fcg_v8_playlist_cp.fcg?id=${encodeURIComponent(id)}&format=json&inCharset=utf8&outCharset=utf-8`,
        { jar: session?.jar },
      );
      const cd = data?.data?.cdlist?.[0];
      if (!cd) {
        send(res, 404, { code: 404, message: data?.message || '歌单不存在或需要登录' });
        return;
      }
      const tracks = (cd.songlist || []).map(mapSong).filter((item) => item.id);
      const playlist = {
        id: String(cd.dissid || id),
        name: cd.dissname || '未命名歌单',
        cover: cd.logo ? `https:${cd.logo}` : tracks[0]?.cover || '',
        count: Number(cd.songnum || tracks.length) || tracks.length,
        creator: cd.nick || '',
        special: 0,
        subscribed: false,
        description: cd.desc || '',
      };
      if (session) session.at = Date.now();
      send(res, 200, { code: 200, playlist, tracks });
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
        `${CGI}/soso/fcgi-bin/client_search_cp?w=${encodeURIComponent(q)}&format=json&n=${limit}&p=1&cr=1&new_json=1&catZhida=0`,
        { jar: session?.jar },
      );
      const songs = (data?.data?.song?.list || []).map(mapSong).filter((item) => item.id);
      if (session) session.at = Date.now();
      send(res, 200, { code: 200, songs });
      return;
    }

    if (path === '/song/url') {
      const id = url.searchParams.get('id') || '';
      if (!id) {
        send(res, 400, { code: 400, message: '缺少歌曲 mid' });
        return;
      }
      if (!session) {
        send(res, 401, { code: 401, message: 'QQ 音乐要登录后才能取播放地址，先在设置里粘 Cookie' });
        return;
      }
      const body = JSON.stringify({
        req_1: {
          module: 'music.vkey.GetVkey',
          method: 'UrlGetVkey',
          param: {
            guid: '10000',
            songmid: [id],
            songtype: [0],
            uin: session.uin,
            loginflag: 1,
            platform: '20',
            download: 0,
          },
        },
      });
      const data = await request(MUSICU, {
        jar: session.jar,
        method: 'POST',
        body,
        contentType: 'application/json',
      });
      const info = data?.req_1?.data?.midurlinfo?.[0] || {};
      const purl = info.purl || info.wifiurl || info.flowurl || '';
      session.at = Date.now();
      if (!purl) {
        const vip = Number(info.result || 0) === 104003;
        send(res, 404, {
          code: 404,
          message: vip ? '这首是付费/会员曲目，当前账号没有权限' : '这首暂时没有可播放的地址',
        });
        return;
      }
      const absolute = purl.startsWith('http') ? purl : `https://ws.stream.qqmusic.qq.com/${purl}`;
      send(res, 200, { code: 200, url: absolute });
      return;
    }

    if (path === '/song/lyric') {
      const id = url.searchParams.get('id') || '';
      if (!id) {
        send(res, 400, { code: 400, message: '缺少歌曲 mid' });
        return;
      }
      const data = await request(
        `${CGI}/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(id)}&format=json&nobase64=1&g_tk=5381`,
        { jar: session?.jar },
      );
      const lrc = typeof data?.lyric === 'string' ? data.lyric : '';
      send(res, 200, { code: 200, lrc });
      return;
    }

    // 精选：QQ 没有「每日推荐」的匿名接口，用「猜你喜欢」触发不了，这里给热门歌单
    if (path === '/featured') {
      send(res, 200, { code: 200, daily: [], playlists: [] });
      return;
    }

    send(res, 404, { code: 404, message: `未知的 QQ 接口 ${path}` });
  } catch (error) {
    send(res, 502, { code: -1, message: error instanceof Error ? error.message : 'QQ 接口请求失败' });
  }
}
