// POST /api/diagnostico → (admin) mostra a situação da conta na PagueZy e a resposta dela
// a uma criação de Pix de teste (1 centavo, para não gerar cobrança de verdade). body: { senha }
const { paguezy, senhaAdminOk } = require("./_lib");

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
    const conta = await tentar(async () => {
      const c = await paguezy("GET", "/company");
      return { nome: c.name, status: c.status };
    });
    const criacao = await tentar(async () => {
      const d = await paguezy("POST", "/payments", { amount: 1, payment_method: "pix", external_reference: "diagnostico" });
      return { id: d.id || d.transaction_id || null, status: d.status || null, temPix: !!(d.pix_copy_paste || d.payment_url) };
    });
    return res.status(200).json({ chaves, conta, criacao });
  } catch (e) {
    console.error("[diagnostico]", e.message);
    return res.status(500).json({ erro: e.message });
  }
};
