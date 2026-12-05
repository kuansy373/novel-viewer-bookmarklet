const fs = require('fs');
const path = require('path');

const outFile = 'dist/novel-window.html';

const templates = JSON.parse(fs.readFileSync('build/templates.json', 'utf8'));
const script = fs.readFileSync('build/novel-window.bundle.txt', 'utf8')
  .replace(/<\/script/gi, '<\\/script');

// shared.js の render と同じ置換（関数形式なので $& などは解釈されない）
const html = templates.novelWindow.replace(/\{\{(\w+)\}\}/g, (_, k) => ({ script })[k] ?? '');

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);
