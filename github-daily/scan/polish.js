// 决定哪些文本要翻译，并修正机器翻译的常见毛病。
import { hasChinese } from "../core.js";

export function needsZh(s) {
  const words = s.replace(/https?:\/\/\S+/g, "").match(/[a-z]{2,}/gi) ?? [];
  return !hasChinese(s) && words.length >= 2;
}

const HAN = "\\p{Script=Han}";
const CLOSE = `${HAN}）”》`;
const FULL = { ",": "，", ":": "：", ";": "；", "?": "？", "!": "！" };

/** [原文里出现, 译文里的错译, 改成]。原文没有这个词时不动，免得改错别的意思。 */
const TERMS = [
  [/\bMIT[\s-]licen/i, /麻省理工学院(授权|许可)/g, "MIT 许可"],
  [/\bMuJoCo\b/i, /穆乔科/g, "MuJoCo"],
  [/\bClaude\b/i, /克劳德|克劳迪/g, "Claude"],
  [/\bpermissive\b/i, /隐性(术语|条款)|宽容(术语|条款)?/g, "宽松条款"],
  [/\bOpus\b/, /[·\s]?奥普斯/g, " Opus"],
  [/\bSonnet\b/, /[·\s]?索内特/g, " Sonnet"],
  [/\bpull requests?\b/i, /[“”]?(推送|拉动|提取)请求[“”]?/g, "拉取请求"],
  [/\bsecret scanning\b/i, /秘密扫描/g, "密钥扫描"],
  [/\brepositor(y|ies)\b/i, /存储库/g, "仓库"],
  [/\bposes?\b/i, /假体|姿势/g, "姿态"],
  [/\b(motion[\s-]capture|mocap)\b/i, /运动捕捉|运动捕获|\bmocap\b/gi, "动作捕捉"],
  [/\bmotion clips?\b/i, /运动夹子/g, "动作片段"],
  [/\bgait\b/i, /\bgait\b/gi, "步态"],
  [/\bmonocular\b/i, /单声道/g, "单目"],
  [/\bplantar\b/i, /元压力|植物压力/g, "足底压力"],
  [/\brunning form\b/i, /(运行|跑步)(表单|形式)/g, "跑姿"],
  [/\brig(s|ged|ging)?\b/i, /钻机/g, "骨骼绑定"],
  [/\b3D bod(y|ies)\b/i, /3D\s?机身/g, "3D人体"],
  [/\blaunchers?\b/i, /发射器/g, "启动器"],
];

/** 编辑距离不超过 max 时返回距离，否则返回 Infinity。 */
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return Infinity;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length] <= max ? row[b.length] : Infinity;
}

/** 模型偶尔把专有名词拼错（DeepSeek → DeepSeok），按原文改回。 */
function fixNames(en, zh) {
  const names = [...new Set(en.match(/[A-Za-z][A-Za-z0-9]{4,}/g) ?? [])];
  const known = new Set(names.map((n) => n.toLowerCase()));
  return zh.replace(/[A-Za-z][A-Za-z0-9]{4,}/g, (word) => {
    if (known.has(word.toLowerCase())) return word;
    const best = names
      .map((n) => [distance(word.toLowerCase(), n.toLowerCase(), n.length >= 10 ? 2 : 1), n])
      .sort((a, b) => a[0] - b[0])[0];
    return best && best[0] !== Infinity ? best[1] : word;
  });
}

/** 返回可以显示的译文；译坏了返回 null，界面会改显示英文。 */
export function polishZh(en, zh) {
  if (!zh || zh === en || zh.includes("\uFFFD") || !hasChinese(zh)) return null;
  let s = zh
    .replace(new RegExp(`([${HAN}])\\s*\\(([^()]*)\\)`, "gu"), "$1（$2）")
    .replace(new RegExp(`([${CLOSE}])\\s*([,:;?!])\\s*`, "gu"), (_, c, p) => c + FULL[p])
    .replace(new RegExp(`([,:;])\\s*(?=${HAN})`, "gu"), (_, p) => FULL[p])
    .replace(/([。，：；？！、])\s+/g, "$1");
  if (/\bagents?\b/i.test(en) && !/\bprox(y|ies)\b/i.test(en)) s = s.replace(/代理(公司|商|人|程序)?/g, "智能体");
  for (const [inEn, wrong, right] of TERMS) if (inEn.test(en)) s = s.replace(wrong, right);
  s = s.replace(/人工智能智能体/g, " AI 智能体");
  return fixNames(en, s).replace(/ {2,}/g, " ").trim();
}
