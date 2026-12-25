#!/usr/bin/env python3
"""
CmdVault Python 3 兼容入口（零第三方依赖，专为 Ubuntu / ROS 2 环境开箱即用）。
与 Node.js 版共用同一份 data/commands.json 与 web/ 前端界面。
"""
import argparse
import datetime
import http.server
import json
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import sys
import urllib.parse
import webbrowser
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_FILE = BASE_DIR / "data" / "commands.json"
PINYIN_FILE = BASE_DIR / "data" / "pinyin.json"
WEB_DIR = BASE_DIR / "web"

_PINYIN_MAP = None
TECH_SPLIT_WORDS = (
    "windows", "ubuntu", "github", "ros2", "wifi", "ssh", "scp", "usb", "git", "com", "dns", "bag", "pid", "ip", "tf",
)


def load_pinyin_map():
    global _PINYIN_MAP
    if _PINYIN_MAP is not None:
        return _PINYIN_MAP
    try:
        with open(PINYIN_FILE, "r", encoding="utf-8") as f:
            _PINYIN_MAP = json.load(f)
    except Exception:
        _PINYIN_MAP = {}
    return _PINYIN_MAP


def to_pinyin_fields(fields, py_map):
    full_parts, init_parts = [], []
    for field in fields:
        f_chars, i_chars = [], []
        for ch in str(field or ""):
            if ch in py_map:
                py = py_map[ch]
                f_chars.append(py)
                i_chars.append(py[0])
            elif ch.isascii() and ch.isalnum():
                lo = ch.lower()
                f_chars.append(lo)
                i_chars.append(lo)
        if f_chars:
            full_parts.append("".join(f_chars))
        if i_chars:
            init_parts.append("".join(i_chars))
    return " ".join(full_parts), " ".join(init_parts)


def match_single_token(token, hay, full_py, init_py):
    if token in hay or token in full_py:
        return True
    if len(token) >= 2 and token.isascii() and token.isalnum() and token in init_py:
        return True
    return False


def match_token_with_pinyin(token, hay, full_py, init_py):
    if match_single_token(token, hay, full_py, init_py):
        return True
    if token.isascii() and token.isalnum():
        for w in TECH_SPLIT_WORDS:
            if len(token) > len(w):
                if token.endswith(w):
                    left = token[:-len(w)]
                    if match_single_token(left, hay, full_py, init_py) and match_single_token(w, hay, full_py, init_py):
                        return True
                if token.startswith(w):
                    right = token[len(w):]
                    if match_single_token(w, hay, full_py, init_py) and match_single_token(right, hay, full_py, init_py):
                        return True
    return False

RESET = "\033[0m"
BOLD = "\033[1m"
DIM = "\033[2m"
CYAN = "\033[36m"
YELLOW = "\033[33m"
GREEN = "\033[32m"
MAGENTA = "\033[35m"
ORANGE = "\033[38;5;208m"
BLUE = "\033[34m"
GRAY = "\033[90m"
CAT_COLOR = {"git": ORANGE, "ubuntu": MAGENTA, "ros2": CYAN, "windows": BLUE, "ssh": YELLOW, "other": GREEN}


def load_data():
    with open(DATA_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def save_data(data):
    tmp = DATA_FILE.with_suffix(f".{os.getpid()}.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, DATA_FILE)


def copy_clipboard(text: str) -> bool:
    if sys.platform.startswith("win"):
        try:
            r = subprocess.run(
                ["powershell", "-NoProfile", "-Command", "Set-Clipboard -Value ([Console]::In.ReadToEnd())"],
                input=text, text=True, check=False,
            )
            return r.returncode == 0
        except Exception:
            return False
    if sys.platform == "darwin":
        return subprocess.run(["pbcopy"], input=text, text=True, check=False).returncode == 0
    for cmd in (["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]):
        if shutil.which(cmd[0]):
            if subprocess.run(cmd, input=text, text=True, check=False).returncode == 0:
                return True
    return False


def normalize_tags(tags):
    if isinstance(tags, list):
        raw = [str(t).strip() for t in tags]
    elif isinstance(tags, str):
        raw = [t.lstrip("#").strip() for t in re.split(r"[,，\s]+", tags)]
    else:
        raw = []
    seen, out = set(), []
    for t in raw:
        if t and t not in seen:
            seen.add(t)
            out.append(t)
    return out


def slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9\u4e00-\u9fa5]+", "-", str(text).lower().strip()).strip("-")
    return cleaned or f"item-{secrets.token_hex(3)}"


def search_commands(data, query="", category="", fav_only=False):
    cat_map = {c["id"]: c for c in data.get("categories", [])}
    normalized_q = re.sub(r"([\u4e00-\u9fa5])([a-z0-9])", r"\1 \2", query.strip().lower())
    normalized_q = re.sub(r"([a-z0-9])([\u4e00-\u9fa5])", r"\1 \2", normalized_q)
    tokens = [t for t in normalized_q.split() if t]
    cat_q = category.strip().lower()
    results = []
    py_map = load_pinyin_map()
    for item in data.get("commands", []):
        if fav_only and not item.get("favorite"):
            continue
        if cat_q:
            cname = cat_map.get(item["category"], {}).get("name", item["category"]).lower()
            if item["category"].lower() != cat_q and cat_q not in cname:
                continue
        if tokens:
            cname = cat_map.get(item["category"], {}).get("name", item["category"])
            hay = " ".join([
                item.get("title", ""),
                item.get("command", ""),
                item.get("description", ""),
                cname,
                *item.get("tags", []),
            ]).lower()
            core_full, init_py = to_pinyin_fields([item.get("title", ""), cname, *item.get("tags", [])], py_map)
            desc_full, _ = to_pinyin_fields([item.get("description", "")], py_map)
            full_py = f"{core_full} {desc_full}"
            if not all(match_token_with_pinyin(t, hay, full_py, init_py) for t in tokens):
                continue
        results.append(item)
    if tokens:
        results.sort(key=lambda x: not bool(x.get("favorite")))
    return results


def highlight_cmd(cmd: str) -> str:
    return re.sub(r"<([^<>]+)>", lambda m: f"{YELLOW}<{m.group(1)}>{RESET}{BOLD}", cmd)


def resolve_params(raw_cmd: str) -> str:
    seen = []
    for m in re.finditer(r"<([^<>]+)>", raw_cmd):
        if m.group(1) not in seen:
            seen.append(m.group(1))
    if not seen:
        return raw_cmd
    print(f"\n{CYAN}检测到可变参数，请依次填写（直接回车保留原占位符）：{RESET}")
    vals = {}
    for ph in seen:
        v = input(f"  {YELLOW}<{ph}>{RESET} = ").strip()
        if v:
            vals[ph] = v
    return re.sub(r"<([^<>]+)>", lambda m: vals.get(m.group(1), m.group(0)), raw_cmd)


def execute_item(item):
    final_cmd = resolve_params(item["command"])
    if re.match(r"^\s*(source\b|\.\s+|export\b|cd\b)", final_cmd):
        ok = copy_clipboard(final_cmd)
        print(f"\n{YELLOW}提示：{RESET}source / export / cd 需要作用于当前终端本身，子进程执行无法保留环境。")
        print(f"{GREEN}✓ 已自动复制到剪贴板，请直接粘贴运行：{RESET}{final_cmd}\n" if ok else f"{CYAN}请直接复制运行：{RESET}{final_cmd}\n")
        return
    if re.search(r"\b(rm\s+-|reset\s+--hard|kill\s+-9|chmod\s+|usermod\s+|delete)\b", final_cmd, re.I):
        ans = input(f"\n{YELLOW}即将执行：{RESET}{final_cmd}\n{YELLOW}确认执行？(y/N): {RESET}").strip().lower()
        if ans not in ("y", "yes"):
            print(f"{DIM}已取消执行。{RESET}\n")
            return
    print(f"\n{GREEN}▶ 执行：{RESET}{BOLD}{final_cmd}{RESET}\n")
    rc = subprocess.run(final_cmd, shell=True).returncode
    print(f"\n{DIM}✓ 执行完成（退出码 0）{RESET}\n" if rc == 0 else f"\n{YELLOW}⚠ 命令结束（退出码 {rc}）{RESET}\n")


def print_results(items, data):
    cat_map = {c["id"]: c for c in data.get("categories", [])}
    if not items:
        print(f"\n{YELLOW}未找到匹配的命令。{RESET} 可用 {CYAN}mtq add{RESET} 添加新命令。\n")
        return
    print(f"\n{DIM}共匹配 {len(items)} 条命令：{RESET}\n")
    for idx, item in enumerate(items, 1):
        cname = cat_map.get(item["category"], {}).get("name", item["category"])
        ccol = CAT_COLOR.get(item["category"], CYAN)
        star = f"{YELLOW}★ {RESET}" if item.get("favorite") else ""
        print(f"{BOLD}[{idx}]{RESET} {star}{ccol}[{cname}]{RESET} {BOLD}{item['title']}{RESET}")
        print(f"    {GREEN}${RESET} {BOLD}{highlight_cmd(item['command'])}{RESET}")
        if item.get("description"):
            print(f"    {GRAY}{item['description']}{RESET}")
        if item.get("tags"):
            print(f"    {DIM}{' '.join('#' + t for t in item['tags'])}{RESET}")
        print()


def interactive_add():
    data = load_data()
    cats = " / ".join(f"{c['id']}({c['name']})" for c in data.get("categories", []))
    print(f"\n{BOLD}{CYAN}新增常用命令{RESET}（直接回车取消）\n")
    cat = input(f"分类 [{cats}] (默认 other): ").strip() or "other"
    title = input("命令用途（标题）: ").strip()
    if not title:
        print("已取消。")
        return
    cmd = input("具体命令（可用 <参数> 标记占位符）: ").strip()
    if not cmd:
        print("已取消。")
        return
    desc = input("说明/注意事项（可选）: ").strip()
    tags = normalize_tags(input("标签（空格或逗号分隔，可选）: ").strip())
    fav = input("加入收藏置顶？(y/N): ").strip().lower() in ("y", "yes")
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    data["commands"].insert(0, {
        "id": f"{slugify(cat)}-{secrets.token_hex(4)}",
        "category": cat,
        "title": title,
        "command": cmd,
        "description": desc,
        "tags": tags,
        "favorite": fav,
        "createdAt": now,
        "updatedAt": now,
    })
    save_data(data)
    print(f"\n{GREEN}✓ 已保存到 {DATA_FILE}{RESET}\n")


def run_web(port: int, open_browser: bool = True):
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def _send_json(self, status, payload):
            raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _read_json(self):
            length = int(self.headers.get("Content-Length", 0))
            if length <= 0:
                return {}
            return json.loads(self.rfile.read(length).decode("utf-8"))

        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/api/data":
                return self._send_json(200, load_data())
            if parsed.path == "/api/pinyin":
                return self._send_json(200, load_pinyin_map())
            rel = "index.html" if parsed.path == "/" else parsed.path.lstrip("/")
            target = (WEB_DIR / rel).resolve()
            if not str(target).startswith(str(WEB_DIR.resolve())) or not target.is_file():
                self.send_error(404)
                return
            mime, _ = mimetypes.guess_type(str(target))
            raw = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", f"{mime or 'application/octet-stream'}; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_POST(self):
            parsed = urllib.parse.urlparse(self.path)
            body = self._read_json()
            data = load_data()
            if parsed.path == "/api/commands":
                title = str(body.get("title", "")).strip()
                cmd = str(body.get("command", "")).strip()
                if not title or not cmd:
                    return self._send_json(400, {"error": "标题和命令内容不能为空"})
                cat = str(body.get("category", "other")).strip() or "other"
                now = datetime.datetime.now(datetime.timezone.utc).isoformat()
                req_id = body.get("id")
                cid = (
                    str(req_id)
                    if req_id and not any(c["id"] == req_id for c in data["commands"])
                    else f"{slugify(cat)}-{secrets.token_hex(4)}"
                )
                item = {
                    "id": cid,
                    "category": cat,
                    "title": title,
                    "command": cmd,
                    "description": str(body.get("description", "")).strip(),
                    "tags": normalize_tags(body.get("tags", [])),
                    "favorite": bool(body.get("favorite", False)),
                    "createdAt": body.get("createdAt") or now,
                    "updatedAt": now,
                }
                idx = body.get("insertIndex")
                if isinstance(idx, int):
                    idx = max(0, min(idx, len(data["commands"])))
                    data["commands"].insert(idx, item)
                else:
                    data["commands"].insert(0, item)
                save_data(data)
                return self._send_json(201, item)

            if parsed.path == "/api/commands/reorder":
                ordered_ids = body.get("orderedIds")
                if not isinstance(ordered_ids, list) or not ordered_ids:
                    return self._send_json(400, {"error": "缺少排序 ID 列表"})
                id_set = set(ordered_ids)
                by_id = {c["id"]: c for c in data["commands"]}
                subset = [by_id[i] for i in ordered_ids if i in by_id]
                ptr = 0
                new_cmds = []
                for c in data["commands"]:
                    if c["id"] in id_set and ptr < len(subset):
                        new_cmds.append(subset[ptr])
                        ptr += 1
                    else:
                        new_cmds.append(c)
                data["commands"] = new_cmds
                save_data(data)
                return self._send_json(200, {"ok": True})

            if parsed.path == "/api/categories":
                name = str(body.get("name", "")).strip()
                if not name:
                    return self._send_json(400, {"error": "分类名称不能为空"})
                cid = slugify(body.get("id") or name)
                if any(c["id"] == cid for c in data["categories"]):
                    cid = f"{cid}-{secrets.token_hex(2)}"
                cat = {"id": cid, "name": name, "color": str(body.get("color", "#3b82f6")), "icon": "bookmark"}
                data["categories"].append(cat)
                save_data(data)
                return self._send_json(201, cat)

            if parsed.path == "/api/categories/reorder":
                ordered_ids = body.get("orderedIds")
                if not isinstance(ordered_ids, list) or not ordered_ids:
                    return self._send_json(400, {"error": "缺少分类排序 ID 列表"})
                by_id = {c["id"]: c for c in data["categories"]}
                nxt = [by_id[i] for i in ordered_ids if i in by_id]
                seen = {c["id"] for c in nxt}
                for c in data["categories"]:
                    if c["id"] not in seen:
                        nxt.append(c)
                data["categories"] = nxt
                save_data(data)
                return self._send_json(200, {"ok": True, "categories": data["categories"]})

            if parsed.path == "/api/import":
                incoming = body.get("data") or {}
                if not isinstance(incoming.get("commands"), list):
                    return self._send_json(400, {"error": "导入文件格式不正确"})
                if body.get("mode") == "replace":
                    nxt = {
                        "version": 1,
                        "categories": incoming.get("categories") or data["categories"],
                        "commands": incoming["commands"],
                    }
                    save_data(nxt)
                    return self._send_json(200, nxt)
                cat_map = {c["id"]: c for c in data["categories"]}
                for c in incoming.get("categories", []):
                    if c.get("id") and c["id"] not in cat_map:
                        cat_map[c["id"]] = c
                cmd_map = {c["id"]: c for c in data["commands"]}
                for c in incoming["commands"]:
                    if c.get("title") and c.get("command"):
                        cid = c.get("id") or f"imp-{secrets.token_hex(4)}"
                        cmd_map[cid] = {**c, "id": cid, "tags": normalize_tags(c.get("tags", []))}
                merged = {"version": 1, "categories": list(cat_map.values()), "commands": list(cmd_map.values())}
                save_data(merged)
                return self._send_json(200, merged)

            return self._send_json(404, {"error": "Not found"})

        def do_PUT(self):
            parsed = urllib.parse.urlparse(self.path)
            cm = re.match(r"^/api/categories/([^/]+)$", parsed.path)
            if cm:
                cat_id = urllib.parse.unquote(cm.group(1))
                data = load_data()
                body = self._read_json()
                name = str(body.get("name", "")).strip()
                if not name:
                    return self._send_json(400, {"error": "分类名称不能为空"})
                for i, cat in enumerate(data["categories"]):
                    if cat["id"] == cat_id:
                        data["categories"][i] = {**cat, "name": name}
                        save_data(data)
                        return self._send_json(200, data["categories"][i])
                return self._send_json(404, {"error": "未找到对应分类"})

            m = re.match(r"^/api/commands/([^/]+)$", parsed.path)
            if not m:
                return self._send_json(404, {"error": "Not found"})
            cid = urllib.parse.unquote(m.group(1))
            data = load_data()
            for i, item in enumerate(data["commands"]):
                if item["id"] == cid:
                    body = self._read_json()
                    updated = {
                        **item,
                        "category": str(body.get("category", item["category"])).strip() or item["category"],
                        "title": str(body.get("title", item["title"])).strip() or item["title"],
                        "command": str(body.get("command", item["command"])).strip() or item["command"],
                        "description": str(body.get("description", item.get("description", ""))).strip(),
                        "tags": normalize_tags(body["tags"]) if "tags" in body else item.get("tags", []),
                        "favorite": bool(body["favorite"]) if "favorite" in body else item.get("favorite", False),
                        "updatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    }
                    data["commands"][i] = updated
                    save_data(data)
                    return self._send_json(200, updated)
            return self._send_json(404, {"error": "未找到对应命令"})

        def do_DELETE(self):
            parsed = urllib.parse.urlparse(self.path)
            cm = re.match(r"^/api/categories/([^/]+)$", parsed.path)
            if cm:
                cat_id = urllib.parse.unquote(cm.group(1))
                data = load_data()
                if len(data["categories"]) <= 1:
                    return self._send_json(400, {"error": "至少需要保留一个分类"})
                before = len(data["categories"])
                data["categories"] = [c for c in data["categories"] if c["id"] != cat_id]
                if len(data["categories"]) == before:
                    return self._send_json(404, {"error": "未找到对应分类"})
                fallback = next((c["id"] for c in data["categories"] if c["id"] == "other"), data["categories"][0]["id"])
                moved = 0
                for cmd in data["commands"]:
                    if cmd["category"] == cat_id:
                        cmd["category"] = fallback
                        moved += 1
                save_data(data)
                return self._send_json(200, {"ok": True, "fallback": fallback, "moved": moved, "data": data})

            m = re.match(r"^/api/commands/([^/]+)$", parsed.path)
            if not m:
                return self._send_json(404, {"error": "Not found"})
            cid = urllib.parse.unquote(m.group(1))
            data = load_data()
            before = len(data["commands"])
            data["commands"] = [c for c in data["commands"] if c["id"] != cid]
            if len(data["commands"]) == before:
                return self._send_json(404, {"error": "未找到对应命令"})
            save_data(data)
            return self._send_json(200, {"ok": True, "id": cid})

    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    url = f"http://127.0.0.1:{port}"
    print(f"\n  CmdVault 命令速查库 Web 服务已启动 (Python 3)")
    print(f"  访问地址: {url}")
    print(f"  数据文件: {DATA_FILE}")
    print("  按 Ctrl+C 停止服务\n")
    if open_browser and (sys.platform.startswith("win") or sys.platform == "darwin" or os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        try:
            webbrowser.open(url)
        except Exception:
            pass
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止服务。")


def interactive_loop():
    data = load_data()
    cat_hints = " / ".join([*(f":{c['id']}" for c in data.get("categories", [])), ":fav"])
    print(f"\n{BOLD}{CYAN}CmdVault 交互式命令速查 (Python 3){RESET}")
    print(f"{DIM}支持中文、英文或拼音/首字母搜索（如 usb、chaip、hebing、ck、mm）；输入 {cat_hints} 筛选；输入 q 退出{RESET}")
    last = []
    while True:
        try:
            line = input(f"\n{CYAN}mtq>{RESET} ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            break
        if not line or line in ("q", "exit", ":q"):
            break
        rm = re.match(r"^(?:r|!)(\d+)$", line, re.I)
        if rm and last:
            idx = int(rm.group(1)) - 1
            if 0 <= idx < len(last):
                execute_item(last[idx])
                continue
        if line.isdigit() and last:
            idx = int(line) - 1
            if 0 <= idx < len(last):
                cmd = resolve_params(last[idx]["command"])
                ok = copy_clipboard(cmd)
                print(f"{GREEN}✓ 已复制：{RESET}{cmd}" if ok else f"{YELLOW}请手动复制：{RESET}{cmd}")
                continue
        if line == ":fav":
            last = search_commands(data, fav_only=True)
        elif line == ":all":
            last = search_commands(data)
        elif line.startswith(":"):
            parts = line[1:].split()
            last = search_commands(data, query=" ".join(parts[1:]), category=parts[0])
        else:
            last = search_commands(data, query=line)
        print_results(last, data)
        if last:
            print(f"{DIM}提示：输入 r1 直接执行第 1 条，输入 1 复制第 1 条，或继续输入新关键词。{RESET}")


def main():
    args = sys.argv[1:]
    if args and args[0] == "web":
        p = argparse.ArgumentParser()
        p.add_argument("--port", type=int, default=3456)
        p.add_argument("--no-open", action="store_true")
        ns = p.parse_args(args[1:])
        run_web(ns.port, open_browser=not ns.no_open)
        return
    if args and args[0] == "add":
        interactive_add()
        return

    parser = argparse.ArgumentParser(prog="mtq", description="CmdVault 个人常用命令终端速查工具")
    parser.add_argument("-c", "--cat", "--category", dest="category", default="", help="按分类筛选")
    parser.add_argument("-f", "--fav", action="store_true", help="仅查看收藏命令")
    parser.add_argument("-1", "--copy-first", action="store_true", help="直接复制第 1 条匹配结果")
    parser.add_argument("-r", "--run", action="store_true", help="直接执行第 1 条匹配结果")
    parser.add_argument("--no-prompt", action="store_true", help="非交互直接输出")
    parser.add_argument("query", nargs="*", help="搜索关键词")
    ns = parser.parse_args(args)

    if not args and sys.stdin.isatty():
        interactive_loop()
        return

    data = load_data()
    items = search_commands(data, query=" ".join(ns.query), category=ns.category, fav_only=ns.fav)
    if ns.copy_first:
        if not items:
            sys.exit(1)
        cmd = items[0]["command"]
        ok = copy_clipboard(cmd)
        print(f"{GREEN}✓ 已复制：{RESET}{cmd}" if ok else cmd)
        return
    if ns.run:
        if not items:
            sys.exit(1)
        execute_item(items[0])
        return

    print_results(items, data)
    if items and sys.stdin.isatty() and not ns.no_prompt:
        pick = input(f"{CYAN}输入 r序号 直接执行（如 r1），输入序号复制（如 1），回车退出: {RESET}").strip()
        rm = re.match(r"^(?:r|!)(\d+)$", pick, re.I)
        if rm:
            idx = int(rm.group(1)) - 1
            if 0 <= idx < len(items):
                execute_item(items[idx])
        elif pick.isdigit():
            idx = int(pick) - 1
            if 0 <= idx < len(items):
                cmd = resolve_params(items[idx]["command"])
                ok = copy_clipboard(cmd)
                print(f"{GREEN}✓ 已复制：{RESET}{cmd}" if ok else f"{YELLOW}请手动复制：{RESET}{cmd}")


if __name__ == "__main__":
    main()
