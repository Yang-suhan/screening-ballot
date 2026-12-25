import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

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

  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return json(res, 405, { message: 'GET만 지원합니다.' });
    }
    const path = req.url.split('?')[0];
    if (path === '/api/films') {
      if (sample) return json(res, 200, { sample: true, week: null, films: sampleFilms });
      if (!key) return json(res, 503, { message: '서버에 GenRank 무료 API 키를 설정해 주세요.' });
      try {
        return json(res, 200, await readFilms());
      } catch {
        return json(res, 503, { message: 'GenRank 영화 데이터를 잠시 가져올 수 없어요. 잠시 뒤 다시 시도해 주세요.' });
      }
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
