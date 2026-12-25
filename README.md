# mtq (CmdVault)

轻量级个人常用命令速查与管理工具，提供 **终端 CLI** 与 **本地 Web** 双形态，共用同一份本地 JSON 数据文件（`data/commands.json`），零第三方依赖，支持 Windows、Ubuntu / Linux 及 macOS 开箱即用。

内置 **Git / Ubuntu / ROS 2 / Windows / SSH** 常用指令库，支持自由增删、分类管理与多设备 Git 同步。

---

## 核心特性

- **零依赖跨平台**：Windows 自动兼容 Node.js / Python 3，Linux / macOS 使用系统自带 Python 3 即可运行。
- **双端实时互通**：Web 界面与终端 CLI 直接读写同一份 `data/commands.json`，改动即时落盘。
- **中英文与拼音混合检索**：支持中文、英文、**拼音全拼及首字母**模糊搜索（如 `查ip`、`chaip`、`hebing`、`hb`、`chuankou`、`ck`、`mianmi`、`mm`），在无中文输入法的 Ubuntu / 机器人终端下同样顺手。
- **查到即执行与交互填参**：终端支持按序号直接执行或复制；带 `<参数>` 占位符的命令支持现场填参后执行/复制。
- **清爽可定制 Web 界面**：指令前置、低饱和配色（支持深浅色切换）、支持拖拽手柄排序、搜索高亮、5 秒撤销删除及 JSON 导入导出。

---

## 安装与配置

> **环境要求**：系统已安装 **Node.js** 或 **Python 3** 任一环境即可，无需安装任何第三方包。

### Linux / macOS（含 Ubuntu / ROS 2）

```bash
git clone https://github.com/m-t-mt/mtq.git ~/mtq
cd ~/mtq && bash install.sh && source ~/.bashrc
```

> 如需在 Linux 终端使用剪贴板复制功能，可安装 `xclip`（X11）或 `wl-clipboard`（Wayland）：
> `sudo apt install -y xclip`

### Windows

```powershell
git clone https://github.com/m-t-mt/mtq.git
cd mtq
.\install.bat
```

运行 `install.bat`（或直接双击）会将项目目录自动写入当前用户环境变量 `Path`，重新打开终端后即可在任意目录全局使用 `mtq`。

---

## 使用方式

### 1. 终端 CLI

在任意目录的终端中运行：

```bash
mtq                  # 进入交互式速查模式
mtq usb              # 模糊搜索（输入 r1 直接在当前目录执行，输入 1 复制）
mtq 查ip             # 支持中文用途与中英文混搜
mtq chaip            # 支持纯拼音 / 首字母搜索（如 hebing、hb、chuankou、mianmi）
mtq -c ros2 topic    # 按分类筛选（git / ubuntu / ros2 / windows / ssh / other）
mtq --fav            # 仅查看收藏命令
mtq -r status        # 直接执行第 1 条匹配结果（含 <参数> 时先引导填写）
mtq -1 lsusb         # 直接复制第 1 条匹配结果到剪贴板
mtq add              # 交互式新增一条命令到本地数据文件
mtq web              # 启动本地 Web 服务并自动打开浏览器
mtq --help           # 查看完整帮助
```

> **提示**：对于 `source`、`export`、`cd` 等需要作用于当前 Shell 环境的命令，选择执行时会自动复制到剪贴板并提示直接粘贴运行。

### 2. 本地 Web 界面

在终端执行 `mtq web`（Windows 也可直接双击 `start-web.bat`），服务默认监听 `http://127.0.0.1:3456` 并自动打开浏览器：

- **快捷搜索**：按 `/` 或 `Ctrl + K` 快速聚焦搜索框，按 `Esc` 清空搜索。
- **现场填参**：点击卡片中的「填参」输入参数，按 `Enter` 直接复制拼装后的完整命令。
- **拖拽排序**：悬停卡片或左侧分类目录，按住 `⋮⋮` 手柄拖动即可调整顺序并自动保存。
- **可选启动参数**：`mtq web --port 8080`（自定义端口）、`mtq web --no-open`（仅启动服务，适合 SSH 远程环境）。

---

## 项目结构

```text
mtq/
├── data/
│   └── commands.json   # 命令与分类数据文件（Web 与 CLI 共用）
├── web/                # Web 前端静态资源（HTML / CSS / JS）
├── server.mjs          # Node.js 零依赖本地 Web 服务
├── cli.mjs             # Node.js 零依赖终端 CLI
├── cmdq.py             # Python 3 零依赖全功能入口（支持 CLI 与 Web 服务）
├── mtq.bat             # Windows 终端入口脚本（自动兼容 Node.js / Python 3）
├── mtq.sh              # Linux / macOS 终端入口脚本
├── start-web.bat       # Windows 一键启动 Web 界面脚本
├── install.bat         # Windows 环境变量安装脚本
└── install.sh          # Linux / macOS 别名安装脚本
```

---

## 多设备数据同步

项目数据全部保存在 `data/commands.json` 中，可通过 Git 在多台设备间同步个人命令库。以下同步命令需先进入本地仓库根目录（例如 Linux 的 `~/mtq` 或 Windows 克隆后的 `mtq` 目录）再执行：

```bash
# 进入仓库根目录（按实际路径调整）
cd ~/mtq

# 推送本地更新
git add data/commands.json && git commit -m "update commands" && git push

# 在其他设备拉取最新命令库（需通过 git clone 获取，不能使用直接下载的 ZIP）
git pull
```

> 若使用公开仓库托管，请注意不要将真实密码、私钥或敏感凭证直接写入命令内容，建议使用 `<密码>`、`<目标IP>` 等占位符替代。
