// Vercel Serverless Function: /api/coach
// Ortam değişkeni (Vercel → Settings → Environment Variables):
//   GEMINI_API_KEY = <kendi Google AI Studio API anahtarınız>
// İsteğe bağlı:
//   GEMINI_MODEL = gemini-2.5-flash (varsayılan)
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

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      fallback: true,
      error: "Merkezi AI servisi henüz yapılandırılmadı (GEMINI_API_KEY eksik). Yerel Koç Motoru kullanılacak."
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
    const contents = Array.isArray(history)
      ? history
          .slice(-8)
          .filter(m => m && typeof m.metin === "string" && m.metin.trim())
          .map(m => ({
            role: m.rol === "user" ? "user" : "model",
            parts: [{ text: cut(m.metin, 2000) }]
          }))
      : [];

    contents.push({
      role: "user",
      parts: [{ text: cut(cleanMessage, 2000) }]
    });

    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    let r;
    try {
      r = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: cut(context, 3000) || "Sen samimi ve net cevap veren bir AI YKS eğitim koçusun."
              }
            ]
          },
          contents,
          generationConfig: {
            temperature: 0.6,
            maxOutputTokens: 450
          }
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

    const reply = data.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "")
      .join("")
      .trim();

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
