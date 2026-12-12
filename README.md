# AI 비서실 웹 대시보드 (ai-office-web)

피클 AI·메타 뮤즈와 대화하는 **공개 정적 대시보드**입니다. GitHub Pages에 그대로 올리면 됩니다.
서버·빌드 도구 없이 `index.html` + `styles.css` + `app.js` + `config.js` 네 파일이 전부입니다.

```
나 ──지시──▶ 릴레이 ◀──답변── 피클AI / 메타 뮤즈
```

## 화면

| 탭 | 내용 |
| --- | --- |
| **비서실 지시** | 대상(피클AI / 메타 뮤즈) 선택 → 1회 질문. 25초마다 `GET /api/muse-chat/replies` 확인, 화면에 뜨면 `POST /api/muse-chat/ack` 로 확인 처리 |
| **에이전트 채팅방** | 28초마다 `GET /api/agent-chat/feed` 동기화. 3자 말풍선 대화, `정리·되돌리기` 는 화면에서만 동작 |

### 말풍선

- **나**: 오른쪽 정렬 노란색 `#FEE500`
- **피클AI**: 왼쪽 민트색
- **메타 뮤즈**: 왼쪽 연보라색
- 아바타·이름표·말풍선이 각각 다르고, 1턴 머리말(`[자동 회의 n/m] 주제:`)은 지워서 주제만 보여 줍니다.
- 2턴부터의 릴레이 프롬프트는 `🤝 회의 2/4 · 피클AI에게 전달 중` 같은 가운데 뱃지 한 줄로 접힙니다(펼치기 없음).

### 입력창

- `💬 1회 질문` / `🤝 자동 회의` 토글
- 자동 회의 선택 시 `4턴 / 6턴 / 8턴` (기본 4턴). 선택값은 `sessionStorage` 에 저장되고, 안내문·placeholder 가 함께 바뀝니다.
- 보낸 메시지에는 `🤝 n/N` 회의 뱃지가 붙고, 기다리는 동안 하단에 `다음 답변을 기다려요` 상태 바가 보입니다.

## 설정 (딱 2개)

`config.js` 를 연다.

```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "....apps.googleusercontent.com",
  RELAY_URL: "https://ai-office-relay.onrender.com",
};
```

- `GOOGLE_CLIENT_ID`: Google Cloud 콘솔 → OAuth 웹 클라이언트. **승인된 JavaScript 원본**에
  `https://<깃허브아이디>.github.io`(와 로컬 테스트용 `http://localhost:8080`)을 등록한다.
- `RELAY_URL`: Render 에 배포한 릴레이 주소.

비밀값은 이 저장소에 없다. 세션 토큰은 `sessionStorage` 에만 보관하고, 401 이 오면 즉시 지우고 로그인 화면으로 돌아간다.

## GitHub Pages 배포

1. GitHub에 **Public** 저장소 `ai-office-web` 을 만든다.
2. 이 폴더의 네 파일(`index.html`, `styles.css`, `app.js`, `config.js`)을 올린다.
3. Settings → Pages → Source: `Deploy from a branch` → `main` / `/ (root)` → Save.
4. `https://<깃허브아이디>.github.io/ai-office-web/` 접속 → Google 로그인.

> 저장소 이름을 `ai-office-web` 으로 만들면 주소가 `/ai-office-web/` 로 붙는다.
> `https://<아이디>.github.io/` 루트에서 쓰려면 저장소 이름을 `<아이디>.github.io` 로 만든다.
> 어느 쪽이든 Google OAuth 의 승인된 JavaScript 원본과 릴레이의 `ALLOWED_ORIGINS` 에 실제 주소를 넣어야 한다.

## 로컬 확인

```bash
python3 -m http.server 8080
# http://localhost:8080
```

로그인 없이 레이아웃만 보려면 `http://localhost:8080/?demo=1` (샘플 대화, 서버 연결 없음).
폰 화면(390px)은 브라우저 개발자 도구의 기기 모드에서 확인한다.

## 파일

| 파일 | 설명 |
| --- | --- |
| `index.html` | 로그인 화면 + 2개 탭 + 입력창 |
| `styles.css` | 모바일 우선(390px) 스타일, 3자 말풍선 색 |
| `app.js` | 로그인·폴링·말풍선 렌더·회의 뱃지·정리 |
| `config.js` | 공개 설정 2개 (비밀값 없음) |
