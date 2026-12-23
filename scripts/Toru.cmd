@echo off
rem 또르 앱 창 실행 (Rust/exe 빌드 전 임시 실행기). 주소창 없는 독립 창 + 전용 프로필.
set "HERE=%~dp0.."
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
start "" "%EDGE%" --app="file:///%HERE:\=/%/dist-app/index.html" --user-data-dir="%LOCALAPPDATA%\Toru\profile" --window-size=1360,860
