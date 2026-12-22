@echo off
chcp 65001 >nul
echo 正在启动 CmdVault 命令速查库 Web 界面...
where node >nul 2>nul
if %errorlevel%==0 (
    node "%~dp0server.mjs"
    pause
    exit /b %errorlevel%
)
where python >nul 2>nul
if %errorlevel%==0 (
    python "%~dp0cmdq.py" web
    pause
    exit /b %errorlevel%
)
echo 错误：未检测到 Node.js 或 Python，请至少安装其一。
pause
exit /b 1
