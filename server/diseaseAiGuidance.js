
import { DISEASE_RESULT_STATUS } from "../shared/diseaseTaxonomy.js";

const GEMINI_MODEL =
  process.env.GEMINI_DISEASE_GUIDANCE_MODEL ||
  process.env.GEMINI_MODEL ||
  "gemini-2.5-flash";

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models";

const GEMINI_TIMEOUT_MS = 25000;

const MAX_TEXT_LENGTH = 400;
const MAX_ITEMS = 5;

const SYSTEM_PROMPT = `You are a cautious agricultural guidance assistant for the Krishak farmer platform.

Your task is to provide general, practical crop-care guidance for a condition detected by an image-based disease provider.

STRICT RULES:
- You do not verify or confirm the diagnosis.
- Treat the supplied disease name as a preliminary provider identification.
- If the identification is unreviewed, explicitly say that the guidance is conditional on the identification being correct.
- Never change the crop name or disease name.
- Never claim that your guidance is verified, scientifically reviewed, or locally approved.
- Never invent supporting sources, research citations, or expert endorsements.
- Do not recommend pesticide names, chemical products, chemical doses, spray schedules, tank mixtures, or fertilizer doses.
- Do not give definitive chemical treatment instructions.
- Prefer cautious, broadly safe field practices.
- Do not claim that a practice will cure the disease.
- Explain when the farmer should consult a local agricultural expert or extension service.
- Use simple language suitable for farmers.
- Return valid JSON only.
- Use the requested language.

Return exactly these keys:
summary: one short paragraph.
whatToDoNow: array of up to 5 practical steps.
prevention: array of up to 5 general preventive practices.
monitor: array of up to 5 things to observe.
whatToAvoid: array of up to 5 unsafe or unhelpful actions.
expertReferral: one short sentence explaining when to seek expert help.
caution: one short safety limitation.`;

function cleanText(value) {
  if (typeof value !== "string") return "";

  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TEXT_LENGTH);
}

function cleanItems(value) {
  if (!Array.isArray(value)) return [];

  return value
    .filter((item) => typeof item === "string")
    .map(cleanText)
    .filter(Boolean)
    .slice(0, MAX_ITEMS);
}

function parseJson(value) {
  if (typeof value !== "string" || !value.trim()) return null;

  const cleaned = value
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");

    if (start < 0 || end <= start) return null;

    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function isEligibleResult(result) {
  if (!result || typeof result !== "object") return false;

  if (result.status !== DISEASE_RESULT_STATUS.VALID_LEAF) return false;
  if (result.uncertain === true) return false;
  if (result.guidanceStatus === "available") return false;
  if (result.diagnosticEvidence !== "SUFFICIENT") return false;

  const crop =
    typeof result.crop === "string" ? result.crop.trim() : "";

  const diagnosis =
    typeof result.diagnosis === "string" ? result.diagnosis.trim() : "";

  const diagnosisId =
    typeof result.diagnosisId === "string"
      ? result.diagnosisId.trim().toLowerCase()
      : "";

  if (!crop || crop.toLowerCase() === "unknown" || !diagnosis) {
    return false;
  }

  if (
    ["unknown", "healthy", "unsupported", "low_quality"].includes(
      diagnosisId
    )
  ) {
    return false;
  }

  return true;
}

// Fail closed: reject the entire response if unsafe chemical
// recommendations, doses, spray schedules or tank-mixing appear.
const UNSAFE_GUIDANCE_PATTERNS = [
  /\b(?:spray(?:ing)?|apply(?:ing)?|use|using|administer|recommend|apply a|spray a)\b.{0,100}\b(?:pesticides?|fungicides?|insecticides?|herbicides?|acaricides?)\b/i,
  /\b(?:mancozeb|chlorothalonil|carbendazim|metalaxyl|propiconazole|azoxystrobin|copper oxychloride|copper hydroxide|imidacloprid|cypermethrin|glyphosate|2,4-d)\b/i,
  /\b(?:apply|use|spray|mix|combine|recommend)\b.{0,100}\b(?:chemical products?|chemical treatment|fertili[sz]er doses?)\b/i,
  /\b(?:tank[\s-]?mix|mix|combine)\b.{0,120}\b(?:tank|spray|chemical|product)\b/i,
  /\b(?:spray|re-?spray|repeat|reapply|apply)\b.{0,100}\b(?:every|each|after|in)\s+\d+\s*(?:hours?|days?|weeks?)\b/i,
  /\b\d+(?:\.\d+)?\s*(?:g|grams?|kg|kilograms?|ml|millilit(?:er|re)s?|lit(?:er|re)s?|ppm)\s*(?:\/|per)\s*(?:lit(?:er|re)s?|l\b|acre|hectare)\b/i,
  /\b(?:dose|dosage|concentration)\s*(?:of|:)?\s*\d+(?:\.\d+)?\s*(?:g|kg|ml|ppm|%)\b/i,
];

function containsUnsafeGuidance(guidance) {
  const fields = [
    guidance.summary,
    ...guidance.whatToDoNow,
    ...guidance.prevention,
    ...guidance.monitor,
    ...guidance.whatToAvoid,
    guidance.expertReferral,
    guidance.caution,
  ];

  const combinedText = fields.join(" ");

  const actionableText = combinedText.replace(
    /\b(?:do\s+not|don't|never|avoid)\s+(?:apply(?:ing)?|spray(?:ing)?|use|using|recommend(?:ing)?)\b/gi,
    ""
  );

  return UNSAFE_GUIDANCE_PATTERNS.some((pattern) =>
    pattern.test(actionableText)
  );
}

function validateGuidance(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const summary = cleanText(value.summary);
  const whatToDoNow = cleanItems(value.whatToDoNow);
  const prevention = cleanItems(value.prevention);
  const monitor = cleanItems(value.monitor);
  const whatToAvoid = cleanItems(value.whatToAvoid);
  const expertReferral = cleanText(value.expertReferral);
  const caution = cleanText(value.caution);

  const missingFields = [];

  if (!summary) missingFields.push("summary");
  if (!whatToDoNow.length) missingFields.push("whatToDoNow");
  if (!expertReferral) missingFields.push("expertReferral");
  if (!caution) missingFields.push("caution");

  if (missingFields.length) {
    console.warn(
      "[DiseaseAI] Gemini guidance missing required fields:",
      missingFields.join(", ")
    );
    return null;
  }

  const guidance = {
    summary,
    whatToDoNow,
    prevention,
    monitor,
    whatToAvoid,
    expertReferral,
    caution,
  };

  if (containsUnsafeGuidance(guidance)) {
    console.warn(
      "[DiseaseAI] Gemini guidance rejected by safety validation."
    );
    return null;
  }

  return {
    source: "gemini",
    verificationStatus: "not_verified",
    ...guidance,
  };
}

export async function generateDiseaseGuidance(result, options = {}) {
  if (!isEligibleResult(result)) {
    console.warn("[DiseaseAI] Guidance skipped — eligibility check:", {
      status: result?.status,
      uncertain: result?.uncertain,
      diagnosticEvidence: result?.diagnosticEvidence,
      guidanceStatus: result?.guidanceStatus,
      crop: result?.crop,
      diagnosis: result?.diagnosis,
      diagnosisId: result?.diagnosisId,
    });

    return null;
  }

  const key = process.env.GEMINI_API_KEY?.trim();

  if (!key) {
    console.warn("[DiseaseAI] GEMINI_API_KEY is missing.");
    return null;
  }

  const language = options.language === "hi" ? "Hindi" : "English";

  const context = {
    crop: result.crop,
    detectedCondition: result.diagnosis,
    provider: result.provider || "Kindwise",
    identificationStatus:
      result.diagnosisId === "unreviewed_provider_condition"
        ? "This provider condition has not been reviewed in Krishak. Guidance must explicitly remain conditional on the identification being correct."
        : "This is a preliminary image-provider identification, not an independently confirmed diagnosis.",
  };

  const prompt = `
Requested language: ${language}

Image detection context:
${JSON.stringify(context)}

Provide cautious, general field guidance for this preliminary identification.

Do not independently diagnose the image.
Do not confirm that the disease is present.
Do not change the crop or detected condition.
If the condition is unreviewed, explicitly state that guidance is conditional on the identification being correct.
Do not provide chemical or pesticide treatment instructions.

Return the required JSON object.
`;

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs || GEMINI_TIMEOUT_MS
  );

  const fetchImpl = options.fetchImpl || fetch;

  try {
    const endpoint =
      `${GEMINI_ENDPOINT}/${encodeURIComponent(GEMINI_MODEL)}:generateContent` +
      `?key=${encodeURIComponent(key)}`;

    const response = await fetchImpl(endpoint, {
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
          temperature: 0.2,
          maxOutputTokens: 1024,
          thinkingConfig: { thinkingBudget: 0 },
          responseMimeType: "application/json",
        },
      }),
    });

    if (!response.ok) {
      const errorPayload = await response.json().catch(() => null);

      console.warn(
        "[DiseaseAI] Gemini request failed:",
        response.status,
        "Model:",
        GEMINI_MODEL,
        "Reason:",
        errorPayload?.error?.message || "No error details returned"
      );

      return null;
    }

    const payload = await response.json().catch(() => null);

    const responseText = payload?.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || "")
      .join("")
      .trim();

    if (!responseText) {
      console.warn("[DiseaseAI] Gemini response content unavailable:", {
        hasCandidates: Array.isArray(payload?.candidates),
        finishReason:
          payload?.candidates?.[0]?.finishReason || "unknown",
      });

      return null;
    }

    const parsed = parseJson(responseText);

    if (!parsed) {
      console.warn("[DiseaseAI] Gemini response JSON parsing failed:", {
        contentLength: responseText.length,
        finishReason:
          payload?.candidates?.[0]?.finishReason || "unknown",
      });

      return null;
    }

    const guidance = validateGuidance(parsed);

    if (!guidance) {
      console.warn(
        "[DiseaseAI] Gemini guidance rejected after validation."
      );

      return null;
    }

    return guidance;
  } catch (error) {
    console.warn(
      "[DiseaseAI] Gemini guidance unavailable:",
      error?.name === "AbortError" ? "timeout" : "request error"
    );

    return null;
  } finally {
    clearTimeout(timeout);
  }
}
