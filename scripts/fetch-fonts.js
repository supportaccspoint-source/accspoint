
const fs = require('fs');
const path = require('path');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
(async () => {
  const url = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap';
  const css = await (await fetch(url, { headers: { 'User-Agent': UA } })).text();
  const blocks = css.split('/*').slice(1).map(b => '/*' + b);
  let out = '';
  const seen = new Set();
  for (const b of blocks) {
    const subset = b.slice(2, b.indexOf('*/')).trim();
    if (subset !== 'latin') continue;
    const fam = /font-family: '([^']+)'/.exec(b)[1];
    const weight = /font-weight: (\d+)/.exec(b)[1];
    const src = /url\((https:[^)]+)\)/.exec(b)[1];
    const range = /unicode-range: ([^;]+);/.exec(b);
    const fname = fam.replace(/\s+/g, '') + '-' + weight + '.woff2';
    const dest = path.join('public', 'fonts', fname);
    if (!seen.has(fname)) {
      seen.add(fname);
      const buf = Buffer.from(await (await fetch(src, { headers: { 'User-Agent': UA } })).arrayBuffer());
      fs.writeFileSync(dest, buf);
      console.log('saved', fname, buf.length, buf.slice(0,4).toString());
    }
    out += "@font-face{font-family:'" + fam + "';font-style:normal;font-weight:" + weight + ";font-display:swap;src:url('/fonts/" + fname + "') format('woff2');" + (range ? 'unicode-range:' + range[1] + ';' : '') + "}\n";
  }
  fs.writeFileSync(path.join('public', 'css', 'fonts.css'), out);
  console.log('done', seen.size);
})();
