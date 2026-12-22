# Windows 릴리스

또르 Windows x64 설치 파일은 기본 브랜치의 `Verify Toru` 검사가 성공했을 때만 릴리스 후보로 빌드됩니다. PR 검사에서는 설치 파일을 빌드해 확인하지만 업로드하지 않습니다.

1. 버전을 올리는 PR에서 `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`을 함께 갱신합니다.
2. PR을 병합하면 현재 `main`의 성공한 검사에 연결된 커밋만 확인합니다. `0.1.0`이나 기존 태그·릴리스와 같은 버전은 건너뜁니다.
3. 저장소 Actions 변수를 `TORU_WINDOWS_RELEASE_MODE=draft`로 설정하면 설치 파일과 SHA-256 목록을 공개되지 않는 GitHub 릴리스 초안에 올립니다. 다른 설정값이나 빈 값이면 실행하지 않습니다. 이 워크플로에는 공개 단계가 없습니다.

### Gmail 데스크톱 등록

별도 인증 서버가 필요하지 않습니다. [Google 데스크톱 OAuth](https://developers.google.com/identity/protocols/oauth2/native-app)의 공개 클라이언트 등록값은 설치 파일에서 추출할 수 있습니다. 사용자 인증에는 PKCE와 요청별 state를 사용합니다. 웹 애플리케이션용 시크릿이나 사용자 인증 정보는 절대 포함하지 않습니다.

- GitHub 환경 `toru-windows-desktop`을 `main`에 한정합니다. 환경 시크릿 `TORU_BUNDLED_GOOGLE_DESKTOP`은 Google에서 받은 **데스크톱 앱** JSON의 `installed` 아래 `client_id`, `client_secret` 두 필드만 이 순서로 담은 공백 없는 JSON입니다. 저장소나 로그에 값을 기록하지 않습니다.
- 배포 빌드만 이 등록값을 사용합니다. PR 시험 빌드는 가짜 값을 사용합니다. `.github/scripts/check-desktop-client.cjs`는 형식 오류, 네이티브 실행 파일 누락, 프런트엔드에 등록값이 포함된 경우를 검사합니다.
- PR과 배포 후보 모두 일회용 GitHub 호스팅 Windows 환경에서 NSIS 설치 후 실행합니다. `.github/scripts/check-installed-mail.cjs`는 이 실행에만 별도 WebView2 프로필을 지정하고 Windows UI Automation으로 설정 → 메일 → 메일 열기 → 로그인, 루프백 리디렉션과 PKCE, 권한 거절 후 재시도·취소를 검사합니다. 주소 끌기 데이터는 프런트엔드 단위 검사에서 확인합니다. Google로 이동하지 않으며 실제 계정 승인·메일 수신이나 다른 프로그램에 마우스로 놓는 동작은 별도 검증이 필요합니다.
- Google 앱이 테스트 상태이면 등록된 계정만 사용할 수 있습니다. 공개 심사 여부는 설치 파일 배포와 별개입니다.

현재 Windows 코드 서명은 설정하지 않았습니다. 서명되지 않은 설치 파일은 Windows에서 게시자를 확인할 수 없다는 경고가 나올 수 있습니다. 이 워크플로는 macOS 배포나 설치된 앱의 자동 업데이트를 설정하지 않습니다.
