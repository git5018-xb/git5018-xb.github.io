// 英译中：在本机运行 Firefox 的开源翻译模型（MPL-2.0），不需要密钥，也不把文本发给任何人。
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { gunzipSync } from "node:zlib";
import { polishZh } from "./polish.js";

const BASE = "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models/en-zh/llmaat_finetune10M_qe8_f2_ByQcSxGXQRqGi-UTxYE43g/exported/";
const FILES = {
  model: ["model.enzh.intgemm.alphas.bin", "4e5accc141373565ddc8fa1565bceaa8d0c3482a82cab8131c719ebcc6c2157c"],
  shortlist: ["lex.50.50.enzh.s2t.bin", "8575d8daa10e2dbff316dcdf8e1ce475357bcc2c92bdc63b736a2d5add22f681"],
  srcVocab: ["srcvocab.enzh.spm", "bd9b65504acc6d9726dd281f7defc2adb7c2c22d0688fe2f84697de25197c8c5"],
  trgVocab: ["trgvocab.enzh.spm", "aded6993c36e440284d11cec3f6b8aef9c0e43188a772d80be342a713adf223d"],
};
const BATCH = 16;

async function modelFile(dir, [name, sha]) {
  const path = join(dir, name);
  const good = (buf) => createHash("sha256").update(buf).digest("hex") === sha;
  let buf = existsSync(path) ? readFileSync(path) : null;
  if (!buf || !good(buf)) {
    const res = await fetch(`${BASE}${name}.gz`, { signal: AbortSignal.timeout(180e3) });
    if (!res.ok) throw new Error(`下载翻译模型失败：HTTP ${res.status}`);
    buf = gunzipSync(Buffer.from(await res.arrayBuffer()));
    if (!good(buf)) throw new Error(`翻译模型校验不通过：${name}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path, buf);
  }
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

/** 引擎的 worker 是 CommonJS，但它的包声明成了 ESM，Node 直接加载会报错。复制一份并改正声明。 */
function workerPath(cacheDir) {
  const require = createRequire(import.meta.url);
  const from = dirname(require.resolve("@browsermt/bergamot-translator/worker/translator-worker.js"));
  const to = join(cacheDir, "engine");
  cpSync(from, to, { recursive: true });
  writeFileSync(join(to, "package.json"), '{"type":"commonjs"}');
  return join(to, "translator-worker.js");
}

export async function createTranslator(cacheDir) {
  const modelDir = join(cacheDir, "model");
  const files = {};
  for (const [k, f] of Object.entries(FILES)) files[k] = await modelFile(modelDir, f);

  const worker = new Worker(workerPath(cacheDir));
  const pending = new Map();
  let nextId = 0;
  const failAll = (e) => { for (const p of pending.values()) p.reject(e); pending.clear(); };
  worker.on("message", ({ id, result, error }) => {
    const p = pending.get(id);
    pending.delete(id);
    if (error) p?.reject(new Error(error.message));
    else p?.resolve(result);
  });
  worker.on("error", failAll);
  worker.on("exit", (code) => failAll(new Error(`翻译引擎退出：${code}`)));
  const call = (name, ...args) => new Promise((resolve, reject) => {
    pending.set(++nextId, { resolve, reject });
    worker.postMessage({ id: nextId, name, args });
  });

  const pair = { from: "en", to: "zh" };
  await call("initialize", { cacheSize: 0 });
  await call("loadTranslationModel", pair, { model: files.model, shortlist: files.shortlist, vocabs: [files.srcVocab, files.trgVocab] });

  return {
    async translate(texts) {
      const out = [];
      for (let i = 0; i < texts.length; i += BATCH) {
        const part = texts.slice(i, i + BATCH);
        const res = await call("translate", { models: [pair], texts: part.map((text) => ({ text, html: false, qualityScores: false })) });
        res.forEach((r, j) => out.push(polishZh(part[j], r.target.text)));
      }
      return out;
    },
    close: () => worker.terminate(),
  };
}
