const stage = document.querySelector('#stage');
const source = document.querySelector('#source p');
let roomId = new URLSearchParams(location.search).get('room');
let hostKey = roomId && localStorage.getItem('host:' + roomId);
let room;
let timer;
let view;
let networkStatus;
let count;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function screen(title, description) {
  const heading = element('h1', title);
  heading.id = 'stage-title';
  heading.tabIndex = -1;
  networkStatus = element('p', '', 'hint feedback');
  networkStatus.setAttribute('role', 'status');
  stage.replaceChildren(heading, element('p', description, 'intro'), networkStatus);
  heading.focus();
}

function button(label, action, className = 'primary') {
  const control = element('button', label, className);
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
}

async function api(path, body) {
  const options = { signal: AbortSignal.timeout(12_000) };
  if (body) {
    Object.assign(options, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body) });
  }
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.message);
    error.status = response.status;
    throw error;
  }
  return data;
}

function roomPath(action = '') {
  return '/api/rooms/' + encodeURIComponent(roomId) + action;
}

function fitTicketTitles(heading) {
  let lastWidth;
  const observer = new ResizeObserver(([entry]) => {
    const width = Math.floor(entry.contentRect.width);
    if (width < 2 || width === lastWidth) return;
    lastWidth = width;
    for (const title of heading.children) {
      title.style.removeProperty('font-size');
      if (title.scrollWidth > width) {
        const size = parseFloat(getComputedStyle(title).fontSize);
        title.style.fontSize = Math.floor(size * (width - 1) / title.scrollWidth * 10) / 10 + 'px';
      }
    }
  });
  observer.observe(heading);
}

function showResults() {
  const rows = room.films;
  const winners = room.count ? rows.filter(row => row.votes === rows[0].votes) : [];
  screen('투표 결과', winners.length > 1 ? '공동 1위 후보 중 최종 상영작을 함께 골라 보세요.' : '');
  const ticket = element('div', '', 'ticket');
  const heading = element('h2', '', 'ticket-titles');
  for (const { name } of winners) heading.append(element('span', name, 'ticket-title'));
  const label = winners.length > 1 ? '공동 1위' : winners.length === 1 ? '오늘의 상영작' : '아직 들어온 표가 없어요';
  ticket.append(element('span', label, 'ticket-label'));
  if (winners.length) {
    ticket.append(heading);
    fitTicketTitles(heading);
  }
  const lists = element('div', '', 'results');
  for (const [title, entries, suffix, field] of [
    ['받은 표', rows, '표', 'votes'],
    [room.sample ? '샘플 순위' : 'AI 언급 순위', [...rows].sort((a, b) => a.rank - b.rank), '위', 'rank'],
  ]) {
    const column = element('section');
    column.append(element('h2', title));
    const list = element('ul', '', 'result');
    for (const row of entries) {
      const item = element('li');
      item.append(element('strong', row.name), element('span', row[field] + suffix));
      list.append(item);
    }
    column.append(list);
    lists.append(column);
  }
  stage.insertBefore(ticket, networkStatus);
  stage.insertBefore(lists, networkStatus);
  const home = element('a', '새 투표방 만들기', 'new-room');
  home.href = '/';
  stage.insertBefore(home, networkStatus);
}

function showHost() {
  screen('투표방이 열렸어요', '아래 링크를 참가자에게 보내세요. 이 화면에서 투표를 마감하면 모두의 기기에 결과가 나타납니다.');
  const share = element('input', '', 'share-link');
  share.value = location.origin + '/?room=' + roomId;
  share.readOnly = true;
  share.setAttribute('aria-label', '참가자 초대 링크');
  const copy = button('초대 링크 복사', async () => {
    try {
      await navigator.clipboard.writeText(share.value);
      networkStatus.textContent = '링크를 복사했어요.';
    } catch {
      share.select();
      networkStatus.textContent = '선택된 링크를 복사해 주세요.';
    }
  }, 'secondary');
  count = element('p', '', 'group-count');
  count.setAttribute('role', 'status');
  const close = button('투표 마감하고 결과 공개', async () => {
    if (!window.confirm('투표를 마감하고 모든 참가자에게 결과를 공개할까요?')) return;
    close.disabled = true;
    try {
      applyRoom(await api(roomPath('/close'), { hostKey }));
    } catch (error) {
      networkStatus.textContent = error.message;
      close.disabled = false;
    }
  });
  stage.insertBefore(share, networkStatus);
  stage.insertBefore(copy, networkStatus);
  stage.insertBefore(count, networkStatus);
  stage.insertBefore(close, networkStatus);
}

function voterId() {
  let id = localStorage.getItem('voter:' + roomId);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('voter:' + roomId, id);
  }
  return id;
}

function showBallot() {
  screen('보고 싶은 영화', '최대 두 편을 골라 주세요. AI 언급 순위는 마감 뒤 공개됩니다.');
  const picked = new Set();
  const options = element('div', '', 'options');
  const selection = element('p', '0편 선택', 'hint');
  selection.setAttribute('role', 'status');
  const submit = button('투표 보내기', async () => {
    submit.disabled = true;
    for (const option of options.children) option.disabled = true;
    try {
      const saved = await api(roomPath('/vote'), { voter: voterId(), films: [...picked] });
      sessionStorage.setItem('voted:' + roomId, 'yes');
      applyRoom(saved);
    } catch (error) {
      if (error.status === 409) await refresh();
      if (view === 'ballot') {
        networkStatus.textContent = error.message;
        submit.disabled = false;
        for (const option of options.children) option.disabled = false;
      }
    }
  });
  submit.disabled = true;
  for (const film of room.films) {
    const control = button(film.name, () => {
      if (picked.has(film.id)) picked.delete(film.id);
      else if (picked.size < 2) picked.add(film.id);
      else {
        selection.textContent = '최대 두 편까지 고를 수 있어요.';
        return;
      }
      control.setAttribute('aria-pressed', String(picked.has(film.id)));
      selection.textContent = picked.size + '편 선택';
      submit.disabled = !picked.size;
    }, 'option');
    control.setAttribute('aria-pressed', 'false');
    options.append(control);
  }
  for (const node of [options, selection, submit]) stage.insertBefore(node, networkStatus);
}

function applyRoom(next) {
  if (!next.closed && (room?.closed || (room && next.count < room.count))) return;
  room = next;
  source.textContent = room.sample ? '샘플 모드 · 가상의 영화와 순위를 사용합니다.'
    : room.week + '주차 한국 영화 카테고리입니다. 순위는 AI 답변에서의 언급 지표입니다.';
  const nextView = room.closed ? 'results' : hostKey ? 'host'
    : sessionStorage.getItem('voted:' + roomId) ? 'waiting' : 'ballot';
  if (nextView !== view) {
    view = nextView;
    if (view === 'results') {
      clearInterval(timer);
      showResults();
    } else if (view === 'host') showHost();
    else if (view === 'ballot') showBallot();
    else screen('투표를 보냈어요', '진행자가 마감하면 이 화면에 결과와 AI 언급 순위가 표시됩니다.');
  }
  if (view === 'host') {
    const label = room.count + '명 투표 완료';
    if (count.textContent !== label) count.textContent = label;
  }
}

let refreshing = false;
async function refresh() {
  if (refreshing || room?.closed) return;
  refreshing = true;
  try {
    applyRoom(await api(roomPath()));
    if (networkStatus?.dataset.reconnecting) {
      networkStatus.textContent = '';
      delete networkStatus.dataset.reconnecting;
    }
  } catch (error) {
    if (error.status === 404) {
      clearInterval(timer);
      screen('투표방을 열 수 없어요', error.message);
      const back = element('a', '홈으로 이동', 'new-room');
      back.href = '/';
      stage.append(back);
    } else {
      const status = networkStatus || document.querySelector('#feedback');
      status.textContent = '연결을 다시 시도하고 있어요.';
      status.dataset.reconnecting = 'yes';
    }
  } finally {
    refreshing = false;
  }
}

function startPolling() {
  timer = setInterval(refresh, 2500);
}

if (roomId) {
  screen('투표방 연결 중', '잠시만 기다려 주세요.');
  startPolling();
  void refresh();
} else {
  const setup = document.querySelector('#setup');
  setup.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = setup.querySelector('button');
    const feedback = document.querySelector('#feedback');
    feedback.textContent = '영화 후보를 불러오는 중…';
    submit.disabled = true;
    try {
      const created = await api('/api/rooms', {});
      roomId = created.id;
      hostKey = created.hostKey;
      localStorage.setItem('host:' + roomId, hostKey);
      history.replaceState(null, '', '/?room=' + roomId);
      applyRoom(created);
      startPolling();
    } catch (error) {
      feedback.textContent = error.message || '잠시 뒤 다시 시도해 주세요.';
      submit.disabled = false;
    }
  });
}
