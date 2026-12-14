@echo off
chcp 65001 >nul
rem 只给后台/计划任务用：把 cloudflared 的输出写进日志，方便读取公网地址
set EXE=%LOCALAPPDATA%\ANNAI\cloudflared.exe
"%EXE%" tunnel --url http://127.0.0.1:5273 --no-autoupdate > "%LOCALAPPDATA%\ANNAI\tunnel-live.log" 2>&1