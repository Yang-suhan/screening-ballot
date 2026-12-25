import { drawFilms, tally } from './vote.mjs';

const stage = document.querySelector('#stage');
const source = document.querySelector('#source');
const home = document.querySelector('#home');
home.innerHTML = stage.innerHTML;
let groupSize;
let dataset;
let films;
let ballots;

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
  stage.replaceChildren(heading, element('p', description, 'intro'));
  heading.focus();
}

function button(label, action, className = 'primary') {
  const control = element('button', label, className);
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
}

function fitTicketTitles(heading) {
  let lastWidth;
  const observer = new ResizeObserver(([entry]) => {
    const width = Math.floor(entry.contentRect.width);
    if (width < 2 || width === lastWidth) return;
    lastWidth = width;
    for (const title of heading.children) {
      title.style.removeProperty('font-size');
      const needed = title.scrollWidth;
      if (needed > width) {
        const size = parseFloat(getComputedStyle(title).fontSize);
        title.style.fontSize = Math.floor(size * (width - 1) / needed * 10) / 10 + 'px';
      }
    }
  });
  observer.observe(heading);
  return observer;
}

function showResults() {
  const rows = tally(films, ballots);
  const winners = rows.filter(row => row.votes === rows[0].votes);
  screen('투표 결과', winners.length > 1 ? '공동 1위 후보를 함께 보고 최종 상영작을 정하세요.' : '');
  const ticket = element('div', '', 'ticket');
  const heading = element('h2', '', 'ticket-titles');
  for (const { name } of winners) {
    heading.append(element('span', name, 'ticket-title'));
  }
  ticket.append(element('span', winners.length === 1 ? '오늘의 상영작' : '공동 1위', 'ticket-label'), heading);
  stage.insertBefore(ticket, stage.querySelector('.intro'));
  const titleObserver = fitTicketTitles(heading);
  const lists = element('div', '', 'results');
  for (const [title, entries, value] of [
    ['받은 표', rows, row => `${row.votes}표`],
    [dataset.sample ? '샘플 순위' : 'AI 언급 순위', [...rows].sort((a, b) => a.rank - b.rank),
      row => `${row.rank}위`],
  ]) {
    const column = element('section');
    column.append(element('h2', title));
    const list = element('ul', '', 'result');
    for (const row of entries) {
      const item = element('li');
      item.append(element('strong', row.name), element('span', value(row)));
      list.append(item);
    }
    column.append(list);
    lists.append(column);
  }
  stage.append(lists, button('새로 투표하기', () => {
    titleObserver.disconnect();
    stage.replaceChildren(home.content.cloneNode(true));
    updateSource(null);
    bindSetup();
    document.querySelector('#setup button').focus();
  }, 'secondary'));
}

function handoff() {
  const turn = ballots.length + 1;
  screen(`${turn}번째 관객`, '화면을 다음 사람에게 넘기세요. 앞 사람의 선택은 가려져 있어요.');
  stage.append(button('투표 시작', ballot));
}

function ballot() {
  screen('보고 싶은 영화', '최대 두 편을 골라 주세요.');
  const progress = element('p', `${ballots.length + 1} / ${groupSize}`, 'progress');
  progress.setAttribute('aria-label', `${groupSize}명 중 ${ballots.length + 1}번째 투표`);
  stage.querySelector('.intro').before(progress);
  const picked = new Set();
  const options = element('div', '', 'options');
  const submit = button('선택 완료', () => {
    if (!picked.size) return;
    ballots.push([...picked]);
    if (ballots.length === groupSize) showResults();
    else handoff();
  });
  const status = element('p', '0편 선택', 'hint');
  status.setAttribute('role', 'status');
  submit.disabled = true;
  for (const film of films) {
    const control = button(film.name, () => {
      if (picked.has(film.id)) picked.delete(film.id);
      else if (picked.size < 2) picked.add(film.id);
      else {
        status.textContent = '최대 두 편까지 고를 수 있어요. 선택한 영화 하나를 먼저 해제하세요.';
        return;
      }
      control.setAttribute('aria-pressed', String(picked.has(film.id)));
      status.textContent = `${picked.size}편 선택`;
      submit.disabled = picked.size === 0;
    }, 'option');
    control.setAttribute('aria-pressed', 'false');
    options.append(control);
  }
  stage.append(options, status, submit);
}

function updateSource(data) {
  const note = source.querySelector('p');
  if (data?.sample) {
    note.textContent = '샘플 모드 · 이 투표에는 가상의 영화와 순위를 사용합니다.';
  } else if (data) {
    note.textContent = `${data.week}주차 한국 영화 카테고리입니다. 순위는 AI 답변에서의 언급 지표입니다.`;
  } else {
    note.textContent = '한국 영화 카테고리의 AI 언급 순위를 사용합니다. 관객 수나 작품 평점과는 별개의 지표입니다.';
  }
}

function bindSetup() {
  const setup = document.querySelector('#setup');
  const people = document.querySelector('#people');
  const steps = [...setup.querySelectorAll('[data-step]')];
  function setPeople(total) {
    people.value = String(total);
    steps[0].setAttribute('aria-disabled', String(total === 2));
    steps[1].setAttribute('aria-disabled', String(total === 8));
  }
  for (const step of steps) {
    step.addEventListener('click', () => {
      if (step.getAttribute('aria-disabled') === 'true') return;
      setPeople(Number(people.value) + Number(step.dataset.step));
    });
  }
  setPeople(3);
  setup.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = setup.querySelector('[type=submit]');
    const feedback = document.querySelector('#feedback');
    groupSize = Number(document.querySelector('#people').value);
    submit.disabled = true;
    feedback.textContent = '영화 후보를 불러오는 중…';
    try {
      const response = await fetch('/api/films');
      const payload = await response.json();
      if (!response.ok) {
        feedback.textContent = payload.message;
        return;
      }
      dataset = payload;
      films = drawFilms(dataset.films);
      ballots = [];
      updateSource(dataset);
      handoff();
    } catch {
      feedback.textContent = '후보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    } finally {
      submit.disabled = false;
    }
  });
}

bindSetup();
