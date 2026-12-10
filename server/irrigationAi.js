
/* Krishak Irrigation AI
   Gemini provides a short supplementary explanation.
   Deterministic irrigation recommendations remain authoritative.
   If Gemini is slow or unavailable, a contextual fallback is returned.
*/

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.6-flash";

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models";

const GEMINI_TIMEOUT_MS = 8000;

const SYSTEM_PROMPT = `You explain an existing deterministic irrigation recommendation to farmers.

Rules:
- Never change or contradict the deterministic recommendation.
- Never invent measurements, rainfall, soil moisture, or sensor readings.
- Explain the supplied field condition accurately.
- A field observation is not a measured soil-moisture value.
- Do not decide irrigation timing from field condition alone.
- Explain only the supplied information.
- Keep the explanation short and practical.
- Use the requested language: Hindi or English.
- Return valid JSON only with keys: action, why, caution.
- action: one short sentence consistent with the deterministic plan.
- why: one short explanation using the supplied field context.
- caution: one short limitation or safety note.`;

function getLanguageFallback(language, plan, fieldInputs = {}) {
  const isHindi = language === "hi";

  const status = plan?.status || "INSUFFICIENT_DATA";

  const recommendation =
    typeof plan?.recommendation === "string" &&
    plan.recommendation.trim()
      ? plan.recommendation.trim()
      : isHindi
        ? "सिंचाई योजना की जानकारी देखें।"
        : "Review the irrigation plan.";

  const fieldCondition = String(
    fieldInputs?.fieldCondition || ""
  )
    .trim()
    .toLowerCase();

  let why;
  let caution;

  if (
    fieldCondition === "standing_water" ||
    fieldCondition === "waterlogging"
  ) {
    why = isHindi
      ? "खेत में पानी जमा होने की जानकारी मिली है। अतिरिक्त सिंचाई से पहले जल निकासी की स्थिति देखें।"
      : "Standing water has been reported. Check field drainage before applying more water.";

    caution = isHindi
      ? "खेत में पानी जमा रहने पर अतिरिक्त सिंचाई न करें।"
      : "Avoid additional irrigation while water remains standing.";
  } else if (fieldCondition === "very_dry") {
    why = isHindi
      ? "जड़ क्षेत्र की मिट्टी बहुत सूखी महसूस हो रही है। इस अवलोकन को फसल और मौसम के साथ दी गई सिंचाई योजना के अनुसार समझें।"
      : "The root-area soil feels very dry. Consider this observation alongside the crop and weather information in the irrigation plan.";

    caution = isHindi
      ? "यह खेत का दृश्य और स्पर्श आधारित अवलोकन है, मापी गई नमी नहीं।"
      : "This is a visual and touch-based field observation, not a measured moisture reading.";
  } else if (fieldCondition === "dry") {
    why = isHindi
      ? "जड़ क्षेत्र की मिट्टी सूखी महसूस हो रही है। सिंचाई का निर्णय मौजूदा योजना और मौसम की जानकारी के साथ लें।"
      : "The root-area soil feels dry. Use this observation together with the existing plan and weather information.";

    caution = isHindi
      ? "ऊपरी मिट्टी की स्थिति हमेशा जड़ क्षेत्र की नमी नहीं बताती।"
      : "Surface dryness does not always represent moisture conditions throughout the root zone.";
  } else if (fieldCondition === "moist") {
    why = isHindi
      ? "जड़ क्षेत्र की मिट्टी नम महसूस हो रही है। इसे मौजूदा सिंचाई योजना और मौसम की जानकारी के साथ देखें।"
      : "The root-area soil feels moist. Consider this observation alongside the existing irrigation plan and weather information.";

    caution = isHindi
      ? "सिर्फ सतह की नमी से पूरे जड़ क्षेत्र की स्थिति तय नहीं होती।"
      : "Surface moisture alone does not establish moisture conditions throughout the root zone.";
  } else if (
    fieldCondition === "not_checked" ||
    !fieldCondition ||
    fieldCondition === "unknown"
  ) {
    why = isHindi
      ? "जड़ क्षेत्र की मिट्टी की स्थिति अभी जांची नहीं गई है। इसलिए यह अवलोकन सिंचाई के निर्णय की पुष्टि नहीं कर सकता।"
      : "The root-area soil has not been checked yet, so this observation cannot confirm the irrigation decision.";

    caution = isHindi
      ? "सिंचाई का निर्णय लेने से पहले जड़ क्षेत्र की मिट्टी जांचें।"
      : "Check the soil around the root area before making an irrigation decision.";
  } else if (status === "IRRIGATE_NOW") {
    why = isHindi
      ? "उपलब्ध जानकारी के आधार पर योजना अभी सिंचाई की सलाह देती है।"
      : "The available information indicates that irrigation is recommended now.";

    caution = isHindi
      ? "सिंचाई से पहले खेत की वास्तविक स्थिति जांचें।"
      : "Check actual field conditions before irrigating.";
  } else if (status === "WAIT") {
    why = isHindi
      ? "मौजूदा योजना के अनुसार अभी सिंचाई टालना उचित है।"
      : "The current plan recommends waiting before irrigation.";

    caution = isHindi
      ? "फसल और मिट्टी की स्थिति बदलने पर दोबारा जांचें।"
      : "Recheck if crop or soil conditions change.";
  } else if (status === "WEATHER_DEPENDENT") {
    why = isHindi
      ? "सिंचाई का निर्णय मौसम की स्थिति पर निर्भर है।"
      : "The irrigation decision depends on weather conditions.";

    caution = isHindi
      ? "सिंचाई से पहले ताजा मौसम पूर्वानुमान देखें।"
      : "Review the latest weather forecast before irrigating.";
  } else {
    why = isHindi
      ? "सिंचाई का सही समय तय करने के लिए पर्याप्त सत्यापित जानकारी उपलब्ध नहीं है।"
      : "There is not enough verified information to determine the correct irrigation timing.";

    caution = isHindi
      ? "मिट्टी की वास्तविक नमी और खेत की स्थिति जांचें।"
      : "Check actual soil moisture and field conditions.";
  }

  return {
    action: recommendation,
    why,
    caution,
    source: "fallback",
  };
}

function parseAiJson(text) {
  if (!text || typeof text !== "string") {
    return null;
  }

  const clean = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(clean);
  } catch {
    const start = clean.indexOf("{");
    const end = clean.lastIndexOf("}");

    if (start === -1 || end <= start) {
      return null;
    }

    try {
      return JSON.parse(clean.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function isValidExplanation(parsed) {
  return (
    parsed &&
    typeof parsed === "object" &&
    typeof parsed.action === "string" &&
    parsed.action.trim().length > 0 &&
    typeof parsed.why === "string" &&
    parsed.why.trim().length > 0 &&
    (
      parsed.caution === undefined ||
      parsed.caution === null ||
      typeof parsed.caution === "string"
    )
  );
}

export async function createIrrigationExplanation({
  plan,
  weather,
  fieldInputs = {},
  language = "en",
}) {
  const selectedLanguage = language === "hi" ? "hi" : "en";

  const fallback = () =>
    getLanguageFallback(
      selectedLanguage,
      plan,
      fieldInputs
    );

  const key = process.env.GEMINI_API_KEY;

  if (!key) {
    console.warn("[IrrigationAI] API key unavailable. Using fallback.");
    return fallback();
  }

  const compactPlan = {
    status: plan?.status || "INSUFFICIENT_DATA",
    recommendation:
      plan?.recommendation || "Review the irrigation plan.",
    reason: plan?.reason || "No additional reason supplied.",
  };

  const compactInputs = {
    crop: fieldInputs.crop || "unknown",
    stage: fieldInputs.stage || "unknown",
    soil: fieldInputs.soil || "unknown",
    method: fieldInputs.method || "unknown",
    fieldCondition: fieldInputs.fieldCondition || "not_checked",
  };

  const weatherContext = weather
    ? {
        temperatureC: weather.current?.temperatureC ?? null,
        condition: weather.current?.condition ?? null,
        humidityPercent: weather.current?.humidityPercent ?? null,
      }
    : null;

  const prompt = `
Language: ${selectedLanguage === "hi" ? "Hindi" : "English"}

Deterministic irrigation plan:
${JSON.stringify(compactPlan)}

Field context:
${JSON.stringify(compactInputs)}

Weather context:
${JSON.stringify(weatherContext)}

Explain the existing recommendation briefly.

The selected fieldCondition is the farmer's observation:
- very_dry: soil feels very dry
- dry: soil feels dry
- moist: soil feels moist
- not_checked: soil has not been checked
- standing_water: water is standing in the field

Mention the selected observation accurately.
Do not treat it as a measured moisture value.
Do not decide irrigation timing from this observation alone.
Do not create or assume missing measurements.
Return JSON with action, why, caution.
`;

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    GEMINI_TIMEOUT_MS
  );

  const started = Date.now();

  try {
    const response = await fetch(
      `${GEMINI_ENDPOINT}/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_PROMPT }],
          },
          contents: [
            {
              role: "user",
              parts: [{ text: prompt }],
            },
          ],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 180,
            responseMimeType: "application/json",
            thinkingConfig: {
              thinkingLevel: "minimal",
            },
          },
        }),
      }
    );

    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      console.warn(
        "[IrrigationAI] Gemini HTTP error:",
        response.status
      );

      return fallback();
    }

    const text = payload?.candidates?.[0]?.content?.parts
      ?.map((part) => part?.text)
      .filter(Boolean)
      .join("")
      .trim();

    const parsed = parseAiJson(text);

    if (!isValidExplanation(parsed)) {
      console.warn("[IrrigationAI] Invalid Gemini response.");
      return fallback();
    }

    console.log(
      `[IrrigationAI] Gemini explanation completed in ${Date.now() - started}ms`
    );

    return {
      action: parsed.action.trim(),
      why: parsed.why.trim(),
      caution:
        typeof parsed.caution === "string" && parsed.caution.trim()
          ? parsed.caution.trim()
          : null,
      source: "gemini",
    };
  } catch (error) {
    console.warn(
      "[IrrigationAI] Using fallback:",
      error?.name === "AbortError"
        ? "Gemini timeout"
        : error.message
    );

    return fallback();
  } finally {
    clearTimeout(timeout);
  }
}

export function registerIrrigationAiRoutes(app) {
  app.post("/api/irrigation-ai", async (req, res) => {
    try {
      const {
        plan,
        weather,
        fieldInputs,
        language = "en",
      } = req.body || {};

      if (!plan || typeof plan.recommendation !== "string") {
        return res.status(400).json({
          message: "A valid deterministic plan is required.",
        });
      }

      const result = await createIrrigationExplanation({
        plan,
        weather: weather || null,
        fieldInputs: fieldInputs || {},
        language,
      });

      return res.json(result);
    } catch (error) {
      console.error(
        "[IrrigationAI] Unexpected error:",
        error.message
      );

      return res.status(502).json({
        code: error.code || "AI_ERROR",
        message: "Additional explanation is temporarily unavailable.",
      });
    }
  });
}
