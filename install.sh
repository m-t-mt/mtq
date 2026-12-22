#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=========================================="
echo "  CmdVault (mtq) Linux / Ubuntu 一键安装"
echo "=========================================="
echo "当前目录: $SCRIPT_DIR"
echo ""

chmod +x "$SCRIPT_DIR/mtq.sh" "$SCRIPT_DIR/cmdq.py" "$SCRIPT_DIR/install.sh"

if command -v python3 >/dev/null 2>&1; then
  echo "[OK] 检测到 Python 3: $(python3 --version)"
elif command -v node >/dev/null 2>&1; then
  echo "[OK] 检测到 Node.js: $(node --version)"
else
  echo "[错误] 未检测到 python3 或 node，请先安装其中之一（如 sudo apt install python3）。" >&2
  exit 1
fi

ALIAS_LINE="alias mtq=\"$SCRIPT_DIR/mtq.sh\""

install_to_rc() {
  local rc_file="$1"
  [ -f "$rc_file" ] || touch "$rc_file"
  if grep -q '^alias mtq=' "$rc_file"; then
    sed -i.bak "s|^alias mtq=.*|$ALIAS_LINE|" "$rc_file" && rm -f "${rc_file}.bak"
    echo "[OK] 已更新 $rc_file 中的 mtq 别名"
  else
    printf '\n# CmdVault 命令速查工具\n%s\n' "$ALIAS_LINE" >> "$rc_file"
    echo "[OK] 已写入 $rc_file"
  fi
}

SHELL_NAME="$(basename "${SHELL:-bash}")"
if [ "$SHELL_NAME" = "zsh" ]; then
  install_to_rc "$HOME/.zshrc"
  RC_TIP="source ~/.zshrc"
else
  install_to_rc "$HOME/.bashrc"
  RC_TIP="source ~/.bashrc"
fi

if ! command -v xclip >/dev/null 2>&1 && ! command -v wl-copy >/dev/null 2>&1 && ! command -v xsel >/dev/null 2>&1; then
  echo "[提示] 如需终端一键复制到系统剪贴板，可执行: sudo apt install -y xclip"
fi

echo ""
echo "安装完成！请执行以下刷新命令（或重开终端）后即可使用："
echo "  $RC_TIP"
echo ""
echo "常用测试："
echo "  mtq           # 交互式速查"
echo "  mtq usb       # 查 USB/串口命令（输入 r1 直接执行）"
echo "  mtq -c ros2   # 查 ROS 2 命令"
echo "  mtq web       # 启动 Web 界面"
