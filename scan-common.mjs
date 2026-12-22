// 两个招考雷达共用：该不该检查、什么算新、抓网页。

const DAY = 86400e3;

export function isDue(updatedAt, now, minutes = 100) {
  const last = Date.parse(updatedAt);
  return Number.isNaN(last) || now - last >= minutes * 60e3;
}

/** “新”= 最近几天内第一次发现。和扫描得多勤没有关系。 */
export function isRecent(iso, now, days = 3) {
  const t = Date.parse(iso);
  return !Number.isNaN(t) && now - t <= days * DAY;
}

/** 记住每条公告第一次出现的时间。条目从列表里掉出去、或官网断了又恢复，都不会被重新当成新公告。 */
export function createSeen(prev, field, max = 1000) {
  const map = new Map(Object.entries(prev.seen ?? {}));
  const note = (id, at) => {
    if (at && (!map.has(id) || Date.parse(at) < Date.parse(map.get(id)))) map.set(id, at);
  };
  for (const h of prev.hits ?? []) note(h.id, h[field]);
  return {
    first(id, stamp) {
      if (!map.has(id)) map.set(id, stamp);
      return map.get(id);
    },
    dump: () => Object.fromEntries([...map].sort((a, b) => Date.parse(b[1]) - Date.parse(a[1])).slice(0, max)),
  };
}

export function lastOk(prev, id, ok, stamp) {
  if (ok) return stamp;
  const old = (prev.sources ?? []).find((s) => s.id === id);
  return old?.lastOk ?? (old?.ok ? prev.updatedAt : null);
}

const REASONS = {
  ECONNRESET: "连接被断开",
  ECONNREFUSED: "对方拒绝连接",
  ENOTFOUND: "找不到这个网址",
  EAI_AGAIN: "找不到这个网址",
  ETIMEDOUT: "连接超时",
  UND_ERR_CONNECT_TIMEOUT: "连接超时",
  UND_ERR_SOCKET: "连接被断开",
};

export function describeError(e) {
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return "超时";
  const code = e?.cause?.code;
  if (code) return `${REASONS[code] ?? "连不上"}（${code}）`;
  return e instanceof Error ? e.message : String(e);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchText(url, { headers = {}, tries = 3, timeoutMs = 20000, waitMs = 3000, fetchImpl = fetch } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(waitMs * i);
    try {
      const res = await fetchImpl(url, { headers, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return await res.text();
      last = new Error("HTTP " + res.status);
      if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
