// Loads a copy of a mod's main.js with stand-ins for Herdr (globalThis.H), so tests can call its methods.
import { readFileSync, writeFileSync } from "node:fs";
export async function load(dir) {
  const names = new Set();
  const src = readFileSync(`${dir}/main.js`, "utf8").replace(/^import \{([^}]*)\} from "(gpui-kit|gpui-base|herdr)";$/gm,
    (_m, list) => { list.split(",").forEach((n) => names.add(n.trim())); return ""; });
  writeFileSync(`${dir}/main.test.mjs`, `const { ${[...names].filter(Boolean).join(", ")} } = globalThis.H;\n${src}`);
  writeFileSync(`${dir}/package.json`, '{"type":"module"}');
  return (await import(`${dir}/main.test.mjs`)).default;
}
let fails = 0;
export const is = (what, want, got) => {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  if (!ok) fails++;
  console.log(ok ? `ok   ${what}` : `FAIL ${what}\n  want: ${JSON.stringify(want)}\n  got:  ${JSON.stringify(got)}`);
};
export const done = () => process.exit(fails ? 1 : 0);
