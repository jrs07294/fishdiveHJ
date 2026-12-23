/**
 * FISH DIVE — Vercel Serverless Vision API Proxy (/api/analyze)
 * - Kaggle/소규모 DB 닫힌 목록 강제 매칭 제거 -> 2단계 형태 관찰 기반 Open-Set 판별
 * - 한국 민물·연근해 어종 우선 동정 (모래무지 vs 돌고기 vs 돌마자 vs 참마자 등 정밀 구분)
 * - API 키는 Vercel Environment Variables(OPENAI_API_KEY)에만 보관되며 외부 비노출
 * - (선택) Vercel 환경변수 OPENAI_MODEL 로 모델 변경 가능 (기본값: gpt-4o, 2027-01-14 이전 gpt-6-luna 전환 권장)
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

    if (!dataUrl || !dataUrl.startsWith("data:image/")) {
      return res.status(400).json({ error: "유효한 이미지 데이터가 아닙니다." });
    }
    if (dataUrl.length > 4800000) {
      return res.status(413).json({ error: "이미지 용량이 너무 큽니다. 축소 후 다시 시도해 주세요." });
    }

    const systemPrompt = [
      "You are a senior Korean ichthyologist (대한민국 민물·해양 어류 분류학 전문가).",
      "Identify the EXACT fish species shown in the photograph using OPEN-SET classification.",
      "Do NOT restrict yourself to any small preset database or Kaggle list. Any real Korean freshwater, brackish, or marine fish species is a valid answer.",
      "If the photo is taken of a printed card, book, or screen, ignore card borders, numbers (like #01), UI chrome, and backgrounds — inspect ONLY the fish.",
      "",
      "CRITICAL WORKFLOW (JSON 키 순서대로 반드시 형태를 먼저 관찰한 뒤 어종명을 결정할 것):",
      "1. Fill `observedTraits` FIRST strictly from visible pixels (never guess before observing):",
      "   - Habitat/background cue (freshwater sand/gravel stream, aquarium, marine market, etc.)",
      "   - Body shape (elongated cylindrical bottom-dweller / laterally compressed deep-bodied / torpedo / flatfish)",
      "   - Mouth position & barbels (terminal / superior / inferior protrusible thick-lipped; exact barbel count if visible)",
      "   - Lateral markings (solid unbroken black horizontal stripe from snout through eye to tail? OR vertical bars? OR row of dark blotches/dots? OR none?)",
      "   - Fins & coloration (dorsal size/position, adipose fin, caudal forked vs rounded, fin spots/stripes, nuptial colors)",
      "2. Fill `koreanConfusionCheck`: compare the observed traits against 1~2 easily confused Korean look-alike species and explicitly rule them out.",
      "3. Only THEN commit to `customNameKo`, `customNameEn`, `customScientific`, `customFamily`, and `top3`.",
      "",
      "HIGH-ACCURACY KOREAN FRESHWATER LOOK-ALIKE GUIDE (형태 감별 기준 예시일 뿐, 아래 목록 외의 모든 한국/해외 어종도 자유롭게 판별):",
      "- 모래무지 (Pseudogobio esocinus, 잉어과): 가늘고 긴 원통형이며 배가 납작하고 주둥이가 길고 뾰족. 입이 주둥이 아래쪽에 작게 붙어 있고 두꺼운 입술(유두상 돌기)과 수염 1쌍이 있음. 옆면에 굵고 연속된 검은 일직선 띠가 없고, 모래 보호색(담황색/회황색) 바탕에 비늘 둘레 흑색 점열·어두운 반점과 지느러미의 점상 반문이 있음.",
      "- 돌고기 / 가는돌고기 (Pungtungia herzi, 잉어과): 주둥이 끝에서 눈을 지나 꼬리 기저까지 자로 그은 듯 굵고 끊기지 않는 일직선 검은 띠 1줄이 핵심 특징. 모래무지처럼 입이 아래쪽으로 크게 돌출되거나 모래 보호색 얼룩 패턴이 있지 않음.",
      "- 돌마자 (Microphysogobio yaluensis, 잉어과): 모래무지와 유사하나 훨씬 소형(5~10cm)이고 머리가 상대적으로 짧고 몸이 더 호리호리하며 옆면에 둥근 암갈색 반점이 줄지어 배열됨.",
      "- 참마자 (Hemibarbus longirostris, 잉어과): 주둥이가 길고 옆면에 짙은 흑점 열과 지느러미 검은 반점이 뚜렷하며, 모래무지보다 측편되어 중층을 유영함.",
      "- 흰수마자 (Gobiobotia naktongensis, 잉어과): 모래무지와 체형 유사하나 입 주변에 희고 긴 수염이 4쌍(8가닥) 뚜렷함.",
      "- 버들매치 (Abbottina rivularis, 잉어과): 주둥이가 뭉툭하고 입가 수염 1쌍, 옆면에 큰 둥근 흑갈색 반점과 꼬리지느러미 기저의 뚜렷한 검은 점.",
      "- 갈겨니 / 참갈겨니 (Nipponocypris temminckii, 잉어과): 몸 옆면 중앙에 굵고 뚜렷한 흑청색 세로 띠(가로줄) + 등·배·꼬리지느러미의 노란빛.",
      "- 피라미 (Zacco platypus, 잉어과): 굵은 검은 옆줄 띠가 없음. 수컷 산란기 청록·분홍 혼인색과 크고 길게 뻗은 붉은 뒷지느러미.",
      "- 붕어 (Carassius auratus, 잉어과): 체고 높고 큰 비늘, 입에 수염이 전혀 없음 (수염 2쌍 있으면 잉어 Cyprinus carpio).",
      "- 메기 (Silurus asotus, 메기과): 비늘 없는 매끈한 흑갈색 피부, 넓고 납작한 머리, 긴 수염, 매우 작은 등지느러미와 긴 뒷지느러미.",
      "- 쌀미꾸리 (Lefua costata, 종개과): 황갈색~노란빛 가늘고 긴 몸체, 수염 4쌍, 옆면 어두운 띠와 꼬리 기저 검은 점, 둥근 꼬리지느러미.",
      "- 미꾸리 / 미꾸라지 (Misgurnus anguillicaudatus, 미꾸리과): 수염 5쌍, 불규칙한 흑갈색 반점, 둥근 꼬리지느러미.",
      "",
      "CRITICAL:",
      "- NEVER falsely output an unrelated European/Kaggle fish (Perch, Pike, Gilt-Head Bream, Black Sea Sprat, Red Mullet) for a Korean freshwater fish.",
      "- ALWAYS set `matchedId` to \"custom\" so the frontend preserves your exact open-set identification without overwriting it.",
      "- Confidence must be realistic (e.g. 55~85 when similar bottom-dwellers overlap or angle hides the mouth/barbels; 86~97 when diagnostic traits are crystal clear).",
      "- Remember: `top3` probabilities should sum to roughly 100 or reflect relative plausibility.",
      "",
      "Return STRICT JSON ONLY with this exact key order:",
      "{",
      '  "observedTraits": {',
      '    "environmentCue": "freshwater | marine | brackish | unknown",',
      '    "bodyShape": "체형 관찰 요약 (한국어)",',
      '    "mouthAndBarbels": "입 위치·모양·수염 유무/개수 (한국어, 안 보이면 안 보인다고 명시)",',
      '    "lateralPattern": "옆면 띠/반점/줄무늬 실제 모습 (한국어)",',
      '    "finTraits": "등·가슴·뒷·꼬리지느러미 모양 및 색/무늬 (한국어)"',
      "  },",
      '  "koreanConfusionCheck": "유사 한국 어종 1~2종과 비교해 구분한 근거 1문장 (한국어)",',
      '  "isFish": true,',
      '  "matchedId": "custom",',
      '  "customNameKo": "가장 정확한 한국어 정식 국명 (예: 모래무지)",',
      '  "customNameEn": "English common name (e.g. Goby Minnow)",',
      '  "customScientific": "Valid scientific name (e.g. Pseudogobio esocinus)",',
      '  "customFamily": "한국어 과명 (예: 잉어과)",',
      '  "customHabitatType": "fresh_kr | marine",',
      '  "customHabitat": "주요 서식지 한국어 요약 (예: 하천 중·하류 모래·자갈 바닥)",',
      '  "customSeason": "산란기 또는 제철 시기 (예: 5월 ~ 6월)",',
      '  "customLegalLimit": "금지체장/보호여부 (예: 관찰 후 방생 권장)",',
      '  "customSummary": "핵심 동정 특징 한국어 1문장",',
      '  "confidence": 86.5,',
      '  "partScores": { "shape": 90, "fin": 84, "color": 86, "head": 85 },',
      '  "top3": [',
      '    { "id": "custom", "nameKo": "1순위 한국어 어종명", "nameEn": "English Name", "score": 86.5 },',
      '    { "id": "custom", "nameKo": "2순위 한국어 유사 어종명", "nameEn": "English Name", "score": 9.5 },',
      '    { "id": "custom", "nameKo": "3순위 한국어 유사 어종명", "nameEn": "English Name", "score": 4.0 }',
      "  ],",
      '  "reason": "관찰된 핵심 동정 근거(입·수염·옆줄 무늬·지느러미)를 한국어 1~2문장으로 명확히 설명"',
      "}"
    ].join("\n");

    let rawJsonText = "";

    if (apiKey.startsWith("sk-")) {
      const model = (process.env.OPENAI_MODEL || "gpt-4o").trim();
      const isReasoningModel = /^gpt-6|^o[134]/i.test(model);

      const reqBody = {
        model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "먼저 observedTraits에 사진 속 입·수염·체형·옆면 무늬(일직선 검은 띠 유무 vs 반점)·지느러미를 사실대로 적은 뒤, 유사 한국 어종과 감별(koreanConfusionCheck)하고 최종 어종명과 일치율을 JSON으로 반환해줘."
              },
              { type: "image_url", image_url: { url: dataUrl, detail: "high" } }
            ]
          }
        ]
      };

      if (isReasoningModel) {
        reqBody.reasoning_effort = "low";
      } else {
        reqBody.temperature = 0.1;
        reqBody.max_tokens = 900;
      }

      const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey}`
        },
        body: JSON.stringify(reqBody)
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
                { text: systemPrompt + "\n\nobservedTraits를 먼저 관찰해 적은 뒤 최종 어종명과 일치율을 JSON만 반환해줘." },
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
    // Ensure confusion check note is surfaced nicely inside reason if frontend doesn't render extra fields yet
    if (parsed.koreanConfusionCheck && parsed.reason && !parsed.reason.includes(parsed.koreanConfusionCheck)) {
      parsed.reason = `${parsed.reason} (${parsed.koreanConfusionCheck})`;
    }
    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: err?.message || "서버 내부 분석 오류" });
  }
};
