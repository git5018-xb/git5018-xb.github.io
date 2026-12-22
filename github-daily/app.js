import {
  TOPICS, carryZh, fmtAgo, fmtStars, freshQuery, knownZh, pickFresh, pickResearch, safeUrl, topicQuery,
} from "./core.js";
import { createStore } from "./store.js";

const $ = (s) => document.querySelector(s);
const TABS = ["hot", "research", "official", "saved"];
const LIVE_AFTER = 20 * 60e3; // 列表超过这么久没更新，打开时就直接向 GitHub 取
const MANUAL_GAP = 60e3; // GitHub 限制未登录每分钟 10 次搜索，一次刷新要 6 次
const STALE_AFTER = 24 * 3600e3;

const store = createStore((() => { try { return localStorage; } catch { return { getItem: () => null, setItem() { throw new Error(); } }; } })());
const state = { data: null, at: {}, loadError: false, liveError: false, hot: "fresh", field: "all", english: new Set(), lastLive: 0, busy: false };

/** 建元素。文字一律走 textContent，来自 GitHub 的内容不会被当成网页代码。 */
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...kids.filter(Boolean));
  return node;
}

const tab = () => (TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "hot");
const dayName = (iso) => new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "short" }).format(new Date(iso));

let toastTimer;
function toast(text) {
  $("#toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("#toast").textContent = ""; }, 3200);
}

/* ---------- 一条内容 ---------- */

function actions(item, zhShown) {
  const box = el("div", { class: "acts" });
  if (item.zh || item.titleZh) {
    box.append(el("button", {
      type: "button", text: zhShown ? "机翻，看英文" : "看中文",
      onclick: (e) => {
        state.english[zhShown ? "add" : "delete"](item.id);
        const row = e.currentTarget.closest("li");
        const next = item.title ? newsRow(item) : repoRow(item, row.dataset.rank);
        row.replaceWith(next);
        next.querySelector(".acts button").focus({ preventScroll: true });
      },
    }));
  }
  const save = el("button", { type: "button" });
  const paint = () => { const on = store.has(item); save.textContent = on ? "已收藏" : "收藏"; save.setAttribute("aria-pressed", on); };
  save.addEventListener("click", () => {
    const now = store.toggle(item);
    toast(now === null ? "浏览器不允许保存，收藏没有成功。检查是不是无痕模式。" : now ? "已收藏" : "已取消收藏");
    paint();
  });
  paint();
  box.append(save);
  return box;
}

const link = (item, text, lang) => {
  const url = safeUrl(item.url);
  return url ? el("a", { href: url, target: "_blank", rel: "noopener noreferrer", text, lang }) : el("span", { text, lang });
};

function repoRow(item, rank) {
  const zhShown = Boolean(item.zh) && !state.english.has(item.id);
  const desc = zhShown ? item.zh : item.desc;
  const now = new Date();
  const fields = (item.fields ?? []).map((id) => TOPICS.find((t) => t.id === id)?.name).filter(Boolean);
  const when = item.fields ? `${fmtAgo(item.pushed, now)}更新` : `${fmtAgo(item.created, now)}创建`;
  return el("li", { class: rank ? "row" : "row plain", id: `r-${item.id}`, "data-rank": rank },
    rank && el("div", { class: "rank", text: rank }),
    el("div", {},
      el("h3", {}, link(item, item.name, "en")),
      el("p", { class: "who", text: item.owner, lang: "en" })),
    el("div", { class: "result" },
      item.gained ? el("span", { class: "gain", text: `+${fmtStars(item.gained)}` }) : fmtStars(item.stars),
      el("small", { text: item.gained ? `共 ${fmtStars(item.stars)} 星` : "星" })),
    el("div", { class: "rest" },
      el("p", { class: desc ? "desc" : "desc none", text: desc || "作者没有写简介", lang: desc && !zhShown ? "en" : null }),
      el("p", { class: "meta" }, ...[item.lang, ...fields, when].filter(Boolean).map((text) => el("span", { text }))),
      actions(item, zhShown)));
}

function newsRow(item) {
  const zhShown = Boolean(item.zh || item.titleZh) && !state.english.has(item.id);
  const title = (zhShown && item.titleZh) || item.title;
  const desc = (zhShown && item.zh) || item.desc;
  return el("li", { class: "row plain news", id: `r-${item.id}` },
    el("div", {},
      el("h3", {}, link(item, title, title === item.title ? "en" : null)),
      desc && el("p", { class: "desc", text: desc, lang: desc === item.desc ? "en" : null }),
      el("p", { class: "meta" }, el("span", { text: item.kind === "blog" ? "官方博客" : "更新公告" })),
      actions(item, zhShown)));
}

/* ---------- 四个栏目 ---------- */

const empty = (title, text) => el("div", { class: "empty" }, el("h2", { text: title }), el("p", { text }));

function freshness(section, extra = "") {
  const at = state.at[section];
  const out = [];
  if (at) out.push(el("p", { class: "note", text: `${fmtAgo(at, new Date())}更新${extra}` }));
  if (at && Date.now() - new Date(at) > STALE_AFTER) {
    out.push(el("p", { class: "warn", text: "这一栏超过一天没有更新，下面可能是旧内容。点右上角“刷新”再试一次。" }));
  } else if (state.liveError && (section === "fresh" || section === "research")) {
    out.push(el("p", { class: "warn", text: "刚才没有连上 GitHub，下面是上次的内容。稍后点右上角“刷新”再试。" }));
  } else if (state.data?.status?.[section]?.ok === false && at === state.data.status[section].at) {
    out.push(el("p", { class: "warn", text: "最近一次更新没有成功，下面是上次的内容。" }));
  }
  return out;
}

function choice(options, current, pick, label) {
  return el("div", { class: options.length > 4 ? "bar many" : "bar", role: "group", "aria-label": label },
    ...options.map(([id, name]) => el("button", { type: "button", "aria-pressed": String(id === current), text: name, onclick: () => pick(id) })));
}

function track(items, value) {
  const top = items.slice(0, 5);
  const most = value(top[0]);
  return el("section", { class: "track start", "aria-label": "前五名" }, el("ol", {}, ...top.map((it, i) => {
    const bar = el("i");
    bar.style.setProperty("--far", Math.max(value(it) / most, 0.01));
    return el("li", {}, el("button", {
      type: "button",
      onclick: () => {
        const row = document.getElementById(`r-${it.id}`);
        row.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        row.classList.remove("hit"); void row.offsetWidth; row.classList.add("hit");
        row.querySelector("a")?.focus({ preventScroll: true });
      },
    },
    el("span", { class: "no", text: i + 1 }),
    el("span", { class: "name", text: it.name, lang: "en" }),
    el("span", { class: "mark", text: (it.gained ? "+" : "") + fmtStars(value(it)) }),
    el("span", { class: "run" }, bar)));
  })));
}

const views = {
  hot() {
    const isFresh = state.hot === "fresh";
    const rise = state.data.rising;
    const items = isFresh ? state.data.fresh : rise?.items ?? [];
    const out = [];
    if (items.length) out.push(track(items, (x) => (isFresh ? x.stars : x.gained)));
    out.push(choice([["fresh", "本周新项目"], ["rising", "涨星最快"]], state.hot, (id) => { state.hot = id; render(); }, "榜单"));
    if (!isFresh && !rise) {
      out.push(empty("涨星榜明天出来", "涨星要和一天前的星数对比。现在正在记录第一天的数据，大约 24 小时后这里就有内容。"));
      return out;
    }
    out.push(...(isFresh ? freshness("fresh") : freshness("rising", `，涨星是和 ${rise.hours} 小时前相比`)));
    out.push(items.length ? el("ol", { class: "sheet" }, ...items.map((it, i) => repoRow(it, i + 1)))
      : empty("现在没有内容", "点右上角“刷新”再试一次。"));
    return out;
  },

  research() {
    const all = state.data.research;
    const items = state.field === "all" ? all : all.filter((x) => x.fields.includes(state.field));
    return [
      choice([["all", "全部"], ...TOPICS.map((t) => [t.id, t.name])], state.field, (id) => { state.field = id; render(); }, "研究方向"),
      ...freshness("research"),
      items.length ? el("ul", { class: "sheet" }, ...items.map((it) => repoRow(it)))
        : empty("这个方向最近没有更新", "30 天内没有符合条件的项目，可以看看“全部”。"),
    ];
  },

  official() {
    const out = [...freshness("official")];
    const days = Map.groupBy ? Map.groupBy(state.data.official, (x) => dayName(x.date))
      : state.data.official.reduce((m, x) => m.set(dayName(x.date), [...(m.get(dayName(x.date)) ?? []), x]), new Map());
    for (const [day, items] of days) out.push(el("h2", { class: "day", text: day }), el("ul", { class: "sheet" }, ...items.map(newsRow)));
    if (!days.size) out.push(empty("现在没有公告", "点右上角“刷新”再试一次。"));
    return out;
  },

  saved() {
    const items = store.saved();
    if (!items.length) return [empty("还没有收藏", "在其他三栏里点“收藏”，内容就会出现在这里。收藏只存在这台设备的浏览器里，清除浏览器数据会一起删掉。")];
    return [
      el("p", { class: "note", text: `共 ${items.length} 条，星数是收藏时的。只存在这台设备的浏览器里。` }),
      el("ul", { class: "sheet" }, ...items.map((it) => (it.title ? newsRow(it) : repoRow(it)))),
    ];
  },
};

function render() {
  const name = tab();
  for (const a of document.querySelectorAll(".tabs a")) {
    if (a.hash === `#${name}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  $("#today").textContent = dayName(new Date());
  $("#more").hidden = true;
  if (name !== "saved" && !state.data) {
    $("#main").replaceChildren(state.loadError
      ? empty("内容没有加载出来", "请检查网络，再点右上角“刷新”。")
      : el("p", { class: "note", text: "正在加载…" }));
    return;
  }
  $("#main").replaceChildren(...views[name]());
}

/** 正在往下看的时候不突然换内容，先给一个提示。 */
function renderGently() {
  if (scrollY > 240 && tab() !== "saved" && state.data) $("#more").hidden = false;
  else render();
}

/* ---------- 取数据 ---------- */

const newer = (a, b) => (a && (!b || new Date(a) > new Date(b)) ? a : b);

async function loadData() {
  try {
    const res = await fetch("data.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const live = store.live();
    state.at = Object.fromEntries(Object.entries(data.status).map(([k, s]) => [k, s.at]));
    if (live?.at && Array.isArray(live.fresh) && Array.isArray(live.research)) {
      const known = knownZh(data);
      for (const k of ["fresh", "research"]) {
        if (newer(live.at, state.at[k]) !== live.at) continue;
        data[k] = carryZh(live[k], known);
        state.at[k] = live.at;
      }
    }
    state.data = data;
    state.loadError = false;
  } catch {
    state.loadError = !state.data;
  }
}

async function search(url) {
  const res = await fetch(url, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15e3) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).items;
}

async function loadLive() {
  state.lastLive = Date.now();
  const now = new Date();
  try {
    const [fresh, ...lists] = await Promise.all([freshQuery(now), ...TOPICS.map((t) => topicQuery(t, now))].map(search));
    const known = knownZh(state.data);
    const live = {
      at: now.toISOString(),
      fresh: carryZh(pickFresh(fresh), known),
      research: carryZh(pickResearch(Object.fromEntries(TOPICS.map((t, i) => [t.id, lists[i]]))), known),
    };
    state.data = { rising: null, official: [], status: {}, ...state.data, fresh: live.fresh, research: live.research };
    state.at.fresh = state.at.research = live.at;
    state.liveError = false;
    store.setLive(live);
    return true;
  } catch {
    state.liveError = true;
    return false;
  }
}

const needLive = () => ["fresh", "research"].some((k) => !state.at[k] || Date.now() - new Date(state.at[k]) > LIVE_AFTER);

async function update({ manual = false } = {}) {
  if (state.busy) return;
  state.busy = true;
  const btn = $("#refresh");
  btn.disabled = true;
  btn.textContent = "刷新中";
  const before = state.data?.updatedAt;
  await loadData();
  if (manual || !before) render();
  else if (before !== state.data?.updatedAt) renderGently();
  if (manual && Date.now() - state.lastLive < MANUAL_GAP) toast("刚刚更新过，已经是最新的");
  else if (manual || (needLive() && Date.now() - state.lastLive > MANUAL_GAP)) {
    const ok = await loadLive();
    if (manual) render(); else renderGently();
    if (manual) toast(ok ? "已更新" : "没有连上 GitHub，显示的是上次的内容");
  }
  btn.disabled = false;
  btn.textContent = "刷新";
  state.busy = false;
}

$("#refresh").addEventListener("click", () => update({ manual: true }));
$("#more").addEventListener("click", () => { render(); scrollTo(0, 0); });
addEventListener("hashchange", () => { render(); scrollTo(0, 0); $("#main").focus({ preventScroll: true }); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
addEventListener("online", () => update());

render();
update();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
