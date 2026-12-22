// 涨星榜：保存每次扫描的星数快照，和约 24 小时前的那份比较。
import { isSpam, toItem } from "../core.js";

const H = 3600e3;
const KEEP_H = 50;
const MIN_H = 12;
const MAX_H = 48;
const MAX_ITEMS = 25;

const ageH = (snap, now) => (now - new Date(snap.at)) / H;

export function addSnapshot(snaps, now, stars) {
  return [...snaps.filter((s) => ageH(s, now) <= KEEP_H), { at: now.toISOString(), stars }];
}

export function pickBase(snaps, now) {
  const off = (s) => Math.abs(ageH(s, now) - 24);
  return snaps
    .filter((s) => ageH(s, now) >= MIN_H && ageH(s, now) <= MAX_H)
    .sort((a, b) => off(a) - off(b))[0] ?? null;
}

export function rising(raws, base, now) {
  if (!base) return null;
  const items = [];
  for (const r of raws) {
    const before = base.stars[r.id] ?? (r.created_at > base.at ? 0 : null);
    if (before === null || r.stargazers_count <= before || r.fork || r.archived || isSpam(r)) continue;
    items.push({ ...toItem(r), gained: r.stargazers_count - before });
  }
  items.sort((a, b) => b.gained - a.gained);
  return { hours: Math.round(ageH(base, now)), items: items.slice(0, MAX_ITEMS) };
}
