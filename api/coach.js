module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Sadece POST desteklenir." });
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: "OPENAI_API_KEY tanımlı değil." });
  try {
    const { message, context, history } = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    if (!message) return res.status(400).json({ error: "Mesaj boş." });
    const cut = (s, n) => String(s || "").slice(0, n);
    const recent = Array.isArray(history)
      ? history.slice(-8).map(m => ({ role: m?.rol === "user" ? "user" : "assistant", content: cut(m?.metin, 2000) }))
      : [];
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        max_tokens: 450,
        messages: [
          { role: "system", content: cut(context, 3000) || "Sen bir AI YKS koçusun." },
          ...recent,
          { role: "user", content: cut(message, 2000) }
        ]
      })
    });
    const data = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: data.error?.message || "API hatası" });
    return res.status(200).json({ reply: data.choices?.[0]?.message?.content || "Yanıt alınamadı." });
  } catch (e) {
    return res.status(500).json({ error: e.message || "Sunucu hatası" });
  }
};
