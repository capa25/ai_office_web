/*
 * AI 비서실 웹 대시보드 공개 설정.
 * 여기에는 공개돼도 되는 값만 둡니다. RELAY_SHARED_KEY 같은 비밀값은 절대 넣지 마세요.
 */
window.AI_OFFICE_CONFIG = {
  // Google Cloud 콘솔 > 사용자 인증 정보 > OAuth 웹 클라이언트 ID
  // (승인된 JavaScript 원본에 https://<깃허브아이디>.github.io 등록)
  GOOGLE_CLIENT_ID: "755670286587-3vfao2369or7qcoc80cctkdvqqi1bqnu.apps.googleusercontent.com",

  // Render 에 배포한 릴레이 주소 (끝에 / 없이)
  RELAY_URL: "https://ai-office-relay-pdsf.onrender.com",
};
