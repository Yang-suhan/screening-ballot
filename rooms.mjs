import { randomBytes } from 'node:crypto';
import { drawFilms, tally } from './public/vote.mjs';

const lifespan = 6 * 60 * 60 * 1000;
const maxRooms = 128;
const maxBallots = 60;
const token = () => randomBytes(24).toString('base64url');

export class RoomError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RoomError(415, 'JSON 요청이 필요합니다.');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 4096) {
      req.resume();
      throw new RoomError(413, '요청이 너무 큽니다.');
    }
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // Return the same error for malformed JSON and unexpected top-level values.
  }
  throw new RoomError(400, '요청 형식을 확인해 주세요.');
}

function publicRoom(room) {
  const { id, closed, sample, week, films, ballots } = room;
  return {
    id, closed, sample, week, count: ballots.size, capacity: maxBallots,
    films: closed ? tally(films, ballots.values()) : films.map(({ id, name }) => ({ id, name })),
  };
}

export function createRooms(now) {
  const rooms = new Map();

  function lookup(id) {
    const room = rooms.get(id);
    if (!room || room.expiresAt <= now()) {
      rooms.delete(id);
      throw new RoomError(404, '투표방이 만료됐거나 존재하지 않아요.');
    }
    return room;
  }

  return {
    create(dataset) {
      for (const [id, room] of rooms) {
        if (room.expiresAt <= now()) rooms.delete(id);
      }
      if (rooms.size >= maxRooms) throw new RoomError(503, '열린 방이 너무 많아요. 잠시 뒤 다시 시도해 주세요.');
      const id = randomBytes(12).toString('base64url');
      const hostKey = token();
      const room = {
        id, hostKey, closed: false, sample: dataset.sample, week: dataset.week,
        films: drawFilms(dataset.films), ballots: new Map(), expiresAt: now() + lifespan,
      };
      rooms.set(id, room);
      return { ...publicRoom(room), hostKey };
    },
    get(id) {
      return publicRoom(lookup(id));
    },
    vote(id, { voter, films }) {
      const room = lookup(id);
      if (room.closed) throw new RoomError(409, '진행자가 투표를 마감했어요.');
      if (typeof voter !== 'string' || !/^[a-f0-9-]{36}$/.test(voter) ||
          !Array.isArray(films) || films.length < 1 || films.length > 2 ||
          new Set(films).size !== films.length ||
          films.some(id => !room.films.some(film => film.id === id))) {
        throw new RoomError(400, '이 방의 영화 한 편 또는 두 편을 선택해 주세요.');
      }
      if (!room.ballots.has(voter) && room.ballots.size >= maxBallots) {
        throw new RoomError(409, '이 방의 투표 인원이 다 찼어요.');
      }
      room.ballots.set(voter, films);
      return publicRoom(room);
    },
    close(id, { hostKey }) {
      const room = lookup(id);
      if (typeof hostKey !== 'string' || hostKey !== room.hostKey) {
        throw new RoomError(403, '진행자만 투표를 마감할 수 있어요.');
      }
      room.closed = true;
      return publicRoom(room);
    },
  };
}
