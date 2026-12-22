import { test } from "node:test";
import assert from "node:assert/strict";
import { createSeen, describeError, fetchText, isDue, isRecent, lastOk } from "./scan-common.mjs";

const NOW = new Date("2026-12-22T12:00:00Z");
const cst = (h) => new Date(NOW.getTime() - h * 3600e3 + 8 * 3600e3).toISOString().replace("Z", "+08:00");

test("距上次检查不足 100 分钟就跳过，没有记录就检查", () => {
  assert.equal(isDue(cst(1), NOW), false);
  assert.equal(isDue(cst(1.7), NOW), true);
  assert.equal(isDue(undefined, NOW), true);
  assert.equal(isDue("坏的", NOW), true);
});

test("“新”是 3 天内第一次发现，不随扫描次数变化", () => {
  assert.equal(isRecent(cst(2), NOW), true);
  assert.equal(isRecent(cst(71), NOW), true);
  assert.equal(isRecent(cst(73), NOW), false);
  assert.equal(isRecent("", NOW), false);
});

test("公告第一次出现的时间一直记着，从列表里掉出去再出现也不算新", () => {
  const seen = createSeen({ seen: { a: cst(900) }, hits: [{ id: "b", foundAt: cst(50) }] }, "foundAt");
  assert.equal(seen.first("a", cst(0)), cst(900));
  assert.equal(seen.first("b", cst(0)), cst(50));
  assert.equal(seen.first("c", cst(0)), cst(0));
  assert.deepEqual(Object.keys(seen.dump()).sort(), ["a", "b", "c"]);
});

test("同一条有两个时间时取早的", () => {
  const seen = createSeen({ seen: { a: cst(10) }, hits: [{ id: "a", foundAt: cst(99) }] }, "foundAt");
  assert.equal(seen.first("a", cst(0)), cst(99));
});

test("没有旧数据也能用；记录最多留 1000 条，丢最旧的", () => {
  assert.equal(createSeen({}, "foundAt").first("x", cst(0)), cst(0));
  const many = Object.fromEntries(Array.from({ length: 1005 }, (_, i) => ["k" + i, cst(i)]));
  const out = createSeen({ seen: many }, "foundAt").dump();
  assert.equal(Object.keys(out).length, 1000);
  assert.ok("k0" in out && !("k1004" in out));
});

test("上次成功时间：这次成功用现在，失败沿用旧的", () => {
  const prev = { updatedAt: cst(5), sources: [{ id: "a", ok: false, lastOk: cst(100) }, { id: "b", ok: true }] };
  assert.equal(lastOk(prev, "a", true, cst(0)), cst(0));
  assert.equal(lastOk(prev, "a", false, cst(0)), cst(100));
  assert.equal(lastOk(prev, "b", false, cst(0)), cst(5));
  assert.equal(lastOk({}, "z", false, cst(0)), null);
});

test("失败原因写明白，不只是 fetch failed", () => {
  const e = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("x"), { code: "ECONNRESET" }) });
  assert.equal(describeError(e), "连接被断开（ECONNRESET）");
  assert.equal(describeError(Object.assign(new Error("t"), { name: "TimeoutError" })), "超时");
  assert.equal(describeError(new Error("HTTP 503")), "HTTP 503");
  assert.equal(describeError(Object.assign(new TypeError("fetch failed"), { cause: { code: "NEW_CODE" } })), "连不上（NEW_CODE）");
});

test("抓取失败会重试，成功就停；404 不重试", async () => {
  let n = 0;
  const flaky = async () => { if (++n < 3) throw new TypeError("fetch failed"); return new Response("好"); };
  assert.equal(await fetchText("https://x", { fetchImpl: flaky, waitMs: 1 }), "好");
  assert.equal(n, 3);
  n = 0;
  await assert.rejects(fetchText("https://x", { fetchImpl: async () => { n++; return new Response("", { status: 404 }); }, waitMs: 1 }), /HTTP 404/);
  assert.equal(n, 1);
});

test("加密握手不兼容时换一种方式再连，其他错误不换", async () => {
  const fail = (code) => async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code } }); };
  const used = [];
  const compatImpl = async (url, o) => { used.push(o.headers.Accept); return "正文"; };
  assert.equal(await fetchText("https://x", { headers: { Accept: "text/html" }, fetchImpl: fail("ERR_SSL_BAD_ECPOINT"), compatImpl, waitMs: 1 }), "正文");
  assert.deepEqual(used, ["text/html"]);
  await assert.rejects(fetchText("https://x", { fetchImpl: fail("ECONNRESET"), compatImpl, waitMs: 1 }), /fetch failed/);
  assert.equal(used.length, 1);
});

test("换方式也连不上时，报告换之后的原因", async () => {
  const fetchImpl = async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ERR_SSL_BAD_ECPOINT" } }); };
  const compatImpl = async () => { throw new Error("HTTP 403"); };
  await assert.rejects(fetchText("https://x", { fetchImpl, compatImpl, tries: 1 }), /HTTP 403/);
});
