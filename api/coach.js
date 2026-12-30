// Vercel Serverless Function: /api/coach
// Ortam değişkeni (Vercel → Settings → Environment Variables):
//   GROQ_API_KEY = <kendi Groq API anahtarınız (gsk_...)>
// Not: Erişime açık olan ilk sohbet modelini otomatik bulup kullanır.

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Sadece POST isteği desteklenir." });

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      fallback: true,
      error: "GROQ_API_KEY eksik."
    });
  }

  try {
    let body = {};
    if (typeof req.body === "string") {
      try { body = JSON.parse(req.body); } catch { return res.status(400).json({ error: "Geçersiz JSON." }); }
    } else if (req.body && typeof req.body === "object") {
      body = req.body;
    }

    const { message, context, history } = body;
    const cleanMessage = String(message || "").trim();
    if (!cleanMessage) return res.status(400).json({ error: "Mesaj boş olamaz." });

    // 1. Groq'taki kullanılabilir modelleri çek
    const modelsRes = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    const modelsData = await modelsRes.json().catch(() => ({}));
    const rawList = Array.isArray(modelsData.data) ? modelsData.data.map(m => m.id) : [];

    // Ses/görsel/guard modellerini ele, bilinen sorunlu modelleri sona bırak
    const candidates = rawList.filter(
      id => id && !/whisper|tts|audio|guard|embed|playai|orpheus/i.test(id)
    );

    if (candidates.length === 0) {
      return res.status(502).json({
        fallback: true,
        error: "Groq hesabında kullanılabilir sohbet modeli bulunamadı."
      });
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

    const messages = [
      {
        role: "system",
        content: cut(context, 3000) || "Sen samimi ve net cevap veren bir AI YKS eğitim koçusun."
      },
      ...recent,
      { role: "user", content: cut(cleanMessage, 2000) }
    ];

    // 2. Çalışan ilk modeli bulana kadar sırayla dene
    let lastError = "Hiçbir modelden yanıt alınamadı.";
    for (const model of candidates) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);

      try {
        const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            max_tokens: 450,
            temperature: 0.6,
            messages
          })
        });

        const data = await r.json().catch(() => ({}));
        if (r.ok) {
          const reply = data.choices?.[0]?.message?.content?.trim();
          if (reply) {
            return res.status(200).json({ reply, model });
          }
        } else {
          lastError = `${model}: ${data.error?.message || r.status}`;
        }
      } catch (err) {
        lastError = `${model}: ${err.name === "AbortError" ? "Zaman aşımı" : err.message}`;
      } finally {
        clearTimeout(timeoutId);
      }
    }

    return res.status(502).json({
      fallback: true,
      error: `Denendi ancak çalışan model bulunamadı. Son hata: ${lastError}`,
      tried: candidates
    });
  } catch (e) {
    return res.status(500).json({
      fallback: true,
      error: "Sunucu hatası oluştu: " + e.message
    });
  }
};
