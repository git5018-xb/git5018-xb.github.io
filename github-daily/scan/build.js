// 把各来源拼成一份 data.json。来源、翻译都由外面传入，方便测试。
import { carryZh, knownZh, pickFresh, pickResearch } from "../core.js";
import { needsZh } from "./polish.js";
import { addSnapshot, pickBase, rising } from "./rising.js";

const MIN_GAP_MS = 100 * 60e3;

export function isDue(old, now) {
  const last = Date.parse(old?.updatedAt);
  return Number.isNaN(last) || now - last >= MIN_GAP_MS;
}

async function fillZh(data, known, translate) {
  const repos = [...data.fresh, ...(data.rising?.items ?? []), ...data.research];
  carryZh(repos, known);
  carryZh(data.official, known);
  for (const it of data.official) it.titleZh ??= known.get(it.title) ?? null;

  const todo = new Set();
  for (const it of data.official) if (!it.titleZh) todo.add(it.title);
  for (const it of [...data.official, ...repos]) if (!it.zh) todo.add(it.desc);
  const texts = [...todo].filter(needsZh);
  if (!texts.length) return;

  const zh = await translate(texts);
  const fresh = new Map(texts.map((t, i) => [t, zh[i]]));
  for (const it of [...data.official, ...repos]) it.zh ??= fresh.get(it.desc) ?? null;
  for (const it of data.official) it.titleZh ??= fresh.get(it.title) ?? null;
}

export async function buildData({ now, old, snaps, sources, translate, log = () => {} }) {
  const at = now.toISOString();
  const status = {};
  const section = async (name, load, fallback) => {
    try {
      const value = await load();
      status[name] = { ok: true, at };
      return value;
    } catch (e) {
      log(`${name} 失败，保留上次内容：${e.message}`);
      status[name] = { ok: false, at: old?.status?.[name]?.at ?? null };
      return old?.[name] ?? fallback;
    }
  };

  const data = { updatedAt: at };
  data.fresh = await section("fresh", async () => pickFresh(await sources.fresh()), []);
  data.rising = await section("rising", async () => {
    const pool = await sources.pool();
    const result = rising(pool, pickBase(snaps, now), now);
    snaps = addSnapshot(snaps, now, Object.fromEntries(pool.map((r) => [r.id, r.stargazers_count])));
    return result;
  }, null);
  data.research = await section("research", async () => pickResearch(await sources.research()), []);
  data.official = await section("official", async () =>
    (await sources.official()).sort((a, b) => b.date.localeCompare(a.date)), []);
  data.status = status;

  if (Object.values(status).every((s) => !s.ok)) throw new Error("所有来源全部失败，本次不更新");

  try {
    await fillZh(data, knownZh(old), translate);
  } catch (e) {
    log(`翻译失败，先显示英文：${e.message}`);
  }
  return { data, snaps };
}
