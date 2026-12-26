import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from './server.mjs';
import { drawFilms, tally } from './public/vote.mjs';

const films = Array.from({ length: 12 }, (_, index) => ({
  id: String(index + 1), name: 'Film ' + (index + 1), rank: index + 1,
}));
const data = { category: { key: 'content-film-korean' }, week_start: '2026-12-20', rankings: films };

async function running(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  return (path, options) => fetch('http://127.0.0.1:' + server.address().port + path, options);
}

test('draw, duplicate ballots and tied first place', () => {
  const card = drawFilms(films, () => 0);
  assert.equal(new Set(card.map(row => row.id)).size, 6);
  assert.equal(card.filter(row => row.rank <= 3).length, 3);
  const [a, b] = card;
  const result = tally(card, [[a.id, a.id], [b.id, 'invalid']]);
  assert.deepEqual(result.slice(0, 2).map(row => row.votes), [1, 1]);
});

test('sample app works without key, no arbitrary paths', async t => {
  const get = await running(t, { sample: true });
  assert.match(await (await get('/')).text(), /오늘의 상영표/);
  assert.equal((await get('/server.mjs')).status, 404);
  const payload = await (await get('/api/films')).json();
  assert.equal(payload.sample, true);
  assert.ok(payload.films.length >= 6);
});

test('live contract keeps token server-side and caches concurrent requests', async t => {
  let calls = 0;
  const get = await running(t, {
    key: 'test-token',
    request: async (url, options) => {
      calls++;
      assert.equal(url.pathname, '/api/v2/categories/content-film-korean/rankings');
      assert.equal(url.searchParams.get('language'), 'ko');
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      return Response.json(data);
    },
  });
  const replies = await Promise.all([get('/api/films'), get('/api/films'), get('/api/films')]);
  for (const reply of replies) {
    assert.equal(reply.status, 200);
    const body = await reply.text();
    assert.equal(JSON.parse(body).sample, false);
    assert.ok(!body.includes('test-token'));
  }
  assert.equal(calls, 1);
});

test('rate limiting cools down and an absent key fails clearly', async t => {
  let stamp = 0;
  let calls = 0;
  const get = await running(t, {
    key: 'test-token', now: () => stamp,
    request: async () => ++calls === 1
      ? new Response(null, { status: 429, headers: { 'Retry-After': '120' } })
      : Response.json(data),
  });
  assert.equal((await get('/api/films')).status, 503);
  stamp = 61_000;
  assert.equal((await get('/api/films')).status, 503);
  assert.equal(calls, 1);
  stamp = 121_000;
  assert.equal((await get('/api/films')).status, 200);
  const missingKey = await running(t, {});
  assert.equal((await missingKey('/api/films')).status, 503);
});

test('30 separate devices vote, host closes, and ranks are revealed only after closure', async t => {
  const call = await running(t, { sample: true });
  const send = (path, data) => call(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const created = await send('/api/rooms', {});
  assert.equal(created.status, 201);
  const room = await created.json();
  const path = '/api/rooms/' + room.id;
  const publicState = await (await call(path)).json();
  assert.equal(publicState.hostKey, undefined);
  assert.ok(publicState.films.every(film => film.rank === undefined && film.votes === undefined));
  const original = publicState.films[0].id;
  const another = publicState.films[1].id;
  const voters = Array.from({ length: 30 }, () => crypto.randomUUID());
  const replies = await Promise.all(voters.map(voter => send(path + '/vote', { voter, films: [original] })));
  assert.ok(replies.every(response => response.status === 200));
  const changed = await send(path + '/vote', { voter: voters[0], films: [another] });
  assert.equal((await changed.json()).count, 30);
  assert.equal((await send(path + '/vote', { voter: voters[0], films: [another, another] })).status, 400);
  assert.equal((await send(path + '/close', { hostKey: 'wrong' })).status, 403);
  assert.equal((await call(path + '/close')).status, 405);

  const closed = await send(path + '/close', { hostKey: room.hostKey });
  const result = await closed.json();
  assert.equal(result.closed, true);
  assert.equal(result.hostKey, undefined);
  assert.equal(result.films[0].votes, 29);
  assert.equal(result.films[1].votes, 1);
  assert.ok(result.films.every(film => Number.isInteger(film.rank)));
  assert.deepEqual(await (await call(path)).json(), result);
  assert.equal((await send(path + '/vote', { voter: voters[1], films: [another] })).status, 409);
});

test('expired rooms disappear and oversized JSON receives 413', async t => {
  let now = 0;
  const call = await running(t, { sample: true, now: () => now });
  const options = { method: 'POST', headers: { 'Content-Type': 'application/json' } };
  const large = await call('/api/rooms', { ...options, body: JSON.stringify({ filler: 'x'.repeat(5000) }) });
  assert.equal(large.status, 413);
  const response = await call('/api/rooms', { ...options, body: '{}' });
  const room = await response.json();
  now = 6 * 60 * 60 * 1000;
  assert.equal((await call('/api/rooms/' + room.id)).status, 404);
});

