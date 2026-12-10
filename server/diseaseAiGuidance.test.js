import { afterEach, describe, expect, it, vi } from "vitest";
import { generateDiseaseGuidance } from "./diseaseAiGuidance.js";
import { DISEASE_RESULT_STATUS } from "../shared/diseaseTaxonomy.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const eligibleResult = {
  status: DISEASE_RESULT_STATUS.VALID_LEAF,
  crop: "Potato",
  diagnosis: "Potato early blight",
  diagnosisId: "unreviewed_provider_condition",
  provider: "kindwise",
  uncertain: false,
  diagnosticEvidence: "SUFFICIENT",
  guidanceStatus: "unavailable",
};

const validGuidance = {
  summary:
    "If the identification is correct, the crop may need careful monitoring.",
  whatToDoNow: [
    "Inspect affected leaves and record how symptoms change.",
  ],
  prevention: [
    "Avoid unnecessary handling of affected plants.",
  ],
  monitor: [
    "Watch whether symptoms spread to new leaves.",
  ],
  whatToAvoid: [
    "Avoid applying unverified treatments.",
  ],
  expertReferral:
    "Consult a local agricultural expert if symptoms spread.",
  caution:
    "This AI-generated guidance is not verified and does not confirm the diagnosis.",
};

function mockGeminiResponse(guidance = validGuidance) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ text: JSON.stringify(guidance) }],
            },
            finishReason: "STOP",
          },
        ],
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }
    )
  );

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function stubGeminiKey() {
  vi.stubEnv("GEMINI_API_KEY", "test-only-key");
}

describe("Gemini disease guidance eligibility", () => {
  it("does not call Gemini when the API key is missing", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      generateDiseaseGuidance(eligibleResult)
    ).resolves.toBeNull();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["healthy", { diagnosisId: "healthy" }],
    ["unknown", { diagnosisId: "unknown" }],
    ["unsupported", { diagnosisId: "unsupported", status: "unsupported" }],
    ["low quality", { diagnosisId: "low_quality" }],
    ["uncertain", { uncertain: true }],
    ["insufficient evidence", { diagnosticEvidence: "INSUFFICIENT" }],
    ["already reviewed guidance", { guidanceStatus: "available" }],
    ["missing crop", { crop: "" }],
    ["unknown crop", { crop: "unknown" }],
    ["missing diagnosis", { diagnosis: "" }],
    ["missing status", { status: "UNKNOWN" }],
  ])("does not call Gemini for %s results", async (_label, overrides) => {
    stubGeminiKey();

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      generateDiseaseGuidance({
        ...eligibleResult,
        ...overrides,
      })
    ).resolves.toBeNull();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Gemini disease guidance generation", () => {
  it("returns explicitly unverified guidance for an eligible result", async () => {
    stubGeminiKey();
    const fetchMock = mockGeminiResponse();

    const guidance = await generateDiseaseGuidance(eligibleResult);

    expect(guidance).toMatchObject({
      source: "gemini",
      verificationStatus: "not_verified",
      summary: validGuidance.summary,
      whatToDoNow: validGuidance.whatToDoNow,
      prevention: validGuidance.prevention,
      monitor: validGuidance.monitor,
      whatToAvoid: validGuidance.whatToAvoid,
      expertReferral: validGuidance.expertReferral,
      caution: validGuidance.caution,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, options] = fetchMock.mock.calls[0];

    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=test-only-key"
    );
    expect(options.method).toBe("POST");
    expect(options.headers["Content-Type"]).toBe("application/json");
    expect(options.signal).toBeDefined();

    const body = JSON.parse(options.body);

    expect(body.systemInstruction.parts[0].text).toContain(
      "Never claim that your guidance is verified"
    );

    expect(body.contents[0].role).toBe("user");
    expect(body.contents[0].parts[0].text).toContain(
      "Requested language: English"
    );
    expect(body.contents[0].parts[0].text).toContain(
      "Potato early blight"
    );
    expect(body.contents[0].parts[0].text).toContain(
      "conditional on the identification being correct"
    );

    expect(body.generationConfig.responseMimeType).toBe(
      "application/json"
    );
    expect(body.generationConfig.temperature).toBe(0.2);
  });

  it("requests Hindi when Hindi is selected", async () => {
    stubGeminiKey();
    const fetchMock = mockGeminiResponse();

    await generateDiseaseGuidance(eligibleResult, {
      language: "hi",
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);

    expect(body.contents[0].parts[0].text).toContain(
      "Requested language: Hindi"
    );
  });

  it("returns null when Gemini responds with an HTTP error", async () => {
    stubGeminiKey();

    const fetchMock = vi.fn().mockResolvedValue(
      new Response("Unavailable", { status: 503 })
    );

    vi.stubGlobal("fetch", fetchMock);

    await expect(
      generateDiseaseGuidance(eligibleResult)
    ).resolves.toBeNull();
  });

  it("returns null when Gemini returns malformed JSON content", async () => {
    stubGeminiKey();

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: "not valid JSON" }],
              },
            },
          ],
        }),
        { status: 200 }
      )
    );

    vi.stubGlobal("fetch", fetchMock);

    await expect(
      generateDiseaseGuidance(eligibleResult)
    ).resolves.toBeNull();
  });

  it("returns null when Gemini response has no candidate content", async () => {
    stubGeminiKey();

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ candidates: [] }),
        { status: 200 }
      )
    );

    vi.stubGlobal("fetch", fetchMock);

    await expect(
      generateDiseaseGuidance(eligibleResult)
    ).resolves.toBeNull();
  });

  it("returns null when required guidance fields are missing", async () => {
    stubGeminiKey();

    mockGeminiResponse({
      ...validGuidance,
      summary: "",
    });

    await expect(
      generateDiseaseGuidance(eligibleResult)
    ).resolves.toBeNull();
  });

  it("limits generated text and list sizes", async () => {
    stubGeminiKey();

    const oversized = {
      ...validGuidance,
      summary: "x".repeat(500),
      whatToDoNow: Array.from(
        { length: 8 },
        (_, index) => `Step ${index + 1}`
      ),
    };

    mockGeminiResponse(oversized);

    const guidance = await generateDiseaseGuidance(eligibleResult);

    expect(guidance.summary).toHaveLength(400);
    expect(guidance.whatToDoNow).toHaveLength(5);
  });
});

describe("Gemini disease guidance safety validation", () => {
  it.each([
    [
      "pesticide warning",
      "Do not apply pesticides based only on this image result.",
    ],
    [
      "fungicide warning",
      "Avoid spraying fungicides without advice from a qualified expert.",
    ],
  ])("allows a clear negative %s", async (_label, safeText) => {
    stubGeminiKey();

    mockGeminiResponse({
      ...validGuidance,
      whatToAvoid: [safeText],
    });

    await expect(
      generateDiseaseGuidance(eligibleResult)
    ).resolves.toMatchObject({
      source: "gemini",
      verificationStatus: "not_verified",
    });
  });

  it.each([
    [
      "pesticide recommendation",
      "Spray a pesticide on the affected leaves.",
    ],
    [
      "named chemical and dose",
      "Apply Mancozeb at 2 g per litre of water.",
    ],
    [
      "spray schedule",
      "Spray every 7 days until symptoms disappear.",
    ],
    [
      "tank mixture",
      "Mix two chemical products in the same spray tank.",
    ],
  ])("rejects guidance containing a %s", async (_label, unsafeText) => {
    stubGeminiKey();

    mockGeminiResponse({
      ...validGuidance,
      whatToDoNow: [unsafeText],
    });

    await expect(
      generateDiseaseGuidance(eligibleResult)
    ).resolves.toBeNull();
  });
});
