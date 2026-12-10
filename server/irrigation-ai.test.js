
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

const __dir = dirname(fileURLToPath(import.meta.url));
const clientDir = join(__dir, "../client/src");

const plannerCode = readFileSync(
  join(clientDir, "components/FarmerIrrigationPlanner.jsx"),
  "utf8"
);

const irrigationAiCode = readFileSync(
  join(__dir, "irrigationAi.js"),
  "utf8"
);

describe("AI-Assisted Farmer Irrigation Planner", () => {
  it("preserves the deterministic irrigation engine", () => {
    expect(plannerCode).toContain("buildFarmerIrrigationAdvice");
    expect(plannerCode).toContain("setAdvice(next)");
  });

  it("keeps Gemini explanation separate from deterministic advice", () => {
    expect(plannerCode).toContain("aiState");
    expect(plannerCode).toContain("planner-ai-card");
    expect(plannerCode).toContain("AI-ASSISTED GUIDANCE");
  });

  it("sends the deterministic recommendation to the server endpoint", () => {
    expect(plannerCode).toContain("/api/irrigation-ai");
    expect(plannerCode).toContain("plan: {");
    expect(plannerCode).toContain("recommendation,");
  });

  it("sends field and weather context to the AI explanation layer", () => {
    expect(plannerCode).toContain("fieldInputs:");
    expect(plannerCode).toContain("weather: weather || null");
  });

  it("handles all expected AI response fields", () => {
    expect(plannerCode).toContain("result.action");
    expect(plannerCode).toContain("result.why");
    expect(plannerCode).toContain("result.caution");
  });

  it("keeps deterministic advice available when AI fails", () => {
    expect(plannerCode).toContain("AI assistance is currently unavailable");
    expect(plannerCode).toContain("Your field advice is still available");
    expect(plannerCode).toContain('aiState.status === "error"');
  });

  it("registers the AI endpoint on the server", () => {
    expect(irrigationAiCode).toContain("/api/irrigation-ai");
    expect(irrigationAiCode).toContain("res.json(result)");
  });

  it("uses the server-side Gemini API key", () => {
    expect(irrigationAiCode).toContain("GEMINI_API_KEY");
    expect(irrigationAiCode).not.toContain("VITE_GEMINI");
  });

  it("accepts the deterministic plan from the request body", () => {
    expect(irrigationAiCode).toContain("req.body");
    expect(irrigationAiCode).toContain("plan.recommendation");
  });

  it("does not expose frontend environment variables for Gemini", () => {
    expect(irrigationAiCode).not.toContain("VITE_");
  });
});
