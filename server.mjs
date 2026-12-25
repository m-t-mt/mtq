import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_FILE = path.join(__dirname, "data", "commands.json");
const PINYIN_FILE = path.join(__dirname, "data", "pinyin.json");
const WEB_DIR = path.join(__dirname, "web");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function ensureDataFile() {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const initial = {
      version: 1,
      categories: [
        { id: "git", name: "Git", color: "#f97316", icon: "git" },
        { id: "ubuntu", name: "Ubuntu", color: "#a855f7", icon: "terminal" },
        { id: "ros2", name: "ROS 2", color: "#06b6d4", icon: "cpu" },
        { id: "other", name: "其他", color: "#10b981", icon: "bookmark" },
      ],
      commands: [],
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2), "utf-8");
  }
}

function readData() {
  ensureDataFile();
  const raw = fs.readFileSync(DATA_FILE, "utf-8");
  return JSON.parse(raw);
}

function writeData(data) {
  ensureDataFile();
  const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2) + "\n", "utf-8");
  fs.renameSync(tmpFile, DATA_FILE);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error("Payload too large"));
      }
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function slugify(str) {
  const cleaned = String(str || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || `item-${crypto.randomBytes(3).toString("hex")}`;
}

function normalizeTags(tags) {
  if (Array.isArray(tags)) {
    return [...new Set(tags.map((t) => String(t).trim()).filter(Boolean))];
  }
  if (typeof tags === "string") {
    return [
      ...new Set(
        tags
          .split(/[,，\s]+/)
          .map((t) => t.replace(/^#/, "").trim())
          .filter(Boolean)
      ),
    ];
  }
  return [];
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;

  if (req.method === "GET" && pathname === "/api/data") {
    return sendJson(res, 200, readData());
  }

  if (req.method === "GET" && pathname === "/api/pinyin") {
    try {
      const raw = fs.existsSync(PINYIN_FILE) ? fs.readFileSync(PINYIN_FILE, "utf-8") : "{}";
      return sendJson(res, 200, JSON.parse(raw));
    } catch {
      return sendJson(res, 200, {});
    }
  }

  if (req.method === "POST" && pathname === "/api/commands") {
    const body = await readBody(req);
    const title = String(body.title || "").trim();
    const command = String(body.command || "").trim();
    if (!title || !command) {
      return sendJson(res, 400, { error: "标题和命令内容不能为空" });
    }
    const data = readData();
    const now = new Date().toISOString();
    const category = String(body.category || "other").trim() || "other";
    const id =
      body.id && !data.commands.some((c) => c.id === body.id)
        ? String(body.id)
        : `${slugify(category)}-${crypto.randomBytes(4).toString("hex")}`;
    const item = {
      id,
      category,
      title,
      command,
      description: String(body.description || "").trim(),
      tags: normalizeTags(body.tags),
      favorite: Boolean(body.favorite),
      createdAt: body.createdAt || now,
      updatedAt: now,
    };
    const insertIndex = Number.isInteger(body.insertIndex)
      ? Math.max(0, Math.min(body.insertIndex, data.commands.length))
      : 0;
    data.commands.splice(insertIndex, 0, item);
    writeData(data);
    return sendJson(res, 201, item);
  }

  if (req.method === "POST" && pathname === "/api/commands/reorder") {
    const body = await readBody(req);
    const orderedIds = Array.isArray(body.orderedIds) ? body.orderedIds : null;
    if (!orderedIds || orderedIds.length === 0) {
      return sendJson(res, 400, { error: "缺少排序 ID 列表" });
    }
    const data = readData();
    const idSet = new Set(orderedIds);
    const byId = new Map(data.commands.map((c) => [c.id, c]));
    const reorderedSubset = orderedIds.map((id) => byId.get(id)).filter(Boolean);
    let ptr = 0;
    data.commands = data.commands.map((c) => (idSet.has(c.id) && ptr < reorderedSubset.length ? reorderedSubset[ptr++] : c));
    writeData(data);
    return sendJson(res, 200, { ok: true });
  }

  const cmdMatch = pathname.match(/^\/api\/commands\/([^/]+)$/);
  if (cmdMatch) {
    const id = decodeURIComponent(cmdMatch[1]);
    const data = readData();
    const idx = data.commands.findIndex((c) => c.id === id);
    if (idx === -1) {
      return sendJson(res, 404, { error: "未找到对应命令" });
    }

    if (req.method === "PUT") {
      const body = await readBody(req);
      const existing = data.commands[idx];
      const updated = {
        ...existing,
        category:
          body.category !== undefined
            ? String(body.category).trim() || existing.category
            : existing.category,
        title:
          body.title !== undefined
            ? String(body.title).trim() || existing.title
            : existing.title,
        command:
          body.command !== undefined
            ? String(body.command).trim() || existing.command
            : existing.command,
        description:
          body.description !== undefined
            ? String(body.description).trim()
            : existing.description,
        tags:
          body.tags !== undefined ? normalizeTags(body.tags) : existing.tags,
        favorite:
          body.favorite !== undefined
            ? Boolean(body.favorite)
            : existing.favorite,
        updatedAt: new Date().toISOString(),
      };
      data.commands[idx] = updated;
      writeData(data);
      return sendJson(res, 200, updated);
    }

    if (req.method === "DELETE") {
      data.commands.splice(idx, 1);
      writeData(data);
      return sendJson(res, 200, { ok: true, id });
    }
  }

  if (req.method === "POST" && pathname === "/api/categories") {
    const body = await readBody(req);
    const name = String(body.name || "").trim();
    if (!name) {
      return sendJson(res, 400, { error: "分类名称不能为空" });
    }
    const data = readData();
    let id = slugify(body.id || name);
    if (data.categories.some((c) => c.id === id)) {
      id = `${id}-${crypto.randomBytes(2).toString("hex")}`;
    }
    const category = {
      id,
      name,
      color: String(body.color || "#3b82f6").trim(),
      icon: "bookmark",
    };
    data.categories.push(category);
    writeData(data);
    return sendJson(res, 201, category);
  }

  if (req.method === "POST" && pathname === "/api/categories/reorder") {
    const body = await readBody(req);
    const orderedIds = Array.isArray(body.orderedIds) ? body.orderedIds : null;
    if (!orderedIds || orderedIds.length === 0) {
      return sendJson(res, 400, { error: "缺少分类排序 ID 列表" });
    }
    const data = readData();
    const byId = new Map(data.categories.map((c) => [c.id, c]));
    const next = orderedIds.map((id) => byId.get(id)).filter(Boolean);
    const seen = new Set(next.map((c) => c.id));
    for (const c of data.categories) {
      if (!seen.has(c.id)) next.push(c);
    }
    data.categories = next;
    writeData(data);
    return sendJson(res, 200, { ok: true, categories: data.categories });
  }

  const catMatch = pathname.match(/^\/api\/categories\/([^/]+)$/);
  if (catMatch) {
    const id = decodeURIComponent(catMatch[1]);
    const data = readData();
    const idx = data.categories.findIndex((c) => c.id === id);
    if (idx === -1) {
      return sendJson(res, 404, { error: "未找到对应分类" });
    }

    if (req.method === "PUT") {
      const body = await readBody(req);
      const name = String(body.name || "").trim();
      if (!name) {
        return sendJson(res, 400, { error: "分类名称不能为空" });
      }
      data.categories[idx] = { ...data.categories[idx], name };
      writeData(data);
      return sendJson(res, 200, data.categories[idx]);
    }

    if (req.method === "DELETE") {
      if (data.categories.length <= 1) {
        return sendJson(res, 400, { error: "至少需要保留一个分类" });
      }
      data.categories.splice(idx, 1);
      const fallback =
        data.categories.find((c) => c.id === "other")?.id || data.categories[0].id;
      let moved = 0;
      for (const cmd of data.commands) {
        if (cmd.category === id) {
          cmd.category = fallback;
          moved++;
        }
      }
      writeData(data);
      return sendJson(res, 200, { ok: true, fallback, moved, data });
    }
  }

  if (req.method === "POST" && pathname === "/api/import") {
    const body = await readBody(req);
    const incoming = body.data;
    const mode = body.mode === "replace" ? "replace" : "merge";
    if (!incoming || !Array.isArray(incoming.commands)) {
      return sendJson(res, 400, { error: "导入文件格式不正确（缺少 commands 数组）" });
    }
    const current = readData();
    if (mode === "replace") {
      const next = {
        version: 1,
        categories:
          Array.isArray(incoming.categories) && incoming.categories.length > 0
            ? incoming.categories
            : current.categories,
        commands: incoming.commands,
      };
      writeData(next);
      return sendJson(res, 200, next);
    }

    const catMap = new Map(current.categories.map((c) => [c.id, c]));
    if (Array.isArray(incoming.categories)) {
      for (const c of incoming.categories) {
        if (c && c.id && !catMap.has(c.id)) {
          catMap.set(c.id, c);
        }
      }
    }
    const cmdMap = new Map(current.commands.map((c) => [c.id, c]));
    for (const c of incoming.commands) {
      if (c && c.title && c.command) {
        const id = c.id || `imp-${crypto.randomBytes(4).toString("hex")}`;
        cmdMap.set(id, { ...c, id, tags: normalizeTags(c.tags) });
      }
    }
    const merged = {
      version: 1,
      categories: [...catMap.values()],
      commands: [...cmdMap.values()],
    };
    writeData(merged);
    return sendJson(res, 200, merged);
  }

  return sendJson(res, 404, { error: "API route not found" });
}

function serveStatic(res, urlPath) {
  const safePath = urlPath === "/" ? "/index.html" : urlPath;
  const fullPath = path.resolve(WEB_DIR, "." + safePath);
  if (!fullPath.startsWith(WEB_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404);
    return res.end("Not Found");
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": "no-cache",
  });
  fs.createReadStream(fullPath).pipe(res);
}

function parsePort() {
  const idx = process.argv.indexOf("--port");
  if (idx !== -1 && process.argv[idx + 1]) {
    const p = Number(process.argv[idx + 1]);
    if (Number.isInteger(p) && p > 0 && p < 65536) return p;
  }
  return Number(process.env.PORT) || 3456;
}

const PORT = parsePort();
const HOST = "127.0.0.1";

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${HOST}:${PORT}`);
    if (urlObj.pathname.startsWith("/api/")) {
      await handleApi(req, res, urlObj);
    } else {
      serveStatic(res, urlObj.pathname);
    }
  } catch (err) {
    sendJson(res, 500, { error: err.message || "Internal Server Error" });
  }
});

function openBrowser(url) {
  try {
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
  } catch {
    // 无法自动拉起浏览器时静默忽略，用户可手动点击终端输出的地址
  }
}

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}`;
  console.log(`\n  CmdVault 命令速查库 Web 服务已启动`);
  console.log(`  访问地址: ${url}`);
  console.log(`  数据文件: ${DATA_FILE}`);
  console.log(`  按 Ctrl+C 停止服务\n`);
  if (!process.argv.includes("--no-open")) {
    openBrowser(url);
  }
});
