// Substitui o módulo "fs" no Worker (alias no wrangler.jsonc). Só leitura, e só dos arquivos
// empacotados por cloudflare/build-files.mjs: public/config.js, cupons.json e arquivos/*.
// Cobre exatamente o que api/ usa: readFileSync, readdirSync, statSync, existsSync e createReadStream.
import arquivos from "./files.gen.mjs";

const cache = new Map();
const chaves = Object.keys(arquivos);

// process.cwd() no Worker é "/" ou "/bundle": casa o caminho pelo final ("…/public/config.js")
function chave(caminho) {
  const p = String(caminho).replace(/\\/g, "/").replace(/\/+$/, "");
  return chaves.find((k) => p === k || p.endsWith("/" + k)) ?? null;
}
function pasta(caminho) {
  const p = String(caminho).replace(/\\/g, "/").replace(/\/+$/, "");
  const dirs = new Set(chaves.filter((k) => k.includes("/")).map((k) => k.slice(0, k.lastIndexOf("/"))));
  return [...dirs].find((d) => p === d || p.endsWith("/" + d)) ?? null;
}
function enoent(caminho) {
  return Object.assign(new Error(`ENOENT: no such file or directory, open '${caminho}'`), { code: "ENOENT", errno: -2 });
}
function bytes(k) {
  if (!cache.has(k)) cache.set(k, Buffer.from(arquivos[k], "base64"));
  return cache.get(k);
}

export function readFileSync(caminho, opcoes) {
  const k = chave(caminho);
  if (!k) throw enoent(caminho);
  const enc = typeof opcoes === "string" ? opcoes : opcoes?.encoding;
  return enc ? bytes(k).toString(enc) : Buffer.from(bytes(k));
}
export function readdirSync(caminho) {
  const d = pasta(caminho);
  if (!d) throw enoent(caminho);
  return chaves.filter((k) => k.startsWith(d + "/") && !k.slice(d.length + 1).includes("/")).map((k) => k.slice(d.length + 1));
}
export function existsSync(caminho) {
  return !!(chave(caminho) || pasta(caminho));
}
export function statSync(caminho) {
  const k = chave(caminho);
  if (k) return { size: bytes(k).length, isFile: () => true, isDirectory: () => false };
  if (pasta(caminho)) return { size: 0, isFile: () => false, isDirectory: () => true };
  throw enoent(caminho);
}
// Só o uso de api/download.js: fs.createReadStream(caminho).pipe(res)
export function createReadStream(caminho) {
  const k = chave(caminho);
  return {
    pipe(res) {
      if (!k) { res.statusCode = 404; res.end(); return res; }
      res.end(bytes(k));
      return res;
    },
  };
}

export default { readFileSync, readdirSync, existsSync, statSync, createReadStream };
