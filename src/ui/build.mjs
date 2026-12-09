import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const output = process.argv[2];
if (!output) throw new Error('用法：node src/ui/build.mjs <输出目录>');

const root = new URL('../../', import.meta.url);
const ui = join(output, 'src', 'ui');
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const sha = process.env.GITHUB_SHA;
const build = sha ? `v${version} · ${sha.slice(0, 7)}` : `v${version} · 本地预览`;
const html = (await readFile(new URL('index.html', import.meta.url), 'utf8'))
  .replace('content="本地预览"', `content="${build}"`);

await mkdir(ui, { recursive: true });
await Promise.all([
  cp(new URL('src/core/', root), join(output, 'src', 'core'), { recursive: true }),
  cp(new URL('src/reference/', root), join(output, 'src', 'reference'), { recursive: true }),
  cp(new URL('cases/', root), join(output, 'cases'), { recursive: true }),
  ...['style.css', 'app.js', 'simulation.js'].map((file) =>
    copyFile(new URL(file, import.meta.url), join(ui, file))),
  writeFile(join(ui, 'index.html'), html),
  writeFile(join(output, 'index.html'), html.replace('<head>', '<head>\n    <base href="./src/ui/">')),
]);
