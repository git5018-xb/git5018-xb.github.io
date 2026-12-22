// 浏览器和定时任务共用的纯函数。不碰 DOM，也不碰文件。

const API = "https://api.github.com/search/repositories";
const DAY = 86400e3;
const FRESH_MAX = 25;
const PER_TOPIC = 15;
const PER_OWNER = 2;
const DESC_MAX = 300;

/** 研究方向。小方向的项目普遍星数低，门槛也放低。 */
export const TOPICS = [
  { id: "biomechanics", name: "生物力学", topic: "biomechanics", minStars: 3 },
  { id: "pose", name: "姿态估计", topic: "pose-estimation", minStars: 20 },
  { id: "mocap", name: "动作捕捉", topic: "motion-capture", minStars: 10 },
  { id: "gait", name: "步态", topic: "gait-analysis", minStars: 3 },
  { id: "sports", name: "运动数据", topic: "sports-analytics", minStars: 20 },
];

const daysAgo = (now, n) => new Date(now.getTime() - n * DAY).toISOString().slice(0, 10);

function searchUrl(q, sort, perPage) {
  const u = new URL(API);
  u.search = new URLSearchParams({ q, sort, order: "desc", per_page: String(perPage) });
  return u.href;
}

export const freshQuery = (now) => searchUrl(`created:>=${daysAgo(now, 7)}`, "stars", 60);

export const topicQuery = ({ topic, minStars }, now) =>
  searchUrl(`topic:${topic} stars:>=${minStars} pushed:>=${daysAgo(now, 30)}`, "updated", 50);

export function clip(text, max = DESC_MAX) {
  const s = (text ?? "").replace(/\s+/g, " ").trim();
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + "…";
}

export function toItem(r) {
  return {
    id: r.id,
    name: r.name,
    owner: r.owner.login,
    url: r.html_url,
    desc: clip(r.description),
    zh: null,
    lang: r.language ?? "",
    stars: r.stargazers_count,
    created: r.created_at,
    pushed: r.pushed_at,
  };
}

const SPAM = [
  // 成人内容
  /\b(nsfw|nudity|nudify|undress|hentai|porn\w*|futa\w*|waifus?|(ai|anime)[\s-]girlfriends?|uncensored)\b|(^|\D)18\+/i,
  // 引流
  /中转站(推荐|排行)|代充/,
  // 博彩
  /\b(betting|gambling|casinos?|sportsbook)\b|博彩|赌博|彩票|[赛賽][马馬]/i,
  // 盗版与作弊
  /\b(cracked|keygen|activators?|aimbot|crack(?![\s-]*(detect|segment|propagat|growth|tip)))\b|自动刷|外挂/i,
];

export function isSpam(r) {
  const text = [r.name, r.description ?? "", ...(r.topics ?? [])].join(" ");
  return SPAM.some((re) => re.test(text));
}

const keep = (r) => !r.fork && !r.archived && !isSpam(r);

export function pickFresh(raws) {
  return raws.filter(keep)
    .sort((a, b) => b.stargazers_count - a.stargazers_count)
    .slice(0, FRESH_MAX).map(toItem);
}

/** @param {Record<string, object[]>} byTopic 方向 id → 搜索结果 */
export function pickResearch(byTopic) {
  const newest = (a, b) => b.pushed_at.localeCompare(a.pushed_at);
  const seen = new Map();
  const perOwner = new Map();
  for (const [field, raws] of Object.entries(byTopic)) {
    let left = PER_TOPIC;
    for (const r of raws.filter(keep).sort(newest)) {
      if (left === 0) break;
      const known = seen.get(r.id);
      if (known) known.fields.push(field);
      else {
        const n = perOwner.get(r.owner.login) ?? 0;
        if (n >= PER_OWNER) continue;
        perOwner.set(r.owner.login, n + 1);
        seen.set(r.id, { ...toItem(r), fields: [field] });
      }
      left--;
    }
  }
  return [...seen.values()].sort((a, b) => b.pushed.localeCompare(a.pushed));
}

/** 从一份 data.json 里收集“英文原文 → 译文”。 */
export function knownZh(data) {
  const map = new Map();
  const add = (en, zh) => { if (en && zh) map.set(en, zh); };
  for (const it of [...(data?.fresh ?? []), ...(data?.rising?.items ?? []), ...(data?.research ?? [])]) add(it.desc, it.zh);
  for (const it of data?.official ?? []) { add(it.title, it.titleZh); add(it.desc, it.zh); }
  return map;
}

export function carryZh(items, known) {
  for (const it of items) it.zh ??= known.get(it.desc) ?? null;
  return items;
}

const HOSTS = new Set(["github.com", "github.blog", "blog.github.com"]);

export function safeUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && HOSTS.has(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

export function fmtStars(n) {
  if (n < 10000) return n.toLocaleString("en-US");
  const wan = n / 10000;
  return (wan < 10 ? wan.toFixed(1) : String(Math.round(wan))) + "万";
}

export function fmtAgo(iso, now) {
  const ms = now - new Date(iso);
  if (Number.isNaN(ms)) return "";
  if (ms < 60e3) return "刚刚";
  if (ms < 3600e3) return `${Math.floor(ms / 60e3)} 分钟前`;
  if (ms < DAY) return `${Math.floor(ms / 3600e3)} 小时前`;
  return `${Math.floor(ms / DAY)} 天前`;
}

export const hasChinese = (s) => /\p{Script=Han}/u.test(s);
