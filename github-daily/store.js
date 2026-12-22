// 存在本机浏览器里的东西：收藏，和上次直接从 GitHub 取到的列表。
const SAVED = "github-daily:saved";
const LIVE = "github-daily:live";

export function createStore(storage) {
  const read = (key) => {
    try { return JSON.parse(storage.getItem(key)); } catch { return null; }
  };
  const write = (key, value) => {
    try { storage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  };
  const saved = () => {
    const list = read(SAVED);
    return Array.isArray(list) ? list.filter((x) => x?.id != null) : [];
  };

  return {
    saved,
    has: (item) => saved().some((x) => x.id === item.id),
    /** 返回现在是否已收藏；存不进去时返回 null。 */
    toggle(item) {
      const list = saved();
      const rest = list.filter((x) => x.id !== item.id);
      const adding = rest.length === list.length;
      return write(SAVED, adding ? [item, ...rest] : rest) ? adding : null;
    },
    live: () => read(LIVE),
    setLive: (value) => write(LIVE, value),
  };
}
