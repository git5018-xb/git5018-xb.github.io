#!/usr/bin/env node
// 定时任务排得很密，这里判断离上次检查够不够久。用法：node scan-due.mjs radar-updates.json
import { appendFileSync, readFileSync } from "node:fs";
import { isDue } from "./scan-common.mjs";

let updatedAt;
try {
  updatedAt = JSON.parse(readFileSync(process.argv[2], "utf8")).updatedAt;
} catch {
  // 没有旧结果，直接检查
}
const due = isDue(updatedAt, new Date());
console.log(due ? "该检查了" : `上次检查 ${updatedAt}，跳过`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${due}\n`);
