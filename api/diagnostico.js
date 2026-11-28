// POST /api/diagnostico → (admin) mostra a situação da conta na PagueZy e a resposta dela
// a uma criação de Pix de teste de R$ 2,00 (mínimo da PagueZy; fica pendente e expira). body: { senha }
const { paguezy, lerCobranca, objetoPagamento, senhaAdminOk } = require("./_lib");

const tentar = async (fn) => {
  try { return { ok: true, resposta: await fn() }; }
  catch (e) { return { ok: false, http: e.status || null, mensagem: e.message }; }
};

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ erro: "Método não permitido" }); }
  try {
    if (!senhaAdminOk((req.body || {}).senha)) return res.status(401).json({ erro: "Senha incorreta." });

    const chaves = {
      PAGUEZY_API_KEY: process.env.PAGUEZY_API_KEY ? process.env.PAGUEZY_API_KEY.slice(0, 8) + "…" : "FALTANDO",
      PAGUEZY_API_SECRET: process.env.PAGUEZY_API_SECRET ? "configurado" : "FALTANDO",
    };
    // sem dados pessoais (CPF/CNPJ, e-mail, telefone): só nome, status e o formato da resposta
    const conta = await tentar(async () => {
      const c = await paguezy("GET", "/company");
      const o = objetoPagamento(c);
      return { nome: o.name || null, status: o.status || null, formato: Object.keys(c) };
    });
    const criacao = await tentar(async () => {
      const d = await paguezy("POST", "/payments", { amount: 200, payment_method: "pix", external_reference: "diagnostico" });
      const lido = lerCobranca(d);
      return { lido: { id: lido.pid || null, copiaECola: lido.copiaECola ? lido.copiaECola.slice(0, 20) + "…" : null, url: lido.url || null }, bruto: d };
    });
    return res.status(200).json({ chaves, conta, criacao });
  } catch (e) {
    console.error("[diagnostico]", e.message);
    return res.status(500).json({ erro: e.message });
  }
};
