@echo off
chcp 65001 >nul
rem 远程访问用的临时公网隧道（cloudflared 快速隧道，不需要账号）
rem 先确保本机的开发服务器在跑：npm run dev
set EXE=%LOCALAPPDATA%\ANNAI\cloudflared.exe
if not exist "%EXE%" (
  echo 找不到 cloudflared.exe，请重新下载到 %EXE%
  pause
  exit /b 1
)
"%EXE%" tunnel --url http://127.0.0.1:5273 --no-autoupdate
pause