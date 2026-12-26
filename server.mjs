import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createRooms, readJson, RoomError } from './rooms.mjs';

const category = 'content-film-korean';
const upstream = new URL('https://www.genrank.com/api/v2/categories/content-film-korean/rankings?language=ko&limit=24');
const publicFiles = new Map([
  ['/', ['index.html', 'text/html']],
  ['/cinema.webp', ['cinema.webp', 'image/webp']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/vote.mjs', ['vote.mjs', 'text/javascript']],
]);
const sampleFilms = ['나무 우체국', '밤기차의 창문', '월요일의 파도', '다락방 천문대',
  '귤 상자 편지', '여덟 번째 정류장', '바람의 수선집', '새벽의 종이배']
  .map((name, index) => ({ id: String(index + 1), name, rank: index + 1 }));

function json(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

function normalize(data) {
  if (data?.category?.key !== category || !/^\d{4}-\d{2}-\d{2}$/.test(data.week_start ?? '') ||
      !Array.isArray(data.rankings)) {
    throw new Error('Invalid rankings response');
  }
  const seen = new Set();
  const films = [];
  for (const row of data.rankings) {
    if (typeof row?.id !== 'string' || !row.id || seen.has(row.id) ||
        typeof row.name !== 'string' || !row.name.trim() || !Number.isInteger(row.rank) || row.rank < 1) {
      continue;
    }
    seen.add(row.id);
    films.push({ id: row.id, name: row.name.trim(), rank: row.rank });
  }
  if (films.length < 6) throw new Error('Insufficient film candidates');
  return { sample: false, week: data.week_start, films };
}

export function createApp({ key, sample = false, request = fetch, now = Date.now } = {}) {
  const rooms = createRooms(now);
  let cached;
  let expiry = 0;
  let retryAt = 0;
  let pending;

  async function readFilms() {
    if (now() < expiry) return cached;
    if (now() < retryAt) throw new Error('Upstream temporarily unavailable');
    if (!pending) {
      pending = (async () => {
        const result = await request(upstream, {
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
          redirect: 'error',
        });
        if (!result.ok) {
          const retry = result.headers.get('Retry-After');
          const delay = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - now();
          retryAt = now() + Math.max(60_000, Number.isFinite(delay) ? delay : 0);
          throw new Error('Upstream rejected the request');
        }
        cached = normalize(await result.json());
        expiry = now() + 6 * 60 * 60 * 1000;
        return cached;
      })().catch(error => {
        retryAt = Math.max(retryAt, now() + 60_000);
        throw error;
      }).finally(() => { pending = undefined; });
    }
    return pending;
  }

  async function dataset() {
    if (sample) return { sample: true, week: null, films: sampleFilms };
    if (!key) throw new RoomError(503, '서버에 GenRank 무료 API 키를 설정해 주세요.');
    try {
      return await readFilms();
    } catch {
      throw new RoomError(503, 'GenRank 영화 데이터를 잠시 가져올 수 없어요. 잠시 뒤 다시 시도해 주세요.');
    }
  }

  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    const path = req.url.split('?')[0];
    const room = /^\/api\/rooms\/([A-Za-z0-9_-]{16})(?:\/(vote|close))?$/.exec(path);
    if (path === '/api/films' || path === '/api/rooms' || room) {
      const method = path === '/api/rooms' || room?.[2] ? 'POST' : 'GET';
      if (req.method !== method) {
        res.setHeader('Allow', method);
        return json(res, 405, { message: '지원하지 않는 요청입니다.' });
      }
      try {
        if (path === '/api/films') {
          const data = await dataset();
          const films = data.films.map(({ name }) => ({ name })).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
          return json(res, 200, { ...data, films });
        }
        if (path === '/api/rooms') {
          await readJson(req);
          return json(res, 201, rooms.create(await dataset()));
        }
        if (!room[2]) return json(res, 200, rooms.get(room[1]));
        const payload = await readJson(req);
        const result = room[2] === 'vote' ? rooms.vote(room[1], payload) : rooms.close(room[1], payload);
        return json(res, 200, result);
      } catch (error) {
        if (error instanceof RoomError) return json(res, error.status, { message: error.message });
        return json(res, 500, { message: '요청을 처리하지 못했어요. 다시 시도해 주세요.' });
      }
    }
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return json(res, 405, { message: 'GET만 지원합니다.' });
    }
    const entry = publicFiles.get(path);
    if (!entry) return json(res, 404, { message: '페이지를 찾을 수 없습니다.' });
    const [file, contentType] = entry;
    try {
      const body = await readFile(new URL('./public/' + file, import.meta.url));
      res.writeHead(200, { 'Content-Type': contentType.startsWith('text/') ? contentType + '; charset=utf-8' : contentType });
      res.end(body);
    } catch {
      json(res, 500, { message: '화면 파일을 불러올 수 없습니다.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sample = process.argv.includes('--sample');
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 4173);
  createApp({ sample, key: process.env.GENRANK_API_KEY }).listen(port, host, () => {
    console.log('오늘의 상영표: http://' + host + ':' + port + (sample ? ' (샘플)' : ''));
  });
}
