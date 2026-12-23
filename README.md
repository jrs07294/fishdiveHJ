# FISH DIVE — Vercel 배포 가이드

모바일·PC 실시간 카메라 촬영, Kaggle 19종 어종 DB 매칭, 보관함 발견 장소 지도, 그리고 **API 키 비노출 서버 프록시**가 모두 포함된 완성 패키지입니다.

## 폴더 구성
- `public/index.html` : 웹사이트 화면 (API 키 없음)
- `api/analyze.js` : Vercel 서버리스 API (서버 환경변수의 `OPENAI_API_KEY`로만 OpenAI 호출)
- `vercel.json` : 카메라·GPS 권한 헤더 및 서버 함수 설정
- `package.json` : 프로젝트 메타데이터

## 2분 만에 무료 배포하기 (코딩 도구 설치 불필요)
1. 이 `.zip` 파일의 압축을 풉니다.
2. [GitHub](https://github.com)에 로그인해 새 저장소(Repository, 예: `fish-dive`)를 만들고, 압축을 푼 **폴더 안의 파일과 폴더(`public/`, `api/`, `vercel.json`, `package.json`)를 그대로 업로드**합니다.
3. [Vercel](https://vercel.com)에 GitHub 계정으로 로그인 → **Add New → Project**에서 방금 만든 `fish-dive` 저장소를 선택(Import)합니다.
4. **Environment Variables(환경변수)** 항목을 펼쳐 아래 값을 입력합니다.
   - **Key:** `OPENAI_API_KEY`
   - **Value:** 본인의 OpenAI API 키 (`sk-proj-...`) *(보안을 위해 OpenAI 대시보드에서 재발급한 키 사용 권장)*
5. **Deploy** 버튼을 누르면 약 30초 뒤 `https://fish-dive-xxx.vercel.app` 주소가 생성됩니다.

## 주요 보안 및 카메라 장점
- **실시간 카메라 & GPS 정상 작동:** iframe 샌드박스가 아닌 독립 HTTPS 도메인에서 열리므로 스마트폰(iOS/Android)과 PC 웹캠 모두 권한 팝업 후 즉시 촬영됩니다. (전/후면 카메라 전환 지원)
- **API 키 완전 비공개:** 방문자가 `F12` 개발자 도구를 열어도 `/api/analyze` 요청만 보일 뿐, 본인의 OpenAI API 키는 절대 노출되지 않습니다.
