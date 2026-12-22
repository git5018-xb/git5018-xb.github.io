import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TOPICS, freshQuery, topicQuery, toItem, isSpam, pickFresh, pickResearch,
  knownZh, carryZh, safeUrl, fmtStars, fmtAgo, hasChinese,
} from "../core.js";

const NOW = new Date("2026-12-22T12:00:00Z");
const raw = (o = {}) => ({
  id: 1, name: "demo", full_name: "ann/demo", owner: { login: "ann" },
  html_url: "https://github.com/ann/demo", description: "A demo", language: "Rust",
  stargazers_count: 100, created_at: "2026-12-20T00:00:00Z", pushed_at: "2026-12-22T00:00:00Z",
  topics: [], fork: false, archived: false, ...o,
});

test("研究方向是批准过的五个，浏览器刷新一次不超过 GitHub 每分钟 10 次的限制", () => {
  assert.deepEqual(TOPICS.map((t) => t.name), ["生物力学", "姿态估计", "动作捕捉", "步态", "运动数据"]);
  assert.ok(TOPICS.length + 1 <= 10);
});

test("本周新项目查询 7 天内创建、按星数排序", () => {
  const u = new URL(freshQuery(NOW));
  assert.equal(u.origin + u.pathname, "https://api.github.com/search/repositories");
  assert.equal(u.searchParams.get("q"), "created:>=2026-12-15");
  assert.equal(u.searchParams.get("sort"), "stars");
});

test("研究查询限定方向、最低星数和 30 天内更新", () => {
  const u = new URL(topicQuery({ topic: "gait-analysis", minStars: 3 }, NOW));
  assert.equal(u.searchParams.get("q"), "topic:gait-analysis stars:>=3 pushed:>=2026-11-22");
});

test("toItem 只留界面要用的字段", () => {
  assert.deepEqual(toItem(raw()), {
    id: 1, name: "demo", owner: "ann", url: "https://github.com/ann/demo", desc: "A demo", zh: null,
    lang: "Rust", stars: 100, created: "2026-12-20T00:00:00Z", pushed: "2026-12-22T00:00:00Z",
  });
});

test("toItem 能处理没有简介和语言的项目", () => {
  const it = toItem(raw({ description: null, language: null }));
  assert.equal(it.desc, "");
  assert.equal(it.lang, "");
});

test("toItem 压掉换行并把超长简介截到 300 字以内", () => {
  const it = toItem(raw({ description: "a\n  b " + "x".repeat(900) }));
  assert.ok(it.desc.startsWith("a b x"));
  assert.ok(it.desc.length <= 300);
  assert.ok(it.desc.endsWith("…"));
});

test("过滤成人、引流、博彩、盗版和作弊类项目", () => {
  const bad = [
    { name: "Anime-AI-Generator", description: "create an anime girlfriend. 18+. Start free" },
    { name: "x", topics: ["ai-futa-generator"] },
    { name: "uncensored-ai-photo-video-generator" },
    { name: "x", topics: ["nudity"] },
    { name: "Rankings", description: "AI中转站推荐 · 真实AI中转站" },
    { name: "edge", topics: ["sports-betting"] },
    { name: "x", description: "Data analysis and sports betting for tennis" },
    { name: "tianxi", description: "香港賽馬數據庫" },
    { name: "Photoshop-Crack-2026" },
    { name: "x", description: "Windows activator and keygen" },
    { name: "pace", description: "运动世界校园 自动刷跑客户端" },
  ];
  for (const b of bad) assert.equal(isSpam(raw(b)), true, JSON.stringify(b));
});

test("不误伤正常项目", () => {
  const good = [
    { name: "rattle", description: null },
    { name: "crackle", description: "Audio synthesis toolkit" },
    { name: "alphabet", description: "Better fonts" },
    { name: "concrete", description: "Detect cracks in concrete with deep learning" },
    { name: "crack-detection", description: "Bone crack segmentation" },
    { name: "pose2sim", description: "Markerless kinematics with any cameras", topics: ["biomechanics"] },
    { name: "opencap", description: "3D Human Kinematics From a Smartphone Video" },
  ];
  for (const g of good) assert.equal(isSpam(raw(g)), false, JSON.stringify(g));
});

test("新项目榜按星数排，去掉垃圾和复刻，最多 25 条", () => {
  const raws = Array.from({ length: 40 }, (_, i) => raw({ id: i, stargazers_count: i }));
  raws.push(raw({ id: 90, stargazers_count: 999, topics: ["nsfw"] }), raw({ id: 91, stargazers_count: 998, fork: true }));
  const out = pickFresh(raws);
  assert.equal(out.length, 25);
  assert.equal(out[0].id, 39);
  assert.equal(out[24].id, 15);
});

test("研究列表合并重复项目、记下所有方向、按更新时间排", () => {
  const a = raw({ id: 1, pushed_at: "2026-12-20T00:00:00Z" });
  const b = raw({ id: 2, pushed_at: "2026-12-21T00:00:00Z" });
  const out = pickResearch({ biomechanics: [a, b], pose: [a] });
  assert.deepEqual(out.map((x) => [x.id, x.fields]), [[2, ["biomechanics"]], [1, ["biomechanics", "pose"]]]);
});

test("研究列表每个方向最多 15 条，大方向不会挤掉小方向", () => {
  const many = Array.from({ length: 40 }, (_, i) => raw({ id: 100 + i, owner: { login: "u" + i }, pushed_at: "2026-12-22T00:00:00Z" }));
  const out = pickResearch({ pose: many, gait: [raw({ id: 1, pushed_at: "2026-12-01T00:00:00Z" })] });
  assert.equal(out.length, 16);
  assert.ok(out.some((x) => x.id === 1));
});

test("沿用旧译文只在英文原文完全相同时发生", () => {
  const known = knownZh({
    fresh: [{ desc: "A demo", zh: "一个演示" }], rising: { items: [{ desc: "B", zh: "乙" }] },
    research: [{ desc: "C", zh: null }], official: [{ title: "T", titleZh: "题", desc: "D", zh: "丁" }],
  });
  const items = [{ desc: "A demo", zh: null }, { desc: "A demo!", zh: null }, { desc: "B", zh: null }, { desc: "C", zh: null }];
  carryZh(items, known);
  assert.deepEqual(items.map((x) => x.zh), ["一个演示", null, "乙", null]);
  assert.equal(known.get("T"), "题");
  assert.equal(known.get("D"), "丁");
});

test("knownZh 能处理空数据", () => {
  assert.equal(knownZh(null).size, 0);
  assert.equal(knownZh({ rising: null }).size, 0);
});

test("只放行 GitHub 自己的 https 链接", () => {
  assert.equal(safeUrl("https://github.com/a/b"), "https://github.com/a/b");
  assert.equal(safeUrl("https://blog.github.com/x/"), "https://blog.github.com/x/");
  for (const bad of ["javascript:alert(1)", "http://github.com/a", "https://github.com.evil.io/", "", null, "nope"])
    assert.equal(safeUrl(bad), null, String(bad));
});

test("星数按中文习惯显示", () => {
  assert.equal(fmtStars(980), "980");
  assert.equal(fmtStars(2504), "2,504");
  assert.equal(fmtStars(10493), "1.0万");
  assert.equal(fmtStars(31383), "3.1万");
  assert.equal(fmtStars(120400), "12万");
});

test("时间显示成多久以前", () => {
  const ago = (ms) => fmtAgo(new Date(NOW - ms).toISOString(), NOW);
  assert.equal(ago(20e3), "刚刚");
  assert.equal(ago(5 * 60e3), "5 分钟前");
  assert.equal(ago(3 * 3600e3), "3 小时前");
  assert.equal(ago(2 * 86400e3), "2 天前");
  assert.equal(ago(-60e3), "刚刚");
  assert.equal(fmtAgo("bad", NOW), "");
});

test("识别原文里已有的中文", () => {
  assert.equal(hasChinese("Siri 大模型：改成你自己的"), true);
  assert.equal(hasChinese("Plain English"), false);
});

test("研究列表同一作者最多 2 个项目，不会被一家公司占满", () => {
  const mine = (id, login) => raw({ id, owner: { login }, pushed_at: `2026-12-2${id}T00:00:00Z` });
  const out = pickResearch({ pose: [mine(1, "big"), mine(2, "big")], gait: [mine(0, "small")], mocap: [mine(2, "big")] });
  assert.equal(out.length, 3);
  const five = pickResearch({ pose: [1, 2].map((i) => mine(i, "big")), sports: [raw({ id: 7, owner: { login: "big" }, pushed_at: "2026-12-10T00:00:00Z" })] });
  assert.deepEqual(five.map((x) => x.id), [2, 1]);
});
