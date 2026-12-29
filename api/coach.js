// Vercel Serverless Function: /api/coach
// Ortam değişkeni (Vercel → Settings → Environment Variables):
//   GROQ_API_KEY = <kendi Groq API anahtarınız (gsk_...)>
// İsteğe bağlı:
//   GROQ_MODEL = llama-3.3-70b-versatile (varsayılan)
// Not: Ortam değişkeni eklendikten veya değiştirildikten sonra projeyi "Redeploy" etmelisiniz.

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Sadece POST isteği desteklenir." });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      fallback: true,
      error: "Merkezi AI servisi henüz yapılandırılmadı (GROQ_API_KEY eksik). Yerel Koç Motoru kullanılacak."
    });
  }

  try {
    let body = {};
    if (typeof req.body === "string") {
      try {
        body = JSON.parse(req.body);
      } catch {
        return res.status(400).json({ error: "Geçersiz JSON gövdesi." });
      }
    } else if (req.body && typeof req.body === "object") {
      body = req.body;
    }

    const { message, context, history } = body;
    const cleanMessage = String(message || "").trim();
    if (!cleanMessage) {
      return res.status(400).json({ error: "Mesaj boş olamaz." });
    }

    const cut = (s, n) => String(s || "").slice(0, n);
    const recent = Array.isArray(history)
      ? history
          .slice(-8)
          .filter(m => m && typeof m.metin === "string" && m.metin.trim())
          .map(m => ({
            role: m.rol === "user" ? "user" : "assistant",
            content: cut(m.metin, 2000)
          }))
      : [];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    let r;
    try {
      r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
          max_tokens: 450,
          temperature: 0.6,
          messages: [
            { role: "system", content: cut(context, 3000) || "Sen samimi ve net cevap veren bir AI YKS eğitim koçusun." },
            ...recent,
            { role: "user", content: cut(cleanMessage, 2000) }
          ]
        })
      });
    } finally {
      clearTimeout(timeoutId);
    }

    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      return res.status(r.status >= 400 && r.status < 600 ? r.status : 502).json({
        fallback: true,
        error: data.error?.message || "Yapay zekâ servisinden yanıt alınamadı."
      });
    }

    const reply = data.choices?.[0]?.message?.content?.trim();
    if (!reply) {
      return res.status(502).json({ fallback: true, error: "Boş yanıt alındı." });
    }

    return res.status(200).json({ reply });
  } catch (e) {
    const isTimeout = e && e.name === "AbortError";
    return res.status(isTimeout ? 504 : 500).json({
      fallback: true,
      error: isTimeout ? "AI servisi zaman aşımına uğradı." : "Sunucu hatası oluştu."
    });
  }
};
