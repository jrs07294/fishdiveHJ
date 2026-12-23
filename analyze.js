/**
 * FISH DIVE — Vercel Serverless Vision API Proxy (/api/analyze)
 * OpenAI API 키는 Vercel 프로젝트 [Environment Variables]의 OPENAI_API_KEY에만 보관되며
 * 브라우저 소스 코드나 네트워크 탭에는 절대 노출되지 않습니다.
 */

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.status(200).end();
    return;
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST 요청만 허용됩니다." });
  }

  const apiKey = (process.env.OPENAI_API_KEY || "").trim();
  if (!apiKey) {
    return res.status(500).json({
      error: "Vercel 환경변수 OPENAI_API_KEY가 설정되지 않았습니다. Vercel Settings > Environment Variables에 등록 후 재배포해 주세요."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const dataUrl = typeof body.dataUrl === "string" ? body.dataUrl : "";
    const dbCatalog = typeof body.dbCatalog === "string" ? body.dbCatalog : "";

    if (!dataUrl || !dataUrl.startsWith("data:image/")) {
      return res.status(400).json({ error: "유효한 이미지 데이터가 아닙니다." });
    }
    if (dataUrl.length > 4200000) {
      return res.status(413).json({ error: "이미지 용량이 너무 큽니다. 축소 후 다시 시도해 주세요." });
    }

    const systemPrompt = [
      "You are a marine biology & Kaggle fish dataset classifier.",
      "Analyze the uploaded image and match it against the active Kaggle fish database below.",
      "If the photo contains a real fish (or seafood/shrimp) not exactly in the list, pick the closest class OR provide the exact Korean/English/scientific name in custom fields while still ranking top3 from the catalog.",
      "Return STRICT JSON ONLY with this exact schema:",
      "{",
      '  "isFish": true,',
      '  "matchedId": "exact id from catalog or \'custom\'",',
      '  "customNameKo": "Korean species name if matchedId is custom, else empty string",',
      '  "customNameEn": "English name if matchedId is custom, else empty string",',
      '  "customScientific": "Scientific name if matchedId is custom, else empty string",',
      '  "customFamily": "Korean family name e.g. 도미과",',
      '  "customSummary": "One crisp Korean sentence describing key visual features",',
      '  "confidence": 94.6,',
      '  "partScores": { "shape": 95, "fin": 93, "color": 96, "head": 94 },',
      '  "top3": [',
      '    { "id": "catalog_id", "nameKo": "어종명", "nameEn": "English Name", "score": 94.6 },',
      '    { "id": "catalog_id_2", "nameKo": "후보2", "nameEn": "Cand2", "score": 12.4 },',
      '    { "id": "catalog_id_3", "nameKo": "후보3", "nameEn": "Cand3", "score": 5.1 }',
      "  ],",
      '  "reason": "One concise Korean explanation of visual diagnostic cues (color, fins, body shape, markings)."',
      "}",
      "",
      "Active Kaggle Database:",
      dbCatalog
    ].join("\n");

    let rawJsonText = "";

    if (apiKey.startsWith("sk-")) {
      const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          response_format: { type: "json_object" },
          temperature: 0.2,
          max_tokens: 550,
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                { type: "text", text: "이 사진 속 어종을 분석하고 Kaggle DB 기준 일치율(%)을 JSON으로 반환해줘." },
                { type: "image_url", image_url: { url: dataUrl, detail: "low" } }
              ]
            }
          ]
        })
      });

      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        return res.status(upstream.status).json({
          error: data.error?.message || `OpenAI API 오류 (${upstream.status})`
        });
      }
      rawJsonText = data.choices?.[0]?.message?.content || "";
    } else {
      // Optional Gemini key support if user sets a Gemini key in OPENAI_API_KEY
      const base64Data = dataUrl.split(",")[1] || "";
      const upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: systemPrompt + "\n\n이 사진 속 어종을 분석해 JSON만 반환해줘." },
                { inline_data: { mime_type: "image/jpeg", data: base64Data } }
              ]
            }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.2 }
          })
        }
      );

      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        return res.status(upstream.status).json({
          error: data.error?.message || `Gemini API 오류 (${upstream.status})`
        });
      }
      rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    }

    if (!rawJsonText) {
      return res.status(502).json({ error: "AI 분석 응답이 비어 있습니다." });
    }

    const parsed = JSON.parse(rawJsonText.replace(/```json|```/g, "").trim());
    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: err?.message || "서버 내부 분석 오류" });
  }
};
