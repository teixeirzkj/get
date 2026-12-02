// Empacota os arquivos que as funções de api/ leem do disco (o Worker não tem sistema de arquivos):
//   public/config.js, cupons.json e arquivos/* (os guias entregues pelo /api/download).
// Gera cloudflare/files.gen.mjs (fora do git). O wrangler roda este script sozinho antes de
// todo deploy/dev (campo "build" do wrangler.jsonc).
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const arquivos = {};
const add = (rel) => { arquivos[rel] = readFileSync(join(raiz, rel)).toString("base64"); };

add("public/config.js");
add("cupons.json");
for (const nome of readdirSync(join(raiz, "arquivos"))) {
  if (statSync(join(raiz, "arquivos", nome)).isFile()) add(`arquivos/${nome}`);
}

writeFileSync(
  join(raiz, "cloudflare", "files.gen.mjs"),
  "// GERADO por cloudflare/build-files.mjs. Não edite.\nexport default " + JSON.stringify(arquivos) + ";\n",
);
const total = Object.values(arquivos).reduce((s, b) => s + b.length, 0);
console.log(`[build-files] ${Object.keys(arquivos).length} arquivos empacotados (${Math.round(total / 1024)} KB em base64)`);
