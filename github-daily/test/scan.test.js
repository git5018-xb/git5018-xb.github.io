import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFeed } from "../scan/feeds.js";
import { addSnapshot, pickBase, rising } from "../scan/rising.js";
import { polishZh, needsZh } from "../scan/polish.js";
import { buildData } from "../scan/build.js";

const NOW = new Date("2026-12-22T12:00:00Z");
const H = 3600e3;
const at = (h) => new Date(NOW.getTime() - h * H).toISOString();

const XML = `<?xml version="1.0"?><rss><channel><title>GitHub Changelog</title>
<item><title>Tom &amp; Jerry&#8217;s <![CDATA[<b>fix</b>]]></title><link>https://blog.github.com/changelog/a/</link>
<pubDate>Tue, 22 Dec 2026 17:03:34 +0000</pubDate>
<description><![CDATA[<p>You can now see &quot;alerts&quot; for secrets.</p>
<p>The post <a href="https://x">T</a> appeared first on <a href="https://y">The GitHub Blog</a>.</p>]]></description>
<content:encoded><![CDATA[<title>not this</title>]]></content:encoded></item>
<item><title>Evil</title><link>javascript:alert(1)</link><pubDate>Tue, 22 Dec 2026 17:03:34 +0000</pubDate></item>
<item><title>Older</title><link>https://blog.github.com/changelog/b/</link><pubDate>Mon, 21 Dec 2026 01:00:00 +0000</pubDate></item>
</channel></rss>`;

test("公告：解码实体、去标签、去掉固定结尾、丢掉不安全链接", () => {
  assert.deepEqual(parseFeed(XML, "changelog"), [
    { id: "https://blog.github.com/changelog/a/", kind: "changelog", title: "Tom & Jerry’s fix", titleZh: null,
      desc: 'You can now see "alerts" for secrets.', zh: null, url: "https://blog.github.com/changelog/a/", date: "2026-12-22T17:03:34.000Z" },
    { id: "https://blog.github.com/changelog/b/", kind: "changelog", title: "Older", titleZh: null,
      desc: "", zh: null, url: "https://blog.github.com/changelog/b/", date: "2026-12-21T01:00:00.000Z" },
  ]);
});

test("公告：内容不是 RSS 时报错，不当成“没有公告”", () => {
  assert.throws(() => parseFeed("<html>maintenance</html>", "blog"), /RSS/);
});

test("快照：加入新的，丢掉 50 小时以前的", () => {
  const snaps = addSnapshot([{ at: at(60), stars: {} }, { at: at(30), stars: { 1: 5 } }], NOW, { 1: 9 });
  assert.deepEqual(snaps, [{ at: at(30), stars: { 1: 5 } }, { at: at(0), stars: { 1: 9 } }]);
});

test("快照：选最接近 24 小时前的，太近或太远都不用", () => {
  const s = (h) => ({ at: at(h), stars: {} });
  assert.equal(pickBase([s(40), s(26), s(20), s(2)], NOW).at, at(26));
  assert.equal(pickBase([s(5), s(2)], NOW), null);
  assert.equal(pickBase([s(49)], NOW), null);
  assert.equal(pickBase([], NOW), null);
});

const raw = (id, stars, o = {}) => ({
  id, name: "r" + id, owner: { login: "o" }, html_url: "https://github.com/o/r" + id, description: "d", language: "C",
  stargazers_count: stars, created_at: "2020-01-01T00:00:00Z", pushed_at: at(1), topics: [], fork: false, archived: false, ...o,
});

test("涨星：按增量排序，写明实际小时数，掉星和没有基准的老项目不列", () => {
  const base = { at: at(26), stars: { 1: 100, 2: 100, 3: 100 } };
  const out = rising([raw(1, 150), raw(2, 900), raw(3, 90), raw(4, 5000)], base, NOW);
  assert.equal(out.hours, 26);
  assert.deepEqual(out.items.map((x) => [x.id, x.gained]), [[2, 800], [1, 50]]);
});

test("涨星：基准之后才创建的新项目，全部星数都算新增", () => {
  const out = rising([raw(9, 700, { created_at: at(10) })], { at: at(24), stars: {} }, NOW);
  assert.deepEqual(out.items.map((x) => [x.id, x.gained]), [[9, 700]]);
});

test("涨星：没有基准时返回 null，垃圾项目不上榜，最多 25 条", () => {
  assert.equal(rising([raw(1, 5)], null, NOW), null);
  const stars = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i, 0]));
  const raws = Array.from({ length: 40 }, (_, i) => raw(i, i + 1));
  raws[39].topics = ["nsfw"];
  const out = rising(raws, { at: at(24), stars }, NOW);
  assert.equal(out.items.length, 25);
  assert.equal(out.items[0].id, 38);
});

test("译文：中文标点前后不留空格，半角标点换全角", () => {
  assert.equal(polishZh("x", "一个引擎。 一个文件,无依赖项。"), "一个引擎。一个文件，无依赖项。");
  assert.equal(polishZh("x", "使用5美元的芯片:无需SIM卡"), "使用5美元的芯片：无需SIM卡");
  assert.equal(polishZh("x", "许可证(MIT-1.0)和 1,450 个"), "许可证（MIT-1.0）和 1,450 个");
});

test("译文：AI 语境里的 agent 是智能体，不是代理公司", () => {
  assert.equal(polishZh("tools for AI agents", "由代理公司运营的代理工具"), "由智能体运营的智能体工具");
  assert.equal(polishZh("a proxy server", "代理服务器"), "代理服务器");
  assert.equal(polishZh("proxy for agents", "代理服务器"), "代理服务器");
});

test("译文：乱码或明显失败的结果作废", () => {
  assert.equal(polishZh("Hello world", "你�好"), null);
  assert.equal(polishZh("Hello world", ""), null);
  assert.equal(polishZh("Hello world", "Hello world"), null);
});

test("只翻英文：已有中文、空文本、只有网址或太短的不翻", () => {
  assert.equal(needsZh("A demo project"), true);
  for (const s of ["", "Siri 大模型", "https://vaila.readthedocs.io/", "v2"]) assert.equal(needsZh(s), false, s);
});

const ok = (v) => async () => v;
const boom = async () => { throw new Error("HTTP 503"); };
const sources = (o = {}) => ({
  fresh: ok([raw(1, 10)]), research: ok({ gait: [raw(2, 10)] }), pool: ok([raw(1, 10), raw(3, 50)]),
  official: ok([{ id: "a", kind: "blog", title: "Title one", titleZh: null, desc: "Desc one", zh: null, url: "https://blog.github.com/a", date: at(1) }]),
  ...o,
});
const upper = async (texts) => texts.map((t) => "译：" + t.length);

test("组装：各栏目齐全、已翻译、记录成功时间，并产出新快照", async () => {
  const { data, snaps } = await buildData({ now: NOW, old: null, snaps: [], sources: sources(), translate: upper });
  assert.equal(data.updatedAt, at(0));
  assert.equal(data.fresh[0].id, 1);
  assert.equal(data.rising, null);
  assert.deepEqual(data.research[0].fields, ["gait"]);
  assert.equal(data.official[0].titleZh, "译：9");
  assert.equal(data.official[0].zh, "译：8");
  assert.deepEqual(data.status, { fresh: { ok: true, at: at(0) }, rising: { ok: true, at: at(0) }, research: { ok: true, at: at(0) }, official: { ok: true, at: at(0) } });
  assert.deepEqual(snaps, [{ at: at(0), stars: { 1: 10, 3: 50 } }]);
});

test("组装：某个来源失败时保留上次内容和上次成功时间，其他栏目照常更新", async () => {
  const old = (await buildData({ now: new Date(NOW - 5 * H), old: null, snaps: [], sources: sources(), translate: upper })).data;
  const { data, snaps } = await buildData({ now: NOW, old, snaps: [{ at: at(24), stars: { 1: 1 } }], sources: sources({ official: boom, pool: boom }), translate: upper });
  assert.deepEqual(data.official, old.official);
  assert.deepEqual(data.status.official, { ok: false, at: at(5) });
  assert.equal(data.status.fresh.at, at(0));
  assert.equal(data.status.rising.ok, false);
  assert.equal(snaps.length, 1);
});

test("组装：所有来源都失败时报错，不把旧内容当成新的发布", async () => {
  const all = { fresh: boom, research: boom, pool: boom, official: boom };
  await assert.rejects(buildData({ now: NOW, old: null, snaps: [], sources: all, translate: upper }), /全部失败/);
});

test("组装：翻译坏了也能发布英文，已有译文不重复翻", async () => {
  const old = { fresh: [{ desc: "d", zh: "旧译" }], research: [], official: [] };
  const { data } = await buildData({ now: NOW, old, snaps: [], sources: sources(), translate: boom });
  assert.equal(data.fresh[0].zh, "旧译");
  assert.equal(data.official[0].titleZh, null);
  const asked = [];
  await buildData({ now: NOW, old, snaps: [], sources: sources(), translate: async (t) => (asked.push(...t), t.map(() => "新")) });
  assert.deepEqual(asked, ["Title one", "Desc one"]);
});

test("距上次更新不足 100 分钟就跳过；没有数据或时间坏了就更新", async () => {
  const { isDue } = await import("../scan/build.js");
  assert.equal(isDue({ updatedAt: at(1) }, NOW), false);
  assert.equal(isDue({ updatedAt: at(1.7) }, NOW), true);
  assert.equal(isDue(null, NOW), true);
  assert.equal(isDue({ updatedAt: "?" }, NOW), true);
});

test("译文：专业术语按领域习惯改正，只在原文确有该词时生效", () => {
  const cases = [
    ["Musculoskeletal Models in MuJoCo", "穆乔科的肌肉骨骼模型", "MuJoCo的肌肉骨骼模型"],
    ["2D and 3D pose estimation", "2D和3D假体估计", "2D和3D姿态估计"],
    ["Real-time pose estimation", "实时姿势估计", "实时姿态估计"],
    ["LibreYOLO is an MIT-licensed library", "LibreYOLO 是麻省理工学院授权的开源库", "LibreYOLO 是MIT 许可的开源库"],
    ["motion capture toolkit", "运动捕捉工具包", "动作捕捉工具包"],
    ["An editable 107-joint rig, motion clips", "可编辑的107个关节钻机、运动夹子", "可编辑的107个关节骨骼绑定、动作片段"],
    ["Gait analysis with video", "使用视频进行Gait分析", "使用视频进行步态分析"],
    ["Claude Opus 5.6 and Claude Sonnet 5.6", "克劳德·奥普斯 5.6 和克劳德·索内特 5.6", "Claude Opus 5.6 和Claude Sonnet 5.6"],
    ["open a pull request", "打开“推送请求”", "打开拉取请求"],
    ["Secret scanning adds a detector", "秘密扫描添加了一个探测器", "密钥扫描添加了一个探测器"],
    ["for AI agents", "面向人工智能智能体", "面向 AI 智能体"],
    ["reconstruction from monocular video", "单声道视频的3D重建", "单目视频的3D重建"],
    ["real-time plantar pressure", "实时元压力", "实时足底压力"],
    ["Running Form Correction", "运行表单更正", "跑姿更正"],
    ["MIT + NO CLAUDE License: MIT-style permissive terms", "MIT + 无克劳迪许可证：MIT风格的隐性术语", "MIT + 无Claude许可证：MIT风格的宽松条款"],
  ];
  for (const [en, zh, want] of cases) assert.equal(polishZh(en, zh), want);
  assert.equal(polishZh("Prosthesis design", "假体设计"), "假体设计");
  assert.equal(polishZh("Oil rig", "麻省理工学院授权"), "麻省理工学院授权");
});

test("译文：专有名词拼错时按原文改回", () => {
  assert.equal(polishZh("Works with DeepSeek / Ollama", "支持 DeepSeok / Olhama"), "支持 DeepSeek / Ollama");
  assert.equal(polishZh("Copilot skills", "Capilot 技能"), "Copilot 技能");
  assert.equal(polishZh("Uses Python and Cython", "使用 Python 和 Cython"), "使用 Python 和 Cython");
  assert.equal(polishZh("a small tool", "一个 Linux 工具"), "一个 Linux 工具");
});

test("译文：英文后面的半角冒号，接中文时也换成全角", () => {
  assert.equal(polishZh("x", "运行LTE:无需芯片"), "运行LTE：无需芯片");
  assert.equal(polishZh("x", "试试吧 https://a.b/c"), "试试吧 https://a.b/c");
});
