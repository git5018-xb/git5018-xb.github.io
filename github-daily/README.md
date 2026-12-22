# GitHub 日报

每天几分钟，看 GitHub 上出了什么新东西：https://git5018-xb.github.io/github-daily/

- `index.html`、`app.js`、`style.css`、`sw.js`：页面。打开时直接向 GitHub 取“本周新项目”和“研究”。
- `core.js`：页面和定时任务共用的规则，研究方向、过滤词、每栏条数都在这里改。
- `scan/`：定时任务，生成 `data.json`（涨星、公告、中文翻译）。由 `.github/workflows/github-daily.yml` 运行。
- `test/`：`npm ci --ignore-scripts && npm test`。

翻译在运行环境里离线完成，使用 [Bergamot](https://github.com/browsermt/bergamot-translator) 引擎和 Mozilla 的 Firefox 翻译模型（MPL-2.0）。字体是 Barlow Condensed（OFL，见 `fonts/OFL.txt`）。
