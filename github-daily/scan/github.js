// 调用 GitHub 搜索 API，遵守每分钟次数限制。
import { TOPICS, freshQuery, topicQuery } from "../core.js";
import { parseFeed } from "./feeds.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = "github-daily (+https://git5018-xb.github.io/github-daily/)";

async function get(url, headers = {}) {
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(30e3) });
      if (res.ok) return res;
      last = new Error(`HTTP ${res.status} ${new URL(url).pathname}`);
      if (![403, 429, 500, 502, 503, 504].includes(res.status)) throw Object.assign(last, { final: true });
      const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000 - Date.now();
      const wait = Number(res.headers.get("retry-after")) * 1000
        || (res.headers.get("x-ratelimit-remaining") === "0" ? reset + 1000 : 3000 * (i + 1));
      await sleep(Math.min(Math.max(wait, 1000), 65e3));
    } catch (e) {
      if (e.final) throw e;
      last = e;
      await sleep(2000 * (i + 1));
    }
  }
  throw last;
}

export function createSources({ token, now }) {
  const headers = { Accept: "application/vnd.github+json", ...(token && { Authorization: `Bearer ${token}` }) };
  const search = async (url) => {
    const res = await get(url, headers);
    const { items } = await res.json();
    if (res.headers.get("x-ratelimit-remaining") === "0") {
      await sleep(Math.min(Math.max(Number(res.headers.get("x-ratelimit-reset")) * 1000 - Date.now() + 1000, 0), 65e3));
    }
    return items;
  };
  const day = (n) => new Date(now - n * 86400e3).toISOString().slice(0, 10);

  return {
    fresh: () => search(freshQuery(now)),

    async research() {
      const out = {};
      for (const t of TOPICS) out[t.id] = await search(topicQuery(t, now));
      return out;
    },

    /** 涨星榜的候选：近期活跃的大项目，加上近 90 天的热门新项目，约 3000 个。 */
    async pool() {
      const queries = [
        `stars:>=50000 pushed:>=${day(3)}`,
        `stars:20000..49999 pushed:>=${day(3)}`,
        `stars:10000..19999 pushed:>=${day(3)}`,
        `created:>=${day(90)} stars:>=500`,
      ];
      const byId = new Map();
      await Promise.all(queries.map(async (q) => {
        for (let page = 1; page <= 10; page++) {
          const p = new URLSearchParams({ q, sort: "stars", order: "desc", per_page: "100", page: String(page) });
          const items = await search(`https://api.github.com/search/repositories?${p}`);
          for (const r of items) byId.set(r.id, r);
          if (items.length < 100) break;
        }
      }));
      return [...byId.values()];
    },

    async official() {
      const feeds = [["changelog", "https://blog.github.com/changelog/feed/"], ["blog", "https://blog.github.com/feed/"]];
      const lists = await Promise.all(feeds.map(async ([kind, url]) => parseFeed(await (await get(url)).text(), kind)));
      return lists.flat();
    },
  };
}
