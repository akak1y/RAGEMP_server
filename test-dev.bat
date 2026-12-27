@echo off
chcp 65001 >nul
cd /d "%~dp0"
call npm run test:docker %*
exit /b %errorlevel%