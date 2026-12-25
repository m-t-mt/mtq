#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import readline from "node:readline/promises";
import { spawnSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.join(__dirname, "data", "commands.json");
const PINYIN_FILE = path.join(__dirname, "data", "pinyin.json");

let PINYIN_MAP = null;
function loadPinyinMap() {
  if (PINYIN_MAP !== null) return PINYIN_MAP;
  try {
    PINYIN_MAP = fs.existsSync(PINYIN_FILE)
      ? JSON.parse(fs.readFileSync(PINYIN_FILE, "utf-8"))
      : {};
  } catch {
    PINYIN_MAP = {};
  }
  return PINYIN_MAP;
}

const TECH_SPLIT_WORDS = [
  "windows", "ubuntu", "github", "ros2", "wifi", "ssh", "scp", "usb", "git", "com", "dns", "bag", "pid", "ip", "tf",
];

function toPinyinFields(fields, pyMap) {
  const fullParts = [];
  const initParts = [];
  for (const field of fields) {
    let f = "";
    let ini = "";
    for (const ch of String(field || "")) {
      if (pyMap[ch]) {
        f += pyMap[ch];
        ini += pyMap[ch][0];
      } else if (/[a-z0-9]/i.test(ch)) {
        const lo = ch.toLowerCase();
        f += lo;
        ini += lo;
      }
    }
    if (f) fullParts.push(f);
    if (ini) initParts.push(ini);
  }
  return { full: fullParts.join(" "), init: initParts.join(" ") };
}

function matchSingleToken(token, hay, fullPy, initPy) {
  if (hay.includes(token) || fullPy.includes(token)) return true;
  if (/^[a-z0-9]{2,}$/.test(token) && initPy.includes(token)) return true;
  return false;
}

function matchTokenWithPinyin(token, hay, fullPy, initPy) {
  if (matchSingleToken(token, hay, fullPy, initPy)) return true;
  if (/^[a-z0-9]+$/.test(token)) {
    for (const w of TECH_SPLIT_WORDS) {
      if (token.length > w.length) {
        if (token.endsWith(w)) {
          const left = token.slice(0, -w.length);
          if (matchSingleToken(left, hay, fullPy, initPy) && matchSingleToken(w, hay, fullPy, initPy)) {
            return true;
          }
        }
        if (token.startsWith(w)) {
          const right = token.slice(w.length);
          if (matchSingleToken(w, hay, fullPy, initPy) && matchSingleToken(right, hay, fullPy, initPy)) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  yellow: "\x1b[33m",
  green: "\x1b[32m",
  magenta: "\x1b[35m",
  orange: "\x1b[38;5;208m",
  red: "\x1b[31m",
  blue: "\x1b[34m",
  gray: "\x1b[90m",
};

const CAT_COLOR = {
  git: ANSI.orange,
  ubuntu: ANSI.magenta,
  ros2: ANSI.cyan,
  windows: ANSI.blue,
  ssh: ANSI.yellow,
  other: ANSI.green,
};

function loadData() {
  if (!fs.existsSync(DATA_FILE)) {
    throw new Error(`找不到数据文件：${DATA_FILE}`);
  }
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
}

function saveData(data) {
  const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2) + "\n", "utf-8");
  fs.renameSync(tmpFile, DATA_FILE);
}

function copyToClipboard(text) {
  const platform = process.platform;
  if (platform === "win32") {
    // 使用 PowerShell Set-Clipboard 保证中文与特殊字符不乱码
    const res = spawnSync(
      "powershell",
      ["-NoProfile", "-Command", "Set-Clipboard -Value ([Console]::In.ReadToEnd())"],
      { input: text, encoding: "utf-8" }
    );
    if (res.status === 0) return true;
    const fallback = spawnSync("clip", [], { input: text, encoding: "utf-8" });
    return fallback.status === 0;
  }
  if (platform === "darwin") {
    const res = spawnSync("pbcopy", [], { input: text, encoding: "utf-8" });
    return res.status === 0;
  }
  for (const [cmd, args] of [
    ["wl-copy", []],
    ["xclip", ["-selection", "clipboard"]],
    ["xsel", ["--clipboard", "--input"]],
  ]) {
    const res = spawnSync(cmd, args, { input: text, encoding: "utf-8" });
    if (res.status === 0) return true;
  }
  return false;
}

function highlightCommand(cmd) {
  return cmd.replace(/<([^<>]+)>/g, (_, p) => `${ANSI.yellow}<${p}>${ANSI.reset}${ANSI.bold}`);
}

function extractPlaceholders(cmd) {
  return [...new Set([...cmd.matchAll(/<([^<>]+)>/g)].map((m) => m[1]))];
}

function isParentShellEnvCommand(cmd) {
  return /^\s*(source\b|\.\s+|export\b|cd\b)/.test(cmd);
}

async function resolveCommandParams(rl, rawCmd) {
  const placeholders = extractPlaceholders(rawCmd);
  if (placeholders.length === 0) return rawCmd;

  console.log(`\n${ANSI.cyan}检测到可变参数，请依次填写（直接回车保留原占位符）：${ANSI.reset}`);
  const values = {};
  for (const ph of placeholders) {
    const val = (await rl.question(`  ${ANSI.yellow}<${ph}>${ANSI.reset} = `)).trim();
    if (val) values[ph] = val;
  }
  return rawCmd.replace(/<([^<>]+)>/g, (full, key) => values[key] || full);
}

async function executeItem(rl, item) {
  const finalCmd = await resolveCommandParams(rl, item.command);

  if (isParentShellEnvCommand(finalCmd)) {
    const ok = copyToClipboard(finalCmd);
    console.log(
      `\n${ANSI.yellow}提示：${ANSI.reset}source / export / cd 需要作用于当前终端本身，子进程执行无法保留环境。`
    );
    console.log(
      ok
        ? `${ANSI.green}✓ 已自动复制到剪贴板，请直接粘贴运行：${ANSI.reset}${finalCmd}\n`
        : `${ANSI.cyan}请直接复制运行：${ANSI.reset}${finalCmd}\n`
    );
    return;
  }

  // 对高风险命令增加一次确认
  if (/\b(rm\s+-|reset\s+--hard|kill\s+-9|chmod\s+|usermod\s+|delete)\b/i.test(finalCmd)) {
    const confirm = (
      await rl.question(`\n${ANSI.yellow}即将执行：${ANSI.reset}${finalCmd}\n${ANSI.yellow}确认执行？(y/N): ${ANSI.reset}`)
    )
      .trim()
      .toLowerCase();
    if (confirm !== "y" && confirm !== "yes") {
      console.log(`${ANSI.dim}已取消执行。${ANSI.reset}\n`);
      return;
    }
  }

  console.log(`\n${ANSI.green}▶ 执行：${ANSI.reset}${ANSI.bold}${finalCmd}${ANSI.reset}\n`);
  const isPowerShellCmd =
    process.platform === "win32" &&
    /^\s*(Get-|Set-|Add-|Start-|Stop-|Test-|Select-|Where-|Format-|\$env:)/i.test(finalCmd);
  const res = isPowerShellCmd
    ? spawnSync("powershell", ["-NoProfile", "-Command", finalCmd], {
        stdio: "inherit",
        cwd: process.cwd(),
      })
    : spawnSync(finalCmd, {
        shell: true,
        stdio: "inherit",
        cwd: process.cwd(),
      });
  console.log(
    res.status === 0
      ? `\n${ANSI.dim}✓ 执行完成（退出码 0）${ANSI.reset}\n`
      : `\n${ANSI.yellow}⚠ 命令结束（退出码 ${res.status ?? "unknown"}）${ANSI.reset}\n`
  );
}

function searchCommands(data, { query = "", category = "", favOnly = false } = {}) {
  const catMap = new Map((data.categories || []).map((c) => [c.id, c]));
  const tokens = query
    .trim()
    .toLowerCase()
    .replace(/([\u4e00-\u9fa5])([a-z0-9])/g, "$1 $2")
    .replace(/([a-z0-9])([\u4e00-\u9fa5])/g, "$1 $2")
    .split(/\s+/)
    .filter(Boolean);

  const catQuery = category.trim().toLowerCase();

  const pyMap = loadPinyinMap();
  const filtered = (data.commands || []).filter((item) => {
    if (favOnly && !item.favorite) return false;
    if (catQuery) {
      const catName = (catMap.get(item.category)?.name || item.category).toLowerCase();
      if (item.category.toLowerCase() !== catQuery && !catName.includes(catQuery)) {
        return false;
      }
    }
    if (tokens.length > 0) {
      const catName = catMap.get(item.category)?.name || item.category;
      const hay = [
        item.title,
        item.command,
        item.description,
        catName,
        ...(item.tags || []),
      ]
        .join(" ")
        .toLowerCase();
      const corePy = toPinyinFields([item.title, catName, ...(item.tags || [])], pyMap);
      const descPy = toPinyinFields([item.description], pyMap);
      const fullPy = `${corePy.full} ${descPy.full}`;
      const initPy = corePy.init;
      return tokens.every((t) => matchTokenWithPinyin(t, hay, fullPy, initPy));
    }
    return true;
  });

  return tokens.length > 0
    ? filtered.sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)))
    : filtered;
}

function printResults(items, data) {
  const catMap = new Map((data.categories || []).map((c) => [c.id, c]));
  if (items.length === 0) {
    console.log(`\n${ANSI.yellow}未找到匹配的命令。${ANSI.reset} 可用 ${ANSI.cyan}mtq add${ANSI.reset} 添加新命令。\n`);
    return;
  }
  console.log(`\n${ANSI.dim}共匹配 ${items.length} 条命令：${ANSI.reset}\n`);
  items.forEach((item, idx) => {
    const catName = catMap.get(item.category)?.name || item.category;
    const catCol = CAT_COLOR[item.category] || ANSI.cyan;
    const star = item.favorite ? `${ANSI.yellow}★ ${ANSI.reset}` : "";
    console.log(
      `${ANSI.bold}[${idx + 1}]${ANSI.reset} ${star}${catCol}[${catName}]${ANSI.reset} ${ANSI.bold}${item.title}${ANSI.reset}`
    );
    console.log(`    ${ANSI.green}$${ANSI.reset} ${ANSI.bold}${highlightCommand(item.command)}${ANSI.reset}`);
    if (item.description) {
      console.log(`    ${ANSI.gray}${item.description}${ANSI.reset}`);
    }
    if (item.tags && item.tags.length > 0) {
      console.log(`    ${ANSI.dim}${item.tags.map((t) => `#${t}`).join(" ")}${ANSI.reset}`);
    }
    console.log("");
  });
}

function printHelp() {
  let catHint = "git / ubuntu / ros2 / windows / ssh / other";
  try {
    const data = loadData();
    if (Array.isArray(data.categories) && data.categories.length > 0) {
      catHint = data.categories.map((c) => c.id).join(" / ");
    }
  } catch {
    // fallback to default hint
  }
  console.log(`
${ANSI.bold}${ANSI.cyan}CmdVault CLI (mtq)${ANSI.reset} — 个人常用命令终端速查工具（与 Web 端共用 data/commands.json）

${ANSI.bold}用法：${ANSI.reset}
  mtq                         进入交互式速查模式
  mtq <关键词...>             模糊搜索（输入 1 复制 / 输入 r1 或 !1 直接在当前目录执行）
  mtq -c <分类> [关键词]      按分类筛选（${catHint}）
  mtq --fav [关键词]          只看收藏命令
  mtq -1 <关键词>             直接复制第 1 条匹配结果（免交互）
  mtq -r <关键词>             直接执行第 1 条匹配结果（如有 <参数> 会先提示填写）
  mtq add                     交互式新增一条命令到本地 JSON
  mtq web [--port 3456]       启动本地 Web 管理界面
  mtq -h | --help             显示帮助
`);
}

async function interactiveAdd() {
  const data = loadData();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const cats = (data.categories || []).map((c) => `${c.id}(${c.name})`).join(" / ");
    console.log(`\n${ANSI.bold}${ANSI.cyan}新增常用命令${ANSI.reset}（直接回车取消）\n`);
    const categoryInput = (await rl.question(`分类 [${cats}] (默认 other): `)).trim() || "other";
    const title = (await rl.question("命令用途（标题）: ")).trim();
    if (!title) {
      console.log("已取消。");
      return;
    }
    const command = (await rl.question("具体命令（可用 <参数> 标记占位符）: ")).trim();
    if (!command) {
      console.log("已取消。");
      return;
    }
    const description = (await rl.question("说明/注意事项（可选）: ")).trim();
    const tagsRaw = (await rl.question("标签（空格或逗号分隔，可选）: ")).trim();
    const favRaw = (await rl.question("加入收藏置顶？(y/N): ")).trim().toLowerCase();

    const tags = [
      ...new Set(
        tagsRaw
          .split(/[,，\s]+/)
          .map((t) => t.replace(/^#/, "").trim())
          .filter(Boolean)
      ),
    ];
    const now = new Date().toISOString();
    const item = {
      id: `${categoryInput}-${crypto.randomBytes(4).toString("hex")}`,
      category: categoryInput,
      title,
      command,
      description,
      tags,
      favorite: favRaw === "y" || favRaw === "yes",
      createdAt: now,
      updatedAt: now,
    };
    data.commands.unshift(item);
    saveData(data);
    console.log(`\n${ANSI.green}✓ 已保存到 ${DATA_FILE}${ANSI.reset}\n`);
  } finally {
    rl.close();
  }
}

async function interactiveSearchLoop() {
  const data = loadData();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const catHints = [...(data.categories || []).map((c) => `:${c.id}`), ":fav"].join(" / ");
  console.log(`\n${ANSI.bold}${ANSI.cyan}CmdVault 交互式命令速查${ANSI.reset}`);
  console.log(`${ANSI.dim}支持中文、英文或拼音/首字母搜索（如 usb、chaip、hebing、ck、mm）；输入 ${catHints} 筛选；输入 q 退出${ANSI.reset}`);
  let lastItems = [];

  try {
    while (true) {
      const line = (await rl.question(`\n${ANSI.cyan}mtq>${ANSI.reset} `)).trim();
      if (!line || line === "q" || line === "exit" || line === ":q") break;

      const runMatch = line.match(/^(?:r|!)(\d+)$/i);
      if (runMatch && lastItems.length > 0) {
        const idx = Number(runMatch[1]) - 1;
        if (idx >= 0 && idx < lastItems.length) {
          await executeItem(rl, lastItems[idx]);
          continue;
        }
      }

      if (/^\d+$/.test(line) && lastItems.length > 0) {
        const idx = Number(line) - 1;
        if (idx >= 0 && idx < lastItems.length) {
          const cmd = await resolveCommandParams(rl, lastItems[idx].command);
          const ok = copyToClipboard(cmd);
          console.log(
            ok
              ? `${ANSI.green}✓ 已复制到剪贴板：${ANSI.reset}${cmd}\n${ANSI.dim}（直接回车退出后即可在当前终端粘贴使用）${ANSI.reset}`
              : `${ANSI.yellow}未能调用系统剪贴板，请手动复制：${ANSI.reset}${cmd}`
          );
          continue;
        }
      }

      let opts = { query: line };
      if (line === ":fav") opts = { favOnly: true };
      else if (line === ":all") opts = {};
      else if (line.startsWith(":")) {
        const parts = line.slice(1).split(/\s+/);
        opts = { category: parts[0], query: parts.slice(1).join(" ") };
      }

      lastItems = searchCommands(data, opts);
      printResults(lastItems, data);
      if (lastItems.length > 0) {
        console.log(`${ANSI.dim}提示：输入 r1 直接执行第 1 条，输入 1 复制第 1 条，或继续输入新关键词。${ANSI.reset}`);
      }
    }
  } finally {
    rl.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help")) {
    printHelp();
    return;
  }

  if (args[0] === "web") {
    const serverPath = path.join(__dirname, "server.mjs");
    const child = spawn(process.execPath, [serverPath, ...args.slice(1)], { stdio: "inherit" });
    child.on("exit", (code) => process.exit(code ?? 0));
    return;
  }

  if (args[0] === "add") {
    await interactiveAdd();
    return;
  }

  if (args.length === 0) {
    if (process.stdin.isTTY) {
      await interactiveSearchLoop();
    } else {
      const data = loadData();
      printResults(searchCommands(data), data);
    }
    return;
  }

  let category = "";
  let favOnly = false;
  let copyFirst = false;
  let runFirst = false;
  let noPrompt = false;
  const queryParts = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-c" || a === "--cat" || a === "--category") {
      category = args[++i] || "";
    } else if (a === "--fav" || a === "-f") {
      favOnly = true;
    } else if (a === "-1" || a === "--copy-first") {
      copyFirst = true;
    } else if (a === "-r" || a === "--run") {
      runFirst = true;
    } else if (a === "--no-prompt") {
      noPrompt = true;
    } else {
      queryParts.push(a);
    }
  }

  const data = loadData();
  const items = searchCommands(data, {
    query: queryParts.join(" "),
    category,
    favOnly,
  });

  if (copyFirst) {
    if (items.length === 0) {
      console.error("未找到匹配的命令。");
      process.exit(1);
    }
    const cmd = items[0].command;
    const ok = copyToClipboard(cmd);
    console.log(ok ? `${ANSI.green}✓ 已复制：${ANSI.reset}${cmd}` : cmd);
    return;
  }

  if (runFirst) {
    if (items.length === 0) {
      console.error("未找到匹配的命令。");
      process.exit(1);
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      await executeItem(rl, items[0]);
    } finally {
      rl.close();
    }
    return;
  }

  printResults(items, data);

  if (items.length > 0 && process.stdin.isTTY && !noPrompt) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const pick = (
        await rl.question(`${ANSI.cyan}输入 r序号 直接执行（如 r1），输入序号复制（如 1），回车退出: ${ANSI.reset}`)
      ).trim();
      const runMatch = pick.match(/^(?:r|!)(\d+)$/i);
      if (runMatch) {
        const idx = Number(runMatch[1]) - 1;
        if (idx >= 0 && idx < items.length) {
          await executeItem(rl, items[idx]);
        }
      } else if (/^\d+$/.test(pick)) {
        const idx = Number(pick) - 1;
        if (idx >= 0 && idx < items.length) {
          const cmd = await resolveCommandParams(rl, items[idx].command);
          const ok = copyToClipboard(cmd);
          console.log(
            ok
              ? `${ANSI.green}✓ 已复制到剪贴板：${ANSI.reset}${cmd}`
              : `${ANSI.yellow}未能访问系统剪贴板，请手动复制：${ANSI.reset}${cmd}`
          );
        }
      }
    } finally {
      rl.close();
    }
  }
}

main().catch((err) => {
  console.error(`${ANSI.red}错误：${err.message}${ANSI.reset}`);
  process.exit(1);
});
