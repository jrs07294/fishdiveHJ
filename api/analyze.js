/**
 * FISH DIVE — Vercel Serverless Vision API Proxy (/api/analyze)
 * - 한국 하천 민물어종(홍성천 등) 및 연근해 어종 우선 정밀 판별
 * - OpenAI gpt-4o (detail: "high") 적용으로 지느러미·수염·줄무늬 정밀 인식
 * - API 키는 Vercel Environment Variables(OPENAI_API_KEY)에만 보관되며 외부 비노출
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
      error: "Vercel 환경변수 OPENAI_API_KEY가 설정되지 않았습니다."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const dataUrl = typeof body.dataUrl === "string" ? body.dataUrl : "";
    const dbCatalog = typeof body.dbCatalog === "string" ? body.dbCatalog : "";

    if (!dataUrl || !dataUrl.startsWith("data:image/")) {
      return res.status(400).json({ error: "유효한 이미지 데이터가 아닙니다." });
    }
    if (dataUrl.length > 4500000) {
      return res.status(413).json({ error: "이미지 용량이 너무 큽니다. 축소 후 다시 시도해 주세요." });
    }

    const systemPrompt = [
      "You are a senior Korean ichthyologist (대한민국 민물·해양 어류 분류학 전문가).",
      "Your task is to accurately identify the fish species shown in the photograph (including photos taken of printed fish cards or screens — ignore borders, numbers like #01, or card backgrounds and inspect ONLY the fish).",
      "",
      "CRITICAL CLASSIFICATION RULES:",
      "1. Prioritize Korean freshwater stream fish (한국 하천 민물고기) and Korean coastal marine fish (한국 연근해 어종) first.",
      "2. NEVER force-match a Korean fish to overseas European/Kaggle fish (such as Perch, Pike, European Bream, Gilt-Head Bream, Red Mullet, Black Sea Sprat, Trout) just because they appear in the catalog.",
      "3. First determine the exact real species from morphology (body shape, barbels/수염, lateral stripe/옆줄 무늬, fin shape & color, scale size, mouth position).",
      "4. Then check if that exact species exists in the Active Database below. If it exists, set matchedId to its exact catalog id. If not, set matchedId to 'custom' and fill customNameKo, customNameEn, customScientific, customFamily, customSummary accurately in Korean.",
      "5. For top3, list the 3 most visually plausible species (primarily Korean species, using catalog ids when available). Confidence should reflect true visual certainty (e.g., 85~98 for clear matches).",
      "",
      "KEY DIAGNOSTIC GUIDE FOR KOREAN STREAM FISH (특히 혼동 주의):",
      "- 갈겨니 / 참갈겨니 (Zacco_temminckii_kr): 몸 옆면 중앙에 굵고 뚜렷한 흑청색 세로 띠(가로줄), 등·배·꼬리지느러미의 노란빛, 아가미·입가 붉은빛(혼인색). 피라미와 달리 굵은 흑색 옆줄 띠가 선명함.",
      "- 피라미 (Zacco_platypus_kr): 굵은 검은 옆줄 띠가 없음. 은백색 바탕에 산란기 수컷은 청록빛·분홍빛 세로 혼인색 무늬와 매우 크고 길게 뻗은 붉은빛 뒷지느러미가 특징.",
      "- 돌고기 / 가는돌고기 (Pungtungia_herzi_kr): 가늘고 긴 원통형 체형. 주둥이 끝에서 눈을 관통해 꼬리 기저까지 자로 그은 듯 선명하고 굵은 일직선 검은 띠 1줄이 핵심 특징.",
      "- 붕어(참붕어) (Carassius_auratus_kr): 체고가 높고 둥근 비늘이 큰 회은색/올리브회색 담수어. 입에 수염이 전혀 없음(수염이 있으면 잉어). 유럽 브림(Bream)이나 퍼치(Perch)로 절대 오인하지 말 것.",
      "- 메기 (Silurus_asotus_kr): 비늘이 없는 매끈한 흑갈색~회갈색 피부, 넓고 납작한 머리, 위턱 긴 수염 1쌍 + 아래턱 짧은 수염 1쌍, 아주 작은 등지느러미, 꼬리까지 길게 이어진 뒷지느러미.",
      "- 쌀미꾸리 (Lefua_costata_kr): 황갈색~노란빛의 가늘고 긴 몸체, 입 주위 수염(4쌍), 옆면 중앙의 어두운 세로 띠와 꼬리 기저 검은 점, 둥근 꼬리지느러미.",
      "- 미꾸리 / 미꾸라지 (Misgurnus_anguillicaudatus_kr): 가늘고 긴 몸체, 입 주위 수염(5쌍), 몸통 전체의 불규칙한 흑갈색 반점, 둥근 꼬리지느러미.",
      "- 잉어 (Cyprinus_carpio_kr): 붕어보다 체형이 길고 윗입술에 수염 2쌍(4가닥)이 있음.",
      "",
      "Return STRICT JSON ONLY with this exact schema:",
      "{",
      '  "isFish": true,',
      '  "matchedId": "exact id from Active Database or \'custom\'",',
      '  "customNameKo": "Korean species name if matchedId is custom, else empty string",',
      '  "customNameEn": "English name if matchedId is custom, else empty string",',
      '  "customScientific": "Scientific name if matchedId is custom, else empty string",',
      '  "customFamily": "Korean family name e.g. 잉어과",',
      '  "customSummary": "One crisp Korean sentence describing key visual features",',
      '  "confidence": 94.5,',
      '  "partScores": { "shape": 95, "fin": 94, "color": 96, "head": 93 },',
      '  "top3": [',
      '    { "id": "catalog_id_or_custom", "nameKo": "1순위 한국어 어종명", "nameEn": "English Name", "score": 94.5 },',
      '    { "id": "catalog_id_or_custom", "nameKo": "2순위 한국어 어종명", "nameEn": "English Name", "score": 4.2 },',
      '    { "id": "catalog_id_or_custom", "nameKo": "3순위 한국어 어종명", "nameEn": "English Name", "score": 1.3 }',
      "  ],",
      '  "reason": "사진에서 관찰된 핵심 동정 특징(수염, 옆줄 무늬, 지느러미 색·모양, 체형 등)을 한국어 1~2문장으로 명확히 설명"',
      "}",
      "",
      "Active Database:",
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
          model: "gpt-4o",
          response_format: { type: "json_object" },
          temperature: 0.1,
          max_tokens: 600,
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: "이 사진 속 물고기가 어떤 어종인지 한국 민물·연근해 어종을 우선으로 정밀 판별해 JSON으로 반환해줘. 해외종으로 억지 매칭하지 마."
                },
                { type: "image_url", image_url: { url: dataUrl, detail: "high" } }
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
      const base64Data = dataUrl.split(",")[1] || "";
      const upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: systemPrompt + "\n\n이 사진 속 물고기를 한국 어종 우선으로 정밀 판별해 JSON만 반환해줘." },
                { inline_data: { mime_type: "image/jpeg", data: base64Data } }
              ]
            }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.1 }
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
