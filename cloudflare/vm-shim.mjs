// Substitui o módulo "vm" no Worker (alias no wrangler.jsonc). O Workers proíbe eval/new Function,
// então vm.runInNewContext não existe. O único uso é api/_lib.js lendo public/config.js, cujo
// conteúdo é window.LOJA = /*DADOS*/{...JSON...}/*FIM*/ (mesma marca que o /api/loja usa).
const MARCA = /window\.LOJA = \/\*DADOS\*\/([\s\S]*)\/\*FIM\*\//;

export function runInNewContext(src, ctx = {}) {
  const m = MARCA.exec(String(src));
  if (!m) throw new Error("config.js fora do formato esperado (marcas /*DADOS*/ e /*FIM*/)");
  ctx.window = ctx.window || {};
  ctx.window.LOJA = JSON.parse(m[1]);
  return ctx.window.LOJA;
}

export default { runInNewContext };
