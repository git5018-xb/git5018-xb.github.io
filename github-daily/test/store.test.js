import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../store.js";

const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m };
};
const a = { id: 1, name: "a", url: "https://github.com/o/a" };
const b = { id: "https://blog.github.com/b", title: "b", url: "https://blog.github.com/b" };

test("收藏：点一次加入，再点一次取消，最新的在前", () => {
  const s = createStore(memory());
  assert.equal(s.toggle(a), true);
  assert.equal(s.toggle(b), true);
  assert.deepEqual(s.saved().map((x) => x.id), [b.id, 1]);
  assert.equal(s.has(a), true);
  assert.equal(s.toggle(a), false);
  assert.equal(s.has(a), false);
});

test("收藏：存整条内容，项目离开榜单后仍能看到；重新打开还在", () => {
  const mem = memory();
  createStore(mem).toggle(a);
  assert.deepEqual(createStore(mem).saved(), [a]);
});

test("收藏：键名带前缀，不影响同一网站的其他 app", () => {
  const mem = memory({ saved: "别人的" });
  createStore(mem).toggle(a);
  assert.deepEqual([...mem.m.keys()].sort(), ["github-daily:saved", "saved"]);
  assert.equal(mem.m.get("saved"), "别人的");
});

test("收藏：存储内容损坏时当作空，不报错", () => {
  for (const bad of ["{", "null", '{"x":1}', "[null]"]) assert.deepEqual(createStore(memory({ "github-daily:saved": bad })).saved(), []);
});

test("收藏：浏览器不让写入时返回 null，已有收藏不变", () => {
  const s = createStore({ getItem: () => null, setItem: () => { throw new Error("quota"); } });
  assert.equal(s.toggle(a), null);
  assert.deepEqual(s.saved(), []);
});

test("最新列表：能存能取，坏了返回 null", () => {
  const mem = memory();
  const s = createStore(mem);
  assert.equal(s.live(), null);
  s.setLive({ at: "2026-12-22T00:00:00Z", fresh: [], research: [] });
  assert.equal(s.live().at, "2026-12-22T00:00:00Z");
  assert.equal(createStore(memory({ "github-daily:live": "{" })).live(), null);
});
