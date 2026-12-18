// Release builds ship a copy of src/ without its comments: node tools/strip.mjs
// writes it to dist/ (npm run build does this first, then builds from dist/).
// The code is only squeezed (whitespace), never renamed or reordered, so the
// pages' shared globals (GadseRig, GadseIntro, ...) work as before.
import { transform } from "esbuild";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const from = join(root, "src"), to = join(root, "dist");

const markup = (text) => text.replace(/<!--[\s\S]*?-->\s*/g, "");
// (squeezed, esbuild keeps no comments but legal ones: /*! ... */, @license; there are none)
// (and the markup comments in the svg it writes out in strings)
const js = async (code) => markup((await transform(code, { loader: "js", legalComments: "none", minifyWhitespace: true })).code);
const css = async (code) => (await transform(code, { loader: "css", legalComments: "none", minifyWhitespace: true })).code;

async function html(text) {
  const parts = [];
  // inline scripts and styles (scripts with a src have nothing inside)
  const re = /(<script\b[^>]*>)([\s\S]*?)(<\/script>)|(<style\b[^>]*>)([\s\S]*?)(<\/style>)/g;
  let last = 0;
  for (let m; (m = re.exec(text)); ) {
    parts.push(markup(text.slice(last, m.index)));
    if (m[1]) parts.push(m[1], m[2].trim() ? await js(m[2]) : m[2], m[3]);
    else parts.push(m[4], await css(m[5]), m[6]);
    last = re.lastIndex;
  }
  parts.push(markup(text.slice(last)));
  return parts.join("");
}

const strip = { ".js": js, ".css": css, ".html": html, ".svg": markup };

await rm(to, { recursive: true, force: true });
await mkdir(to);
let before = 0, after = 0;
for (const name of await readdir(from)) {
  const text = await readFile(join(from, name), "utf8");
  const out = strip[extname(name)] ? await strip[extname(name)](text) : text;
  await writeFile(join(to, name), out);
  before += Buffer.byteLength(text);
  after += Buffer.byteLength(out);
}
console.log(`dist/: ${(before / 1024).toFixed(0)} KB of src/ shipped as ${(after / 1024).toFixed(0)} KB, without comments`);
