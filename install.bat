@echo off
chcp 65001 >nul
setlocal

set "TARGET_DIR=%~dp0"
if "%TARGET_DIR:~-1%"=="\" set "TARGET_DIR=%TARGET_DIR:~0,-1%"

echo ==========================================
echo   CmdVault (mtq) Windows 一键安装脚本
echo ==========================================
echo 当前目录: %TARGET_DIR%
echo.

where node >nul 2>nul
if %errorlevel%==0 (
    echo [OK] 检测到 Node.js 环境
) else (
    where python >nul 2>nul
    if %errorlevel%==0 (
        echo [OK] 检测到 Python 环境
    ) else (
        echo [警告] 未检测到 Node.js 或 Python，请至少安装其一后再运行 mtq。
        echo.
    )
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$target = '%TARGET_DIR%';" ^
  "$cur = [Environment]::GetEnvironmentVariable('Path', 'User');" ^
  "$parts = @($cur -split ';' | Where-Object { $_ -ne '' });" ^
  "if ($parts -notcontains $target) {" ^
  "  [Environment]::SetEnvironmentVariable('Path', (($parts + $target) -join ';'), 'User');" ^
  "  Write-Host '[OK] 已将当前目录添加到用户环境变量 Path。' -ForegroundColor Green" ^
  "} else {" ^
  "  Write-Host '[OK] 当前目录已在用户环境变量 Path 中，无需重复添加。' -ForegroundColor Yellow" ^
  "}"

echo.
echo 安装完成！请【重新打开一个终端窗口】，然后测试：
echo   mtq          - 交互式查询常用命令
echo   mtq usb      - 搜索并执行命令（输入 r1 直接运行）
echo   mtq web      - 启动并自动打开 Web 管理页面
echo.
pause
