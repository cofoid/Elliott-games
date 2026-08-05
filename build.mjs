/**
 * Bundles src/shell.html + src/three.module.min.js + src/game.js into a single
 * self-contained index.html that plays offline by double-clicking it.
 *
 *   node build.mjs
 *
 * The three.js build is an ES module whose only export statement maps mangled
 * internal names onto the public API. We rewrite that statement into a plain
 * `const THREE = {...}` object so the game code can live in the same inline
 * module script without any imports (and therefore without a web server).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), 'utf8');

function inlineThree(src) {
  const m = src.match(/export\s*\{([\s\S]*)\};?\s*$/);
  if (!m) throw new Error('could not find the export statement in three.module.min.js');
  const pairs = m[1].split(',').map((entry) => {
    const parts = entry.trim().split(/\s+as\s+/);
    const local = parts[0].trim();
    const exported = (parts[1] || parts[0]).trim();
    if (exported === 'default') throw new Error('unexpected default export');
    return `${JSON.stringify(exported)}:${local}`;
  });
  return `${src.slice(0, m.index)}\nconst THREE = Object.freeze({${pairs.join(',')}});\n`;
}

const three = inlineThree(read('src/three.module.min.js'));
const game = read('src/game.js');
const shell = read('src/shell.html');

// An inline module script cannot contain "</script" or HTML-style comments.
for (const [name, code] of [['three.js', three], ['game.js', game]]) {
  for (const bad of ['</script', '<!--', '-->']) {
    if (code.includes(bad)) throw new Error(`${name} contains ${bad}, which breaks inlining`);
  }
}

// The game runs inside its own scope: three.js is minified, so its top-level
// names (`$`, `wi`, …) would otherwise collide with ours in the same module.
const html = shell
  .replace('/*__THREE_JS__*/', () => three)
  .replace('/*__GAME_JS__*/', () => `(() => {\n${game}\n})();`);

writeFileSync(join(here, 'index.html'), html);
const kb = (html.length / 1024).toFixed(0);
console.log(`built index.html (${kb} KB)`);
