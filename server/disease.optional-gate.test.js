import { describe, expect, it, vi } from "vitest";
import { inferDisease } from "./disease.js";
import { DiseaseVisionProviderError } from "./diseaseProvider.js";

const providerResult = {
  isPlant: true,
  isPlantProbability: 0.99,
  crop: { id: "provider-crop", name: "wheat", probability: 0.91 },
  disease: { id: "provider-disease", name: "leaf rust", probability: 0.82 },
};

describe("mandatory Disease image gate", () => {
  it("does not allow Kindwise to run when the Gemini image gate is disabled", async () => {
    const gate = vi.fn();
    const classifyProvider = vi.fn().mockResolvedValue(providerResult);

    await expect(
      inferDisease(Buffer.from("image"), "image/jpeg", {
        useImageGate: false,
        evaluateImageGate: gate,
        classifyProvider,
      }),
    ).rejects.toThrow("The mandatory image gate returned no result.");

    expect(gate).toHaveBeenCalledTimes(1);
    expect(classifyProvider).not.toHaveBeenCalled();
  });

  it("runs the Gemini image gate before Kindwise", async () => {
    const order = [];

    const result = await inferDisease(Buffer.from("image"), "image/jpeg", {
      useImageGate: true,
      evaluateImageGate: async () => {
        order.push("gate");
        return {
          imageStatus: "PLANT_IMAGE",
          crop: "maize",
          cropConfidence: 0.9,
          plantParts: ["leaf"],
          diagnosticEvidence: "SUFFICIENT",
          symptomEvidence: "VISIBLE_SYMPTOMS",
          uncertain: false,
          note: "",
        };
      },
      classifyProvider: async () => {
        order.push("kindwise");
        return {
          ...providerResult,
          crop: { id: "corn-id", name: "corn", probability: 0.9 },
          disease: { id: "unreviewed", name: "corn rust", probability: 0.8 },
        };
      },
    });

    expect(order).toEqual(["gate", "kindwise"]);
    expect(result.crop).toBe("corn");
  });
});


describe("temporary Gemini image gate failures", () => {
  it("calls Kindwise after a Gemini timeout but returns an unconfirmed result", async () => {
    const classifyProvider = vi.fn().mockResolvedValue(providerResult);

    const result = await inferDisease(Buffer.from("image"), "image/jpeg", {
      evaluateImageGate: async () => {
        throw new DiseaseVisionProviderError("timeout", "Gemini timed out.");
      },
      classifyProvider,
    });

    expect(classifyProvider).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("unknown");
    expect(result.note).toMatch(/not confirmed/i);
  });

  it("does not bypass Gemini authentication failures", async () => {
    const classifyProvider = vi.fn().mockResolvedValue(providerResult);

    await expect(
      inferDisease(Buffer.from("image"), "image/jpeg", {
        evaluateImageGate: async () => {
          throw new DiseaseVisionProviderError(
            "authentication_failed",
            "Gemini authentication failed."
          );
        },
        classifyProvider,
      }),
    ).rejects.toThrow("Gemini authentication failed.");

    expect(classifyProvider).not.toHaveBeenCalled();
  });
});
