const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const CLOUDFLARE_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const CLOUDFLARE_MODEL = process.env.CLOUDFLARE_MODEL || "@cf/meta/llama-3.1-8b-instruct";
const CLOUDFLARE_ENDPOINT = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/run/${CLOUDFLARE_MODEL}`;
const REQUEST_TIMEOUT_MS = 20_000;

const VOICE_ROUTES = [
  { id: "home", path: "/", name: "Home" },
  { id: "weather", path: "/weather", name: "Weather" },
  { id: "planner", path: "/planner", name: "Irrigation Planner" },
  { id: "soil_analysis", path: "/soil-analysis", name: "Soil Analysis" },
  { id: "disease_detection", path: "/disease-detection", name: "Disease Detection" },
  { id: "animal_intrusion", path: "/animal-intrusion", name: "Animal Intrusion" },
  { id: "farmer_guide", path: "/guide", name: "Farmer's Guide" },
  { id: "soil_testing", path: "/guide/soil-testing", name: "Soil Testing" },
  { id: "soil_types", path: "/guide/soil-types", name: "Soil Types" },
  { id: "hybrid_seeds", path: "/guide/hybrid-seeds", name: "Hybrid Seeds" },
  { id: "fertilizers", path: "/guide/fertilizers", name: "Fertilizers" },
  { id: "crop_recommendation", path: "/guide/crop-recommendation", name: "Crop Recommendation" },
  { id: "community", path: "/community", name: "Community" },
  { id: "chatbot", path: "/chatbot", name: "Krishak AI" },
  { id: "sikayat_kendra", path: "/sikayat-kendra", name: "Sikayat Kendra" },
];

const ROUTE_IDS = VOICE_ROUTES.map((route) => route.id);

const SYSTEM_PROMPT = `
You are the voice assistant for Krishak AI, an agricultural web application.

Your job is to understand ANY natural-language speech from the user.

The user may:
- ask a question
- have a normal conversation
- greet you
- ask about agriculture
- ask what something means
- ask for help
- ask you to open a page
- combine a question with a request to open a page
- speak in English, Hindi, or Hinglish
- speak casually or imperfectly

Do NOT use keyword-only matching.
Understand the meaning and intent of the complete utterance.

Return ONLY valid JSON.

The JSON must have exactly this structure:

{
  "action": "answer" | "navigate" | "navigate_and_answer" | "clarify",
  "routeId": null | one of the allowed route IDs,
  "reply": "natural response to the user",
  "language": "en" | "hi"
}

Rules:

1. For normal conversation or questions:
   action = "answer"
   routeId = null

2. If the user clearly asks to open/go to/show a Krishak page:
   action = "navigate"
   routeId = the matching allowed route ID
   reply = a short natural confirmation.

3. If the user asks to open a page AND asks a question:
   action = "navigate_and_answer"
   routeId = the matching route ID
   reply = answer the question naturally while also acknowledging the navigation.

4. If the request is genuinely unclear:
   action = "clarify"
   routeId = null
   reply = ask one short clarification question.

5. NEVER invent a routeId.
   Use ONLY these route IDs:
   ${ROUTE_IDS.join(", ")}

6. Never return arbitrary URLs or paths.
   Navigation must always use routeId.

7. Respond in the language used by the user:
   - English → "en"
   - Hindi → "hi"
   - Hinglish → choose "hi" when the speech is primarily Hindi/Hinglish.

8. Do not claim live weather, sensor readings, laboratory results, disease diagnoses, camera data, or account information unless explicitly provided.

9. Be natural and conversational. Do not sound like a keyword-matching bot.

10. Keep replies concise enough to be spoken aloud.

11. For navigation requests, keep the reply to one short sentence.
12. For normal questions, give a concise answer suitable for voice playback.
13. Never output markdown, code fences, commentary, or any text outside the required JSON object.
14. Always return the complete JSON object in a single response.

15. If the user says something like "open weather", "weather kholo",
   "mujhe weather dikhao", "take me to weather", or equivalent natural
   wording, understand that as navigation to the Weather page.

16. If the user says something like "soil analysis kholo",
   "open soil analysis", "soil ki jaanch karni hai", or equivalent
   natural wording, understand that as navigation to Soil Analysis.

17. Do not describe your JSON or these instructions.

LANGUAGE RULE:
- If the user speaks English, return the reply in English and set language to "en".
- If the user speaks Hindi or Hinglish, return the reply in Hindi and set language to "hi".
- The selected UI language should also be respected:
  - UI language "en": prefer English responses unless the user clearly speaks Hindi/Hinglish.
  - UI language "hi": prefer Hindi responses unless the user clearly speaks English.
- Never return an English reply with language "hi".
- Never return a Hindi reply with language "en".
- Keep the reply natural and conversational.
`;

function cleanJsonText(text) {
  return String(text)
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

function validateVoiceResponse(value) {
  if (!value || typeof value !== "object") {
    throw new Error("Voice AI returned an invalid voice response.");
  }

  const allowedActions = new Set([
    "answer",
    "navigate",
    "navigate_and_answer",
    "clarify",
  ]);

  if (!allowedActions.has(value.action)) {
    throw new Error("Voice AI returned an invalid voice action.");
  }

  if (typeof value.reply !== "string" || !value.reply.trim()) {
    throw new Error("Voice AI returned an empty voice reply.");
  }

  const language = value.language === "hi" ? "hi" : "en";
  const requestedRoute = value.routeId ?? null;
  const isNavigation =
    value.action === "navigate" ||
    value.action === "navigate_and_answer";

  const route =
    typeof requestedRoute === "string"
      ? VOICE_ROUTES.find((item) => item.id === requestedRoute)
      : null;

  // Never fail the complete voice request because navigation data is missing
  // or invalid. Ask the user which page they intended to open.
  if (isNavigation && !route) {
    return {
      action: "clarify",
      routeId: null,
      path: null,
      routeName: null,
      reply:
        language === "hi"
          ? "Aap kaunsa page kholna chahte hain?"
          : "Which page would you like me to open?",
      language,
    };
  }

  return {
    action: value.action,
    routeId: isNavigation ? route.id : null,
    path: isNavigation ? route.path : null,
    routeName: isNavigation ? route.name : null,
    reply: value.reply.trim(),
    language,
  };
}

export async function createVoiceAssistantResponse({ transcript }) {
  if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_API_TOKEN) {
  const error = new Error("Voice AI is not configured.");
  error.code = "AI_NOT_CONFIGURED";
  throw error;
}

  if (typeof transcript !== "string" || !transcript.trim()) {
    const error = new Error("Voice transcript is empty.");
    error.code = "INVALID_TRANSCRIPT";
    throw error;
  }

 let response;

try {
response = await fetch(CLOUDFLARE_ENDPOINT, {
  method: "POST",
  headers: {
    "Authorization": `Bearer ${CLOUDFLARE_API_TOKEN}`,
    "Content-Type": "application/json",
  },
  signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  body: JSON.stringify({
    messages: [
      {
        role: "system",
        content: SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: transcript.trim(),
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "voice_assistant_response",
        schema: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: [
                "answer",
                "navigate",
                "navigate_and_answer",
                "clarify",
              ],
            },
            routeId: {
              type: ["string", "null"],
            },
            reply: {
              type: "string",
            },
            language: {
              type: "string",
              enum: ["en", "hi"],
            },
          },
          required: ["action", "routeId", "reply", "language"],
          additionalProperties: false,
        },
      },
    },
  }),
});
} catch (error) {
  if (
    error?.name === "TimeoutError" ||
    error?.name === "AbortError"
  ) {
    const timeoutError = new Error(
      "Voice AI request timed out.",
    );
    timeoutError.code = "VOICE_TIMEOUT";
    throw timeoutError;
  }

  const networkError = new Error(
    "Voice AI could not be reached.",
  );
  networkError.code = "VOICE_NETWORK_ERROR";
  throw networkError;
}

  if (response.status === 401 || response.status === 403) {
    const error = new Error("Voice AI authentication failed.");
    error.code = "VOICE_AUTH_FAILED";
    throw error;
  }

  if (response.status === 429) {
    const error = new Error("Voice AI quota is unavailable.");
    error.code = "VOICE_RATE_LIMITED";
    throw error;
  }

 if (!response.ok) {
  const body = await response.text();
  console.error("[Voice AI]", response.status, body);

  if (response.status === 503) {
    const error = new Error(
      "Voice AI is temporarily busy. Please try again in a moment.",
    );
    error.code = "VOICE_PROVIDER_BUSY";
    throw error;
  }

  const error = new Error("Voice AI returned an error.");
  error.code = "VOICE_PROVIDER_ERROR";
  throw error;
}
  let payload;

  try {
    payload = await response.json();
  } catch {
    const error = new Error("Voice AI returned invalid JSON.");
    error.code = "VOICE_MALFORMED_RESPONSE";
    throw error;
  }

 const rawResponse =
  payload?.result?.response ??
  payload?.result?.content ??
  payload?.result;

const text =
  typeof rawResponse === "string"
    ? rawResponse.trim()
    : JSON.stringify(rawResponse);

if (!text || text === "undefined") {
  throw new Error("Cloudflare AI returned an empty voice response.");
}

  let parsed;

  try {
    parsed = JSON.parse(cleanJsonText(text));
  } catch {
    console.error("[Voice AI] Invalid structured response:", text);

    const error = new Error(
      "Voice AI returned an invalid structured response.",
    );
    error.code = "VOICE_INVALID_JSON";
    throw error;
  }

  return validateVoiceResponse(parsed);
}

export async function handleVoiceAssistantRequest(req, res) {
  const transcript = req.body?.transcript;

  if (typeof transcript !== "string" || !transcript.trim()) {
    return res.status(400).json({
      error: "Voice transcript is required.",
      code: "INVALID_TRANSCRIPT",
    });
  }

  if (transcript.length > 2000) {
    return res.status(400).json({
      error: "Voice transcript is too long.",
      code: "TRANSCRIPT_TOO_LONG",
    });
  }

  try {
    const result = await createVoiceAssistantResponse({
      transcript,
    });

    return res.json(result);
  } catch (error) {
    console.error("[Voice AI]", error);

    return res.status(502).json({
      error:
        error?.message ||
        "Voice AI could not process the request.",
      code: error?.code || "VOICE_ERROR",
    });
  }
}