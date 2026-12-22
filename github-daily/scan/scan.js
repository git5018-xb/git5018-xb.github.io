#!/usr/bin/env node
// 定时任务入口：生成 data.json。用法：node scan/scan.js [--due]
// --due 只判断是否该更新，把结果写进 GITHUB_OUTPUT。
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildData, isDue } from "./build.js";
import { createSources } from "./github.js";

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const DATA = path("../data.json");
const CACHE = path("../.cache");
const SNAPS = path("../.cache/snaps.json");

function readJson(file, fallback) {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback;
  } catch (e) {
    console.warn(`${file} 读不出来，按没有处理：${e.message}`);
    return fallback;
  }
}

/** 每条占一行，机器人每次提交的改动才小。 */
function stringify(data) {
  const list = (items) => (items.length ? "[\n" + items.map((x) => JSON.stringify(x)).join(",\n") + "\n]" : "[]");
  const fields = Object.entries(data).map(([k, v]) => {
    if (Array.isArray(v)) return `${JSON.stringify(k)}:${list(v)}`;
    if (v?.items) return `${JSON.stringify(k)}:{"hours":${v.hours},"items":${list(v.items)}}`;
    return `${JSON.stringify(k)}:${JSON.stringify(v)}`;
  });
  return `{\n${fields.join(",\n")}\n}\n`;
}

const now = new Date();
const old = readJson(DATA, null);

if (process.argv.includes("--due")) {
  const due = isDue(old, now);
  console.log(due ? "该更新了" : `上次更新 ${old.updatedAt}，跳过`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${due}\n`);
} else {
  let translator;
  const { data, snaps } = await buildData({
    now,
    old,
    snaps: readJson(SNAPS, []),
    sources: createSources({ token: process.env.GITHUB_TOKEN, now }),
    translate: async (texts) => {
      const { createTranslator } = await import("./translate.js");
      translator = await createTranslator(CACHE);
      console.log(`翻译 ${texts.length} 条`);
      return translator.translate(texts);
    },
    log: console.warn,
  }).finally(() => translator?.close());

  mkdirSync(CACHE, { recursive: true });
  writeFileSync(SNAPS, JSON.stringify(snaps));
  writeFileSync(DATA, stringify(data));
  console.log(`新项目 ${data.fresh.length}，涨星 ${data.rising?.items.length ?? "等明天"}，研究 ${data.research.length}，官方 ${data.official.length}，快照 ${snaps.length} 份`);
}
