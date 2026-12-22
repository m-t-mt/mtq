# CmdVault · 个人常用命令速查库（Web + 终端 CLI 双形态）

零第三方依赖，**Web 图形界面**与**终端命令行**共用同一份 `data/commands.json`，Windows（Node.js）与 Ubuntu / ROS 2（Python 3）均可开箱即用。

---

## 目录结构

```text
cmd-vault/
├── data/
│   └── commands.json   # 所有命令与分类数据（放进 Git 即可跨设备同步）
├── web/                # Web 前端页面（HTML / CSS / JS）
├── server.mjs          # Node.js 零依赖本地 Web 服务
├── cli.mjs             # Node.js 零依赖终端 CLI
├── cmdq.py             # Python 3 零依赖全功能入口（Ubuntu 推荐，支持 CLI + Web）
├── start-web.bat       # Windows 双击启动 Web 并自动打开浏览器
├── mtq.bat             # Windows 终端快捷命令（输入 mtq，自动兼容 Node/Python）
├── mtq.sh              # Ubuntu / Linux 终端快捷命令（输入 mtq）
├── install.bat         # Windows 新电脑一键配置脚本（双击即可）
└── install.sh          # Ubuntu / Linux 新电脑一键配置脚本
```

---

## 新电脑一键部署

- **Ubuntu / ROS 2 电脑**：
  ```bash
  git clone https://github.com/m-t-mt/mtq.git ~/mtq
  cd ~/mtq && bash install.sh && source ~/.bashrc
  ```

- **其他 Windows 电脑**：
  ```powershell
  git clone https://github.com/m-t-mt/mtq.git
  ```
  进入下载好的 `mtq` 文件夹，双击 `install.bat`（自动将当前目录加入用户 `Path`），重开终端即可使用 `mtq` / `mtq web`。

---

## 快速上手

### 1. Windows 使用

- **启动 Web 界面**：双击 `start-web.bat`，或在任意终端执行：
  ```powershell
  mtq web
  ```
  自动打开 `http://127.0.0.1:3456`（按 `/` 或 `Ctrl+K` 搜索，填参按 `Enter` 直接复制，按住 `⋮⋮` 手柄可拖拽卡片和左侧目录排序）。

- **终端速查 CLI**（已将 `D:\project\cmd-vault` 加入用户 `Path`，重开终端后任意目录可用）：
  ```powershell
  mtq                  # 进入交互式搜索模式（输入 r1 直接执行，输入 1 复制）
  mtq usb              # 查所有 USB 相关指令（输入 r1 直接在当前目录执行）
  mtq 查ip             # 按中文用途搜索
  mtq -c ros2 topic    # 只在 ROS 2 分类下搜 topic
  mtq --fav            # 只看收藏命令
  mtq -r status        # 直接执行第 1 条匹配结果（无需手动复制）
  mtq -1 lsusb         # 直接把第 1 条匹配结果复制到剪贴板
  mtq add              # 在终端交互式新增命令
  ```

---

### 2. Ubuntu / ROS 2 使用

将本目录通过 Git 同步到 Ubuntu 后（例如 `~/cmd-vault`）：

```bash
chmod +x ~/cmd-vault/mtq.sh ~/cmd-vault/cmdq.py
echo 'alias mtq="$HOME/cmd-vault/mtq.sh"' >> ~/.bashrc
source ~/.bashrc
```

之后在任意终端即可使用：
```bash
mtq                # 交互式速查
mtq usb            # 查 USB / 串口命令
mtq -c ros2 bag    # 查 ROS 2 bag 命令
mtq add            # 终端新增一条命令
mtq web            # 启动本地 Web 界面 (http://127.0.0.1:3456)
```

> Ubuntu 下如需 CLI 自动复制到系统剪贴板，可安装 `sudo apt install xclip`（Wayland 桌面安装 `wl-clipboard`）。

---

## 跨电脑 Git 同步

在任意电脑的 Web 页面或终端里增删、排序命令后，进入仓库目录推送更新：
```bash
git add data/commands.json && git commit -m "update commands" && git push
```
另一台电脑进入目录拉取即可同步：
```bash
git pull
```
