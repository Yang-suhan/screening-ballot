# 오늘의 상영표

진행자가 투표방을 만들어 초대 링크를 공유한다. 참가자는 로그인 없이 자기 기기에서 한국 영화 후보 중 한 편 또는 두 편을 고른다. 진행자가 마감하면 참가자 화면에 모임의 투표 결과와 GenRank AI 언급 순위가 함께 공개된다. 순위 상위 세 편과 그 아래 후보 세 편을 섞으며, 동점은 공동 1위로 표시한다.

## 실행

Node.js 20 이상에서 별도 의존성 설치 없이 실행한다.

```powershell
node --test test.mjs
node server.mjs --sample

```

브라우저에서 http://127.0.0.1:4173을 연다. 샘플은 가상의 영화와 순위를 사용하며 운영 제출 데이터와 구분된다. 방마다 최대 60개 브라우저의 투표를 받는다. 같은 브라우저와 방의 재투표는 기존 표를 교체한다. 익명 투표이므로 서로 다른 브라우저가 같은 사람인지 확인하지 않는다. 초대 링크로 들어가는 참가자는 계속 열린 페이지에서 결과를 자동으로 받는다. 방은 생성 후 최대 6시간 동안 단일 서버 프로세스 메모리에만 유지한다. 무료 호스팅이 재시작하거나 잠들면 저장된 방과 표가 사라질 수 있다.

실데이터를 사용하려면 [GenRank 무료 키](https://www.genrank.com/api-key)를 본인 계정에서 발급하고 실행 환경의 GENRANK_API_KEY에 비밀로 설정한 뒤 node server.mjs를 실행한다. 키는 서버 환경에만 넣고 채팅과 GitHub에 붙여넣지 않는다. 별도 모델 API나 유료 API를 호출하지 않는다. 배포 환경은 비밀 환경 변수를 지원하는 무료 호스팅을 사용할 수 있으며 PORT와 HOST 환경 변수를 읽는다.


## 실데이터 한 번 확인하기

GenRank 무료 API 키를 발급한 뒤 아래 블록을 프로젝트 폴더의 로컬 PowerShell에서 실행한다. 입력값은 화면에 표시하지 않으며 검증이 끝나면 현재 셸 환경에서 제거한다. 검증 명령은 임시 로컬 포트에서 앱을 띄워 실제 API 경로를 호출하고 기준 주차와 후보 수를 출력한다. 이미 켜 둔 샘플 서버에는 영향을 주지 않는다.

```powershell
$secret = Read-Host 'GenRank 무료 API 키' -AsSecureString
try {
    $env:GENRANK_API_KEY = [Net.NetworkCredential]::new('', $secret).Password
    node verify-data.mjs
} finally {
    Remove-Item Env:GENRANK_API_KEY -ErrorAction SilentlyContinue
    $secret.Dispose()
}

```

샘플 경로만 확인할 때는 `node verify-data.mjs --sample`을 실행한다.


## 무료 배포 준비

이 폴더를 단독 GitHub 저장소의 루트에 두고 Render의 Blueprint Path에 render.yaml을 지정한다. 웹 서비스 하나와 Free 플랜을 확인하고 GenRank API 키를 서비스 환경 변수에 입력한다. 유휴 상태에서 첫 로딩이 지연될 수 있다.

[Render Blueprint 문서](https://render.com/docs/blueprint-spec) · [Render 무료 서비스 조건](https://render.com/docs/free)

## 출처와 동작

- 출처 [GenRank.com 한국 영화](https://www.genrank.com/ko-kr/c/content-film-korean)
- GET /api/v2/categories/content-film-korean/rankings?language=ko&limit=24
- 공개 화면은 출처와 기준 주차를 표시한다. 서버는 한 카테고리의 응답만 6시간 캐시하고 동시에 들어온 새 조회를 합친다. 호출 제한이나 응답 실패 시 상태를 표시하고 샘플로 자동 전환하지 않는다.
- Codex를 사용해 콘셉트, 코드 및 테스트 초안을 작성했다. 사용자 검토 및 승인 후에만 대회 제출을 진행한다.
