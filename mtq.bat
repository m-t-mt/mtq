@echo off
chcp 65001 >nul
where node >nul 2>nul
if %errorlevel%==0 (
    node "%~dp0cli.mjs" %*
    exit /b %errorlevel%
)
where python >nul 2>nul
if %errorlevel%==0 (
    python "%~dp0cmdq.py" %*
    exit /b %errorlevel%
)
echo 错误：未检测到 Node.js 或 Python，请至少安装其一。
exit /b 1
