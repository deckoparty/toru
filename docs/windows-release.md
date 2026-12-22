# Windows 릴리스

또르 Windows x64 설치 파일은 기본 브랜치의 `Verify Toru` 검사가 성공했을 때만 릴리스 후보로 빌드됩니다. PR 검사에서는 설치 파일을 빌드해 확인하지만 업로드하지 않습니다.

1. 버전을 올리는 PR에서 `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`을 함께 갱신합니다.
2. PR을 병합하면 현재 `main`의 성공한 검사에 연결된 커밋만 확인합니다. `0.1.0`이나 기존 태그·릴리스와 같은 버전은 건너뜁니다.
3. 저장소 Actions 변수를 `TORU_WINDOWS_RELEASE_MODE=draft`로 설정하면 설치 파일과 SHA-256 목록을 공개되지 않는 GitHub 릴리스 초안에 올립니다. 다른 설정값이나 빈 값이면 실행하지 않습니다. 이 워크플로에는 공개 단계가 없습니다.

### Gmail 인증 서버

배포 후보를 빌드하기 전에 승인된 `google-relay/` Worker를 준비합니다. 배포 대상 계정과 Workers 쓰기 권한, Gmail 데이터 처리 범위를 확인하세요. Google의 외부 테스트 사용 제한과 공개 심사 요건은 별개입니다.

1. `google-relay/`에서 Wrangler로 `wrangler.jsonc`의 배포 대상과 IP별 요청 제한을 확인합니다. `wrangler deploy --dry-run`은 업로드하지 않습니다. `npm test`는 모의 Google 응답으로 코드 교환과 갱신을 확인합니다.
2. 승인된 계정에 Worker를 배포하고 Google **데스크톱** 클라이언트의 두 값을 Worker 비밀 바인딩 `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`에 설정합니다. 요청 본문이나 토큰을 로깅하거나 저장하지 않습니다. 앱, 저장소, 빌드 환경에 비밀값을 넣지 마세요.
3. GitHub Actions 저장소 변수 `TORU_GOOGLE_RELAY_ORIGIN`에는 이 Worker의 HTTPS 원점만 지정합니다(경로·끝 슬래시 없음). 배포 빌드는 `GET /client`의 공개 ID를 확인하고, 원점이 없거나 서버가 작동하지 않으면 중단합니다. PR의 설치 파일 시험 빌드에는 운영 서버를 연결하지 않습니다.
4. 실제 설정이 없는 PC에서 로그인과 받은 메일 조회, 토큰 갱신을 확인한 뒤 공개합니다. 앱이 원점을 고정하므로 서버 주소를 바꾸거나 반납하기 전에 기존 배포본의 연결을 고려해야 합니다.

현재 Windows 코드 서명은 설정하지 않았습니다. 서명되지 않은 설치 파일은 Windows에서 게시자를 확인할 수 없다는 경고가 나올 수 있습니다. 이 워크플로는 macOS 배포나 설치된 앱의 자동 업데이트를 설정하지 않습니다.
