import { once } from 'node:events';
import { createApp } from './server.mjs';

const sample = process.argv.includes('--sample');
const key = process.env.GENRANK_API_KEY;

if (!sample && !key?.trim()) {
  console.error('GENRANK_API_KEY를 현재 셸 또는 서버 환경 변수에 설정하세요.');
  process.exitCode = 1;
} else {
  const server = createApp({ key, sample });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port + '/api/films';
    const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) {
      throw new Error('영화 목록을 가져오지 못했습니다. 키 상태와 GenRank 호출 한도를 확인하세요.');
    }
    const result = await response.json();
    if (result.sample !== sample || !Array.isArray(result.films) || result.films.length < 6 ||
        (!sample && !/^\d{4}-\d{2}-\d{2}$/.test(result.week ?? ''))) {
      throw new Error('앱의 영화 목록 응답 형식이 예상과 다릅니다.');
    }
    const mode = sample ? '샘플' : 'GenRank 실데이터 ' + result.week + '주차';
    console.log(mode + ' 확인, 영화 후보 ' + result.films.length + '편.');
  } catch (error) {
    console.error(error instanceof Error && error.message.startsWith('영화 목록')
      ? error.message : '영화 목록 확인에 실패했습니다. 로컬 서버와 연결 상태를 확인하세요.');
    process.exitCode = 1;
  } finally {
    if (server.listening) server.close();
  }
}
