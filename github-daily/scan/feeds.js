// GitHub 官方公告和博客的 RSS。
import { clip, safeUrl } from "../core.js";

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function plain(s = "") {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<p>The post [\s\S]*?<\/p>/, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? m;
      return String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    })
    .replace(/\s+/g, " ").trim();
}

export function parseFeed(xml, kind) {
  if (!/<rss[\s>]/.test(xml)) throw new Error(`${kind}：返回的不是 RSS`);
  const out = [];
  for (const [, body] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = body.replace(/<content:encoded>[\s\S]*?<\/content:encoded>/, "");
    const tag = (name) => item.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1];
    const url = safeUrl(plain(tag("link")));
    const date = new Date(plain(tag("pubDate")));
    const title = clip(plain(tag("title")));
    if (!url || !title || Number.isNaN(date.getTime())) continue;
    out.push({ id: url, kind, title, titleZh: null, desc: clip(plain(tag("description"))), zh: null, url, date: date.toISOString() });
  }
  return out;
}
