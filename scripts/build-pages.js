const fs = require('fs');
const path = require('path');

const { version } = require('../package.json');

const outDir = 'dist';
const outFile = path.join(outDir, `viewer-${version}.html`);

const templates = JSON.parse(fs.readFileSync('build/templates.json', 'utf8'));
const script = fs.readFileSync('build/viewer.bundle.txt', 'utf8')
  .replace(/<\/script/gi, '<\\/script');

// pure.js の render と同じ置換（関数形式なので $& などは解釈されない）
const render = (tpl, vars) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
// CSS は JS で後から入れず、<head> に埋め込む（適用前の描画を防ぐ）。順序は viewer → pickr
const style = ['build/viewer.min.css', 'build/classic.min.css']
  .map(f => fs.readFileSync(f, 'utf8'))
  .join('');
const viewerHtml = render(templates.viewer, { style, script });

// 栞一覧ページ（viewer から固定の名前でリンクするので、バージョンは付けない）
const bookmarksHtml = render(templates.bookmarks, {
  style: fs.readFileSync('build/bookmarks.min.css', 'utf8'),
  script: fs.readFileSync('build/bookmarks.bundle.txt', 'utf8').replace(/<\/script/gi, '<\\/script'),
});

fs.mkdirSync(outDir, { recursive: true });
// 古いバージョンのビューアは残さない。404 で最新バージョンへ案内するため
for (const f of fs.readdirSync(outDir)) {
  if (/^viewer(-.+)?\.html$/.test(f)) fs.rmSync(path.join(outDir, f));
}
fs.writeFileSync(outFile, viewerHtml);
fs.writeFileSync(path.join(outDir, 'bookmarks.html'), bookmarksHtml);
