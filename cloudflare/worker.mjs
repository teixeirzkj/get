// Worker da Cloudflare que faz o papel da Vercel neste projeto:
// - public/ vai como static assets (com URLs limpas: /admin → admin.html, /pedido → pedido.html);
// - /api/<nome> roda a função original de api/ (formato Node/Vercel (req, res)) sem mudar o código dela;
// - aplica os headers do vercel.json (X-Robots-Tag: noindex em /admin).
import vercel from "../vercel.json";
import cupom from "../api/cupom.js";
import cupons from "../api/cupons.js";
import download from "../api/download.js";
import loja from "../api/loja.js";
import pagamento from "../api/pagamento.js";
import personalizado from "../api/personalizado.js";

const API = { cupom, cupons, download, loja, pagamento, personalizado };
const MAX_BODY_BYTES = 4.5 * 1024 * 1024; // limite de body das funções da Vercel

const HEADER_RULES = (vercel.headers ?? []).map((rule) => ({
  re: new RegExp(`^${rule.source.replace(/\(\.\*\)/g, "(.*)").replace(/:\w+\*/g, ".*")}$`),
  headers: rule.headers,
}));

function withHeaders(response, pathname) {
  const regras = HEADER_RULES.filter((r) => r.re.test(pathname));
  if (!regras.length) return response;
  const out = new Response(response.body, response);
  for (const r of regras) for (const { key, value } of r.headers) out.headers.set(key, value);
  return out;
}

// process.env.X como na Vercel (secrets/vars do Worker)
function carregarEnv(env) {
  for (const [k, v] of Object.entries(env)) if (typeof v === "string") process.env[k] = v;
}

// req.body como o helper da Vercel: JSON / form-urlencoded viram objeto, o resto vira texto
function parseBody(texto, tipo) {
  if (!texto) return undefined;
  const t = String(tipo || "").toLowerCase();
  if (t.includes("application/json")) {
    try { return JSON.parse(texto); } catch { throw Object.assign(new Error("Invalid JSON"), { statusCode: 400 }); }
  }
  if (t.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(texto));
  return texto;
}

function nodeRequest(request, url, texto) {
  const headers = {};
  for (const [k, v] of request.headers) headers[k.toLowerCase()] = v;
  const ip = request.headers.get("cf-connecting-ip") ?? "";
  if (ip) headers["x-forwarded-for"] = ip;
  headers["x-forwarded-host"] = url.host;
  headers["x-forwarded-proto"] = url.protocol.replace(":", "");
  let body, lido = false;
  return {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    query: Object.fromEntries(url.searchParams),
    get body() {
      if (!lido) { lido = true; body = parseBody(texto, headers["content-type"]); }
      return body;
    },
    cookies: Object.fromEntries((headers.cookie || "").split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf("="); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; })),
    socket: { remoteAddress: ip },
    on() { return this; },
  };
}

// res no formato Node + helpers da Vercel (status/json/send). As funções daqui não fazem streaming.
function nodeResponse() {
  const partes = [];
  let resolver;
  const fim = new Promise((r) => { resolver = r; });
  const res = {
    statusCode: 200,
    headers: new Headers(),
    headersSent: false,
    writableEnded: false,
    fim,
    setHeader(k, v) { this.headers.set(k, Array.isArray(v) ? v.join(", ") : String(v)); return this; },
    getHeader(k) { return this.headers.get(k) ?? undefined; },
    removeHeader(k) { this.headers.delete(k); },
    writeHead(status, h) { this.statusCode = status; if (h) for (const [k, v] of Object.entries(h)) this.setHeader(k, v); return this; },
    write(chunk) {
      if (this.writableEnded) return false;
      this.headersSent = true;
      partes.push(typeof chunk === "string" ? new TextEncoder().encode(chunk) : new Uint8Array(chunk.buffer ?? chunk, chunk.byteOffset ?? 0, chunk.byteLength ?? chunk.length));
      return true;
    },
    end(chunk) {
      if (this.writableEnded) return this;
      if (chunk != null && chunk !== "") this.write(chunk);
      this.writableEnded = true;
      this.headersSent = true;
      resolver();
      return this;
    },
    status(code) { this.statusCode = code; return this; },
    json(obj) {
      if (!this.headers.has("content-type")) this.setHeader("Content-Type", "application/json; charset=utf-8");
      return this.end(JSON.stringify(obj));
    },
    send(b) {
      if (b !== null && typeof b === "object" && !(b instanceof Uint8Array)) return this.json(b);
      if (!this.headers.has("content-type")) this.setHeader("Content-Type", typeof b === "string" ? "text/html; charset=utf-8" : "application/octet-stream");
      return this.end(b);
    },
    on() { return this; },
    once() { return this; },
    corpo() {
      const total = partes.reduce((s, p) => s + p.length, 0);
      const out = new Uint8Array(total);
      let o = 0;
      for (const p of partes) { out.set(p, o); o += p.length; }
      return out;
    },
  };
  return res;
}

async function runApi(handler, request, url) {
  let texto;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > MAX_BODY_BYTES) return new Response("Request Entity Too Large", { status: 413 });
    texto = new TextDecoder().decode(buf);
  }
  const req = nodeRequest(request, url, texto);
  const res = nodeResponse();
  try {
    await Promise.race([Promise.resolve(handler(req, res)).then(() => res.fim), res.fim]);
  } catch (err) {
    console.error("Erro inesperado:", err?.name, err?.message);
    if (!res.writableEnded) {
      const status = err?.statusCode === 400 ? 400 : 500;
      res.statusCode = status;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(status === 400 ? "Invalid JSON" : "A server error has occurred");
    }
  }
  const semCorpo = request.method === "HEAD" || res.statusCode === 204 || res.statusCode === 304;
  return new Response(semCorpo ? null : res.corpo(), { status: res.statusCode, headers: res.headers });
}

export default {
  async fetch(request, env) {
    carregarEnv(env);
    const url = new URL(request.url);
    const { pathname } = url;

    const m = pathname.match(/^\/api\/([A-Za-z0-9-]+)(?:\.js)?\/?$/);
    if (m) {
      const handler = Object.hasOwn(API, m[1]) ? API[m[1]] : null;
      if (!handler) return withHeaders(new Response("The page could not be found\n\nNOT_FOUND\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } }), pathname);
      return withHeaders(await runApi(handler, request, url), pathname);
    }

    return withHeaders(await env.ASSETS.fetch(request), pathname);
  },
};
