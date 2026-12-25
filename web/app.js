const state = {
  categories: [],
  commands: [],
  pinyinMap: {},
  activeFilter: "", // 默认选中第一个分类，绝不把不同分支混在一起
  query: "",
  openParamIds: new Set(),
  paramValues: {},
  dragSrcId: null,
  dragCatId: null,
};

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

const els = {
  categoryList: document.getElementById("category-list"),
  countFavorites: document.getElementById("count-favorites"),
  viewTitle: document.getElementById("view-title"),
  statusText: document.getElementById("status-text"),
  commandContainer: document.getElementById("command-container"),
  emptyState: document.getElementById("empty-state"),
  searchInput: document.getElementById("search-input"),
  btnClearSearch: document.getElementById("btn-clear-search"),
  cmdModal: document.getElementById("cmd-modal"),
  cmdForm: document.getElementById("cmd-form"),
  modalTitle: document.getElementById("modal-title"),
  fieldId: document.getElementById("field-id"),
  fieldCategory: document.getElementById("field-category"),
  fieldTitle: document.getElementById("field-title"),
  fieldCommand: document.getElementById("field-command"),
  fieldDescription: document.getElementById("field-description"),
  fieldTags: document.getElementById("field-tags"),
  fieldFavorite: document.getElementById("field-favorite"),
  catModal: document.getElementById("cat-modal"),
  catForm: document.getElementById("cat-form"),
  catModalTitle: document.getElementById("cat-modal-title"),
  catId: document.getElementById("cat-id"),
  catName: document.getElementById("cat-name"),
  btnSaveCat: document.getElementById("btn-save-cat"),
  importInput: document.getElementById("import-file-input"),
  btnTheme: document.getElementById("btn-theme"),
  toast: document.getElementById("toast"),
  toastMsg: document.getElementById("toast-msg"),
  toastAction: document.getElementById("toast-action"),
};

let toastTimer = null;
let toastActionHandler = null;

function hideToast() {
  els.toast.classList.add("hidden");
  els.toastAction.classList.add("hidden");
  toastActionHandler = null;
  clearTimeout(toastTimer);
}

function showToast(msg, { isError = false, actionText = "", onAction = null, duration = 2200 } = {}) {
  els.toastMsg.textContent = msg;
  els.toast.classList.toggle("error", isError);
  if (actionText && onAction) {
    els.toastAction.textContent = actionText;
    els.toastAction.classList.remove("hidden");
    toastActionHandler = onAction;
  } else {
    els.toastAction.classList.add("hidden");
    toastActionHandler = null;
  }
  els.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, duration);
}

els.toastAction.addEventListener("click", async () => {
  const fn = toastActionHandler;
  hideToast();
  if (fn) await fn();
});

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

async function loadData() {
  try {
    const [data, pyMap] = await Promise.all([
      api("/api/data"),
      api("/api/pinyin").catch(() => ({})),
    ]);
    state.categories = data.categories || [];
    state.commands = data.commands || [];
    state.pinyinMap = pyMap || {};

    const saved = localStorage.getItem("cmdvault-active-cat");
    const validIds = new Set([...state.categories.map((c) => c.id), "favorites"]);
    state.activeFilter =
      saved && validIds.has(saved)
        ? saved
        : state.categories[0]?.id || "favorites";

    renderAll();
  } catch (err) {
    showToast(`加载失败: ${err.message}`, { isError: true });
  }
}

function getCategoryMap() {
  return new Map(state.categories.map((c) => [c.id, c]));
}

function extractPlaceholders(cmd) {
  return [...new Set([...cmd.matchAll(/<([^<>]+)>/g)].map((m) => m[1]))];
}

function buildFinalCommand(item) {
  const vals = state.paramValues[item.id] || {};
  return item.command.replace(/<([^<>]+)>/g, (full, key) => {
    const v = vals[key];
    return v && v.trim() ? v.trim() : full;
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function tokenizeQuery(q) {
  return String(q || "")
    .trim()
    .toLowerCase()
    .replace(/([\u4e00-\u9fa5])([a-z0-9])/g, "$1 $2")
    .replace(/([a-z0-9])([\u4e00-\u9fa5])/g, "$1 $2")
    .split(/\s+/)
    .filter(Boolean);
}

function highlightText(rawText, tokens) {
  const safe = escapeHtml(rawText);
  if (!tokens || tokens.length === 0) return safe;
  const pattern = [...new Set(tokens)]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex)
    .join("|");
  if (!pattern) return safe;
  return safe.replace(new RegExp(`(${pattern})`, "gi"), '<mark class="hl">$1</mark>');
}

function renderCommandHtml(item, tokens = []) {
  const vals = state.paramValues[item.id] || {};
  // 分段处理 <占位符> 与普通命令片段，避免高亮正则破坏标签
  const parts = item.command.split(/(<[^<>]+>)/g);
  return parts
    .map((part) => {
      const m = part.match(/^<([^<>]+)>$/);
      if (m) {
        const key = m[1];
        const filled = vals[key] && vals[key].trim();
        const label = filled ? escapeHtml(filled) : highlightText(part, tokens);
        return `<span class="ph-token">${label}</span>`;
      }
      return highlightText(part, tokens);
    })
    .join("");
}

function renderSidebar() {
  const counts = {};
  let favCount = 0;
  for (const c of state.commands) {
    counts[c.category] = (counts[c.category] || 0) + 1;
    if (c.favorite) favCount++;
  }

  els.countFavorites.textContent = favCount;
  const searching = state.query.trim().length > 0;
  const canDeleteCat = state.categories.length > 1;

  els.categoryList.innerHTML = state.categories
    .map((cat) => {
      const active = !searching && state.activeFilter === cat.id ? "active" : "";
      const allowDel = canDeleteCat && cat.id !== "other";
      return `
        <div class="nav-row" data-cat-row="${escapeHtml(cat.id)}">
          <div class="nav-item ${active}" role="button" tabindex="0" data-filter="${escapeHtml(cat.id)}">
            <span>${escapeHtml(cat.name)}</span>
            <span class="nav-right">
              <span class="nav-count nav-count-hide">${counts[cat.id] || 0}</span>
              <span class="nav-cat-ops">
                <span class="nav-cat-btn cat-drag-handle" data-cat-drag="${escapeHtml(cat.id)}" title="按住上下拖动排序">⋮⋮</span>
                <span class="nav-cat-btn" data-cat-action="rename" data-cat-id="${escapeHtml(cat.id)}" title="重命名分类">✎</span>
                ${
                  allowDel
                    ? `<span class="nav-cat-btn" data-cat-action="delete" data-cat-id="${escapeHtml(cat.id)}" title="删除分类">✕</span>`
                    : ""
                }
              </span>
            </span>
          </div>
        </div>
      `;
    })
    .join("");

  const favBtn = document.querySelector('.sidebar .nav-item[data-filter="favorites"]');
  if (favBtn) {
    favBtn.classList.toggle("active", !searching && state.activeFilter === "favorites");
  }
}

function renderCard(item, { draggable = false, tokens = [] } = {}) {
  const placeholders = extractPlaceholders(item.command);
  const isParamOpen = state.openParamIds.has(item.id);
  const vals = state.paramValues[item.id] || {};

  const paramHtml =
    placeholders.length > 0 && isParamOpen
      ? `
        <div class="param-panel">
          ${placeholders
            .map(
              (ph) => `
            <input
              type="text"
              class="param-input"
              data-param-cmd="${escapeHtml(item.id)}"
              data-param-key="${escapeHtml(ph)}"
              placeholder="填入 ${escapeHtml(ph)}（回车直接复制）"
              value="${escapeHtml(vals[ph] || "")}"
            />`
            )
            .join("")}
          <button class="param-reset" data-action="reset-params" data-id="${escapeHtml(item.id)}">重置</button>
        </div>
      `
      : "";

  return `
    <article
      class="cmd-card ${isParamOpen ? "param-open" : ""}"
      data-id="${escapeHtml(item.id)}"
      data-sortable="${draggable ? "1" : "0"}"
    >
      <div class="cmd-top">
        <code class="cmd-code" id="code-${escapeHtml(item.id)}" data-action="copy" data-id="${escapeHtml(item.id)}" title="点击复制">${renderCommandHtml(item, tokens)}</code>
        <button class="copy-btn" data-action="copy" data-id="${escapeHtml(item.id)}">复制</button>
      </div>

      ${paramHtml}

      <div class="cmd-body">
        <div class="cmd-title-row">
          <h3 class="cmd-title">${highlightText(item.title, tokens)}</h3>
          <div class="card-ops">
            ${
              draggable
                ? `<span class="op-btn drag-handle" data-card-drag="${escapeHtml(item.id)}" title="按住拖动排序">⋮⋮</span>`
                : ""
            }
            ${
              placeholders.length > 0
                ? `<button class="op-btn" data-action="toggle-params" data-id="${escapeHtml(item.id)}">填参</button>`
                : ""
            }
            <button class="op-btn ${item.favorite ? "fav-on" : ""}" data-action="fav" data-id="${escapeHtml(item.id)}" title="${item.favorite ? "取消收藏" : "收藏"}">
              ${item.favorite ? "★" : "☆"}
            </button>
            <button class="op-btn" data-action="edit" data-id="${escapeHtml(item.id)}">编辑</button>
            <button class="op-btn danger" data-action="delete" data-id="${escapeHtml(item.id)}">删除</button>
          </div>
        </div>
        ${item.description ? `<p class="cmd-desc">${highlightText(item.description, tokens)}</p>` : ""}
      </div>
    </article>
  `;
}

function renderGroupedSections(items, catMap, tokens) {
  const grouped = new Map();
  for (const cat of state.categories) grouped.set(cat.id, []);
  for (const item of items) {
    if (!grouped.has(item.category)) grouped.set(item.category, []);
    grouped.get(item.category).push(item);
  }

  const parts = [];
  for (const [catId, list] of grouped.entries()) {
    if (list.length === 0) continue;
    const catName = catMap.get(catId)?.name || catId;
    parts.push(`
      <section>
        <h2 class="section-heading">${escapeHtml(catName)} · ${list.length} 条</h2>
        <div class="command-grid">${list.map((it) => renderCard(it, { draggable: false, tokens })).join("")}</div>
      </section>
    `);
  }
  return parts.join("");
}

function renderCommands() {
  const catMap = getCategoryMap();
  const tokens = tokenizeQuery(state.query);
  const searching = tokens.length > 0;

  let list;
  if (searching) {
    list = state.commands.filter((item) => {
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
      const corePy = toPinyinFields([item.title, catName, ...(item.tags || [])], state.pinyinMap);
      const descPy = toPinyinFields([item.description], state.pinyinMap);
      const fullPy = `${corePy.full} ${descPy.full}`;
      const initPy = corePy.init;
      return tokens.every((t) => matchTokenWithPinyin(t, hay, fullPy, initPy));
    });
    els.viewTitle.textContent = `搜索「${state.query.trim()}」`;
    els.statusText.textContent = `跨分类匹配 ${list.length} 条`;
  } else if (state.activeFilter === "favorites") {
    list = state.commands.filter((item) => item.favorite);
    els.viewTitle.textContent = "常用收藏";
    els.statusText.textContent = `共 ${list.length} 条`;
  } else {
    // 单分类保持用户自定义的准确顺序（按住 ⋮⋮ 手柄可拖拽排序）
    list = state.commands.filter((item) => item.category === state.activeFilter);
    els.viewTitle.textContent = catMap.get(state.activeFilter)?.name || state.activeFilter;
    els.statusText.textContent = `共 ${list.length} 条`;
  }

  if (list.length === 0) {
    els.commandContainer.innerHTML = "";
    els.emptyState.classList.remove("hidden");
    return;
  }

  els.emptyState.classList.add("hidden");

  if (searching || state.activeFilter === "favorites") {
    els.commandContainer.innerHTML = renderGroupedSections(list, catMap, tokens);
  } else {
    els.commandContainer.innerHTML = `<div class="command-grid">${list
      .map((it) => renderCard(it, { draggable: true, tokens: [] }))
      .join("")}</div>`;
  }
}

function renderAll() {
  renderSidebar();
  renderCommands();
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
}

async function copyCommandItem(item, cardEl) {
  const finalCmd = buildFinalCommand(item);
  try {
    await copyText(finalCmd);
    const btn = cardEl?.querySelector(".copy-btn");
    if (btn) {
      btn.textContent = "已复制";
      btn.classList.add("copied");
      setTimeout(() => {
        btn.textContent = "复制";
        btn.classList.remove("copied");
      }, 1200);
    }
    showToast(`已复制：${finalCmd}`);
  } catch {
    showToast("复制失败，请手动复制", { isError: true });
  }
}

function openCommandModal(item = null) {
  els.fieldCategory.innerHTML = state.categories
    .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`)
    .join("");

  if (item) {
    els.modalTitle.textContent = "编辑命令";
    els.fieldId.value = item.id;
    els.fieldCategory.value = item.category;
    els.fieldTitle.value = item.title;
    els.fieldCommand.value = item.command;
    els.fieldDescription.value = item.description || "";
    els.fieldTags.value = (item.tags || []).join(", ");
    els.fieldFavorite.checked = Boolean(item.favorite);
  } else {
    els.modalTitle.textContent = "新增命令";
    els.fieldId.value = "";
    const defaultCat =
      state.activeFilter !== "favorites"
        ? state.activeFilter
        : state.categories[0]?.id || "other";
    els.fieldCategory.value = defaultCat;
    els.fieldTitle.value = "";
    els.fieldCommand.value = "";
    els.fieldDescription.value = "";
    els.fieldTags.value = "";
    els.fieldFavorite.checked = state.activeFilter === "favorites";
  }

  els.cmdModal.classList.remove("hidden");
  els.fieldCommand.focus();
}

function closeCommandModal() {
  els.cmdModal.classList.add("hidden");
}

function openCategoryModal(cat = null) {
  if (cat) {
    els.catModalTitle.textContent = "重命名分类";
    els.catId.value = cat.id;
    els.catName.value = cat.name;
    els.btnSaveCat.textContent = "保存";
  } else {
    els.catModalTitle.textContent = "新增分类";
    els.catId.value = "";
    els.catName.value = "";
    els.btnSaveCat.textContent = "创建";
  }
  els.catModal.classList.remove("hidden");
  els.catName.focus();
  els.catName.select();
}

function closeCategoryModal() {
  els.catModal.classList.add("hidden");
}

// 左侧目录点击（切换 / 重命名 / 删除分类）
document.querySelector(".sidebar").addEventListener("click", async (e) => {
  if (e.target.closest("[data-cat-drag]")) {
    e.stopPropagation();
    return;
  }
  const catOp = e.target.closest("[data-cat-action]");
  if (catOp) {
    e.stopPropagation();
    const action = catOp.dataset.catAction;
    const catId = catOp.dataset.catId;
    const cat = state.categories.find((c) => c.id === catId);
    if (!cat) return;

    if (action === "rename") {
      openCategoryModal(cat);
      return;
    }

    if (action === "delete") {
      const count = state.commands.filter((c) => c.category === catId).length;
      const tip =
        count > 0
          ? `确定删除分类「${cat.name}」吗？其中的 ${count} 条命令会自动移到「其他」。`
          : `确定删除空分类「${cat.name}」吗？`;
      if (!confirm(tip)) return;
      try {
        const res = await api(`/api/categories/${encodeURIComponent(catId)}`, {
          method: "DELETE",
        });
        state.categories = res.data.categories;
        state.commands = res.data.commands;
        if (state.activeFilter === catId) {
          state.activeFilter = res.fallback || state.categories[0]?.id || "favorites";
          localStorage.setItem("cmdvault-active-cat", state.activeFilter);
        }
        renderAll();
        showToast(
          res.moved > 0
            ? `已删除「${cat.name}」，${res.moved} 条命令已移入其他分类`
            : `已删除分类「${cat.name}」`
        );
      } catch (err) {
        showToast(err.message, { isError: true });
      }
      return;
    }
  }

  const btn = e.target.closest(".nav-item[data-filter]");
  if (!btn) return;
  state.activeFilter = btn.dataset.filter;
  localStorage.setItem("cmdvault-active-cat", state.activeFilter);
  state.query = "";
  els.searchInput.value = "";
  els.btnClearSearch.classList.add("hidden");
  renderAll();
  window.scrollTo({ top: 0, behavior: "instant" });
});

// 搜索
els.searchInput.addEventListener("input", () => {
  state.query = els.searchInput.value;
  els.btnClearSearch.classList.toggle("hidden", !state.query);
  renderAll();
});

els.searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.query) {
    e.stopPropagation();
    state.query = "";
    els.searchInput.value = "";
    els.btnClearSearch.classList.add("hidden");
    renderAll();
  }
});

els.btnClearSearch.addEventListener("click", () => {
  state.query = "";
  els.searchInput.value = "";
  els.btnClearSearch.classList.add("hidden");
  renderAll();
  els.searchInput.focus();
});

// 卡片点击交互
els.commandContainer.addEventListener("click", async (e) => {
  const actionEl = e.target.closest("[data-action]");
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  const id = actionEl.dataset.id;
  const item = state.commands.find((c) => c.id === id);
  if (!item) return;

  if (action === "copy") {
    await copyCommandItem(item, actionEl.closest(".cmd-card"));
  } else if (action === "toggle-params") {
    if (state.openParamIds.has(id)) state.openParamIds.delete(id);
    else state.openParamIds.add(id);
    renderCommands();
    const firstInput = document.querySelector(`.param-input[data-param-cmd="${CSS.escape(id)}"]`);
    if (firstInput) firstInput.focus();
  } else if (action === "reset-params") {
    delete state.paramValues[id];
    renderCommands();
  } else if (action === "fav") {
    try {
      const updated = await api(`/api/commands/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify({ favorite: !item.favorite }),
      });
      const idx = state.commands.findIndex((c) => c.id === id);
      if (idx !== -1) state.commands[idx] = updated;
      renderAll();
      showToast(updated.favorite ? "已加入常用收藏" : "已取消收藏");
    } catch (err) {
      showToast(err.message, { isError: true });
    }
  } else if (action === "edit") {
    openCommandModal(item);
  } else if (action === "delete") {
    const deletedIndex = state.commands.findIndex((c) => c.id === id);
    const snapshot = { ...item };
    try {
      await api(`/api/commands/${encodeURIComponent(id)}`, { method: "DELETE" });
      state.commands.splice(deletedIndex, 1);
      renderAll();
      showToast(`已删除「${snapshot.title}」`, {
        duration: 5000,
        actionText: "撤销",
        onAction: async () => {
          try {
            const restored = await api("/api/commands", {
              method: "POST",
              body: JSON.stringify({ ...snapshot, insertIndex: deletedIndex }),
            });
            const pos = Math.max(0, Math.min(deletedIndex, state.commands.length));
            state.commands.splice(pos, 0, restored);
            renderAll();
            showToast(`已恢复「${restored.title}」`);
          } catch (err) {
            showToast(`撤销失败: ${err.message}`, { isError: true });
          }
        },
      });
    } catch (err) {
      showToast(err.message, { isError: true });
    }
  }
});

// 填参输入 + 回车直接复制 / Esc 收起
els.commandContainer.addEventListener("input", (e) => {
  const input = e.target.closest(".param-input");
  if (!input) return;
  const cmdId = input.dataset.paramCmd;
  const key = input.dataset.paramKey;
  if (!state.paramValues[cmdId]) state.paramValues[cmdId] = {};
  state.paramValues[cmdId][key] = input.value;

  const item = state.commands.find((c) => c.id === cmdId);
  const codeEl = document.getElementById(`code-${cmdId}`);
  const tokens = tokenizeQuery(state.query);
  if (item && codeEl) codeEl.innerHTML = renderCommandHtml(item, tokens);
});

els.commandContainer.addEventListener("keydown", async (e) => {
  const input = e.target.closest(".param-input");
  if (!input) return;
  const cmdId = input.dataset.paramCmd;
  if (e.key === "Enter") {
    e.preventDefault();
    const item = state.commands.find((c) => c.id === cmdId);
    if (item) {
      const card = input.closest(".cmd-card");
      await copyCommandItem(item, card);
      state.openParamIds.delete(cmdId);
      renderCommands();
    }
  } else if (e.key === "Escape") {
    e.stopPropagation();
    state.openParamIds.delete(cmdId);
    renderCommands();
  }
});

// Pointer 事件拖拽排序（拖动中完全支持滚轮滚动 + 顶部/底部边缘自动平滑滚屏）
let dragSession = null;

function updateDragTarget() {
  if (!dragSession) return;
  const { type, srcId, clientX, clientY } = dragSession;
  const el = document.elementFromPoint(clientX, clientY);
  const selector = type === "card" ? ".cmd-card[data-sortable='1']" : ".nav-row[data-cat-row]";
  const target = el?.closest(selector) || null;
  const targetId = target
    ? type === "card"
      ? target.dataset.id
      : target.dataset.catRow
    : null;

  if (dragSession.targetEl && dragSession.targetEl !== target) {
    dragSession.targetEl.classList.remove("drag-over");
  }

  if (target && targetId && targetId !== srcId) {
    target.classList.add("drag-over");
    dragSession.targetEl = target;
    dragSession.targetId = targetId;
  } else {
    dragSession.targetEl = null;
    dragSession.targetId = null;
  }
}

function autoScrollLoop() {
  if (!dragSession) return;
  const { type, clientY } = dragSession;

  if (type === "card") {
    const topZone = 130;
    const bottomZone = window.innerHeight - 110;
    let delta = 0;
    if (clientY < topZone) {
      const ratio = Math.min(1, (topZone - clientY) / topZone);
      delta = -Math.ceil(6 + ratio * 20);
    } else if (clientY > bottomZone) {
      const ratio = Math.min(1, (clientY - bottomZone) / 110);
      delta = Math.ceil(6 + ratio * 20);
    }
    if (delta !== 0) {
      window.scrollBy(0, delta);
      updateDragTarget();
    }
  } else {
    const sidebar = document.querySelector(".sidebar");
    if (sidebar) {
      const rect = sidebar.getBoundingClientRect();
      const zone = 60;
      if (clientY < rect.top + zone) {
        sidebar.scrollTop -= 8;
        updateDragTarget();
      } else if (clientY > rect.bottom - zone) {
        sidebar.scrollTop += 8;
        updateDragTarget();
      }
    }
  }

  dragSession.rafId = requestAnimationFrame(autoScrollLoop);
}

function startPointerDrag(e, type, srcEl, srcId) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();

  const rect = srcEl.getBoundingClientRect();
  const ghost = srcEl.cloneNode(true);
  ghost.classList.add("drag-ghost");
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  ghost.style.left = `${rect.left}px`;
  ghost.style.top = `${rect.top}px`;
  document.body.appendChild(ghost);

  srcEl.classList.add("dragging");
  document.body.classList.add("is-dragging");

  dragSession = {
    type,
    srcEl,
    srcId,
    ghost,
    offsetX: e.clientX - rect.left,
    offsetY: e.clientY - rect.top,
    clientX: e.clientX,
    clientY: e.clientY,
    targetEl: null,
    targetId: null,
    rafId: null,
  };

  dragSession.rafId = requestAnimationFrame(autoScrollLoop);
}

async function finishPointerDrag(cancelled = false) {
  if (!dragSession) return;
  const session = dragSession;
  dragSession = null;

  cancelAnimationFrame(session.rafId);
  session.ghost.remove();
  session.srcEl.classList.remove("dragging");
  if (session.targetEl) session.targetEl.classList.remove("drag-over");
  document.body.classList.remove("is-dragging");

  if (cancelled || !session.targetId || session.targetId === session.srcId) return;

  if (session.type === "card") {
    const catItems = state.commands.filter((c) => c.category === state.activeFilter);
    const srcIdx = catItems.findIndex((c) => c.id === session.srcId);
    const dstIdx = catItems.findIndex((c) => c.id === session.targetId);
    if (srcIdx === -1 || dstIdx === -1) return;

    const [moved] = catItems.splice(srcIdx, 1);
    catItems.splice(dstIdx, 0, moved);

    const orderedIds = catItems.map((c) => c.id);
    const idSet = new Set(orderedIds);
    let ptr = 0;
    state.commands = state.commands.map((c) => (idSet.has(c.id) ? catItems[ptr++] : c));
    renderCommands();

    try {
      await api("/api/commands/reorder", {
        method: "POST",
        body: JSON.stringify({ orderedIds }),
      });
      showToast("卡片顺序已保存");
    } catch (err) {
      showToast(`保存排序失败: ${err.message}`, { isError: true });
    }
  } else if (session.type === "cat") {
    const srcIdx = state.categories.findIndex((c) => c.id === session.srcId);
    const dstIdx = state.categories.findIndex((c) => c.id === session.targetId);
    if (srcIdx === -1 || dstIdx === -1) return;

    const [moved] = state.categories.splice(srcIdx, 1);
    state.categories.splice(dstIdx, 0, moved);
    renderSidebar();

    try {
      await api("/api/categories/reorder", {
        method: "POST",
        body: JSON.stringify({ orderedIds: state.categories.map((c) => c.id) }),
      });
      showToast("目录顺序已保存");
    } catch (err) {
      showToast(`保存目录顺序失败: ${err.message}`, { isError: true });
    }
  }
}

els.commandContainer.addEventListener("pointerdown", (e) => {
  const handle = e.target.closest(".drag-handle");
  if (!handle) return;
  const card = handle.closest(".cmd-card[data-sortable='1']");
  if (!card) return;
  startPointerDrag(e, "card", card, card.dataset.id);
});

els.categoryList.addEventListener("pointerdown", (e) => {
  const handle = e.target.closest(".cat-drag-handle");
  if (!handle) return;
  const row = handle.closest(".nav-row[data-cat-row]");
  if (!row) return;
  startPointerDrag(e, "cat", row, row.dataset.catRow);
});

window.addEventListener("pointermove", (e) => {
  if (!dragSession) return;
  dragSession.clientX = e.clientX;
  dragSession.clientY = e.clientY;
  dragSession.ghost.style.left = `${e.clientX - dragSession.offsetX}px`;
  dragSession.ghost.style.top = `${e.clientY - dragSession.offsetY}px`;
  updateDragTarget();
});

window.addEventListener(
  "scroll",
  () => {
    if (dragSession) updateDragTarget();
  },
  true
);

window.addEventListener("pointerup", () => finishPointerDrag(false));
window.addEventListener("pointercancel", () => finishPointerDrag(true));
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && dragSession) {
    e.stopPropagation();
    finishPointerDrag(true);
  }
});

// 新增/编辑命令弹窗（支持 Ctrl+Enter 快捷保存）
document.getElementById("btn-add-command").addEventListener("click", () => openCommandModal());
document.getElementById("btn-empty-add").addEventListener("click", () => openCommandModal());
document.getElementById("btn-close-modal").addEventListener("click", closeCommandModal);
document.getElementById("btn-cancel-modal").addEventListener("click", closeCommandModal);
els.cmdModal.addEventListener("click", (e) => {
  if (e.target === els.cmdModal) closeCommandModal();
});
els.cmdForm.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    els.cmdForm.requestSubmit();
  }
});

els.cmdForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = els.fieldId.value.trim();
  const payload = {
    category: els.fieldCategory.value,
    title: els.fieldTitle.value.trim(),
    command: els.fieldCommand.value.trim(),
    description: els.fieldDescription.value.trim(),
    tags: els.fieldTags.value.trim(),
    favorite: els.fieldFavorite.checked,
  };

  try {
    if (id) {
      const updated = await api(`/api/commands/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      const idx = state.commands.findIndex((c) => c.id === id);
      if (idx !== -1) state.commands[idx] = updated;
      showToast("已更新");
    } else {
      const created = await api("/api/commands", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      state.commands.unshift(created);
      state.activeFilter = created.category;
      localStorage.setItem("cmdvault-active-cat", state.activeFilter);
      showToast("已新增");
    }
    closeCommandModal();
    renderAll();
  } catch (err) {
    showToast(err.message, { isError: true });
  }
});

// 分类弹窗（新增 + 重命名）
document.getElementById("btn-add-category").addEventListener("click", () => openCategoryModal());
document.getElementById("btn-close-cat-modal").addEventListener("click", closeCategoryModal);
document.getElementById("btn-cancel-cat-modal").addEventListener("click", closeCategoryModal);
els.catModal.addEventListener("click", (e) => {
  if (e.target === els.catModal) closeCategoryModal();
});

els.catForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const editId = els.catId.value.trim();
  const name = els.catName.value.trim();
  if (!name) return;
  try {
    if (editId) {
      const updated = await api(`/api/categories/${encodeURIComponent(editId)}`, {
        method: "PUT",
        body: JSON.stringify({ name }),
      });
      const idx = state.categories.findIndex((c) => c.id === editId);
      if (idx !== -1) state.categories[idx] = updated;
      closeCategoryModal();
      renderAll();
      showToast(`已重命名为「${updated.name}」`);
    } else {
      const created = await api("/api/categories", {
        method: "POST",
        body: JSON.stringify({ name, color: "#64748b" }),
      });
      state.categories.push(created);
      state.activeFilter = created.id;
      localStorage.setItem("cmdvault-active-cat", state.activeFilter);
      closeCategoryModal();
      renderAll();
      showToast(`已创建分类「${created.name}」`);
    }
  } catch (err) {
    showToast(err.message, { isError: true });
  }
});

// 导入/导出
document.getElementById("btn-export").addEventListener("click", () => {
  const payload = { version: 1, categories: state.categories, commands: state.commands };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `commands-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("已导出 JSON");
});

document.getElementById("btn-import").addEventListener("click", () => {
  els.importInput.value = "";
  els.importInput.click();
});

els.importInput.addEventListener("change", async () => {
  const file = els.importInput.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const merged = await api("/api/import", {
      method: "POST",
      body: JSON.stringify({ mode: "merge", data: parsed }),
    });
    state.categories = merged.categories || [];
    state.commands = merged.commands || [];
    renderAll();
    showToast("导入成功");
  } catch (err) {
    showToast(`导入失败: ${err.message}`, { isError: true });
  }
});

// 主题
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("cmdvault-theme-v3", theme);
  els.btnTheme.textContent = theme === "light" ? "深色" : "浅色";
}

applyTheme(localStorage.getItem("cmdvault-theme-v3") || "light");
els.btnTheme.addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme");
  applyTheme(cur === "light" ? "dark" : "light");
});

// 快捷键
document.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  if (e.key === "Escape") {
    closeCommandModal();
    closeCategoryModal();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    els.searchInput.focus();
    els.searchInput.select();
    return;
  }
  if (e.key === "/" && !inInput) {
    e.preventDefault();
    els.searchInput.focus();
  }
});

loadData();
