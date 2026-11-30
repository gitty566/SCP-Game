/**
 * Builds the browser client.
 *   dist/index.html            standalone single file (open it directly in a browser)
 *   dist/artifact/page.html    page body for hosted publishing, with game.js beside it
 */
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const result = await build({
  entryPoints: ['src/ui/web/main.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  write: false,
  legalComments: 'none',
});
const js = result.outputFiles[0].text;
const css = readFileSync('src/ui/web/style.css', 'utf8');
const body = readFileSync('src/ui/web/body.html', 'utf8');
const fonts = 'https://fonts.googleapis.com/css2?family=Big+Shoulders+Stencil+Display:wght@600;800&family=IBM+Plex+Mono:wght@400;600&family=IBM+Plex+Sans+Condensed:wght@400;600&display=swap';
const head = `<title>Omniversal Foundation</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="description" content="An SCP Foundation sandbox RPG: contain anomalies, walk the Ways, climb to Overwatch, end the world and play on.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${fonts}">
<style>
${css}</style>`;
const safeJs = js.replace(/<\/script/gi, '<\\/script');

mkdirSync('dist/artifact', { recursive: true });
writeFileSync('dist/index.html', `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${head}
</head>
<body>
${body}
<script>${safeJs}</script>
</body>
</html>
`);
writeFileSync('dist/artifact/page.html', `${head}
${body}
<script src="game.js"></script>
`);
writeFileSync('dist/artifact/game.js', js);
console.log(`dist/index.html ${(readFileSync('dist/index.html').length / 1024).toFixed(0)} KB; game.js ${(js.length / 1024).toFixed(0)} KB`);
