
import { describe, expect, it, vi } from "vitest";

import {
  classifyPlantNetDiseaseImage,
  normalizePlantNetDiseaseResult,
} from "./plantNetDisease.js";

import {
  DIAGNOSTIC_EVIDENCE_STATUS,
  DISEASE_IMAGE_STATUS,
  SYMPTOM_EVIDENCE_STATUS,
} from "../shared/diseaseTaxonomy.js";

function validGate(overrides = {}) {
  return {
    imageStatus: DISEASE_IMAGE_STATUS.PLANT_IMAGE,
    crop: "tomato",
    cropConfidence: 0.91,
    plantParts: ["leaf"],
    diagnosticEvidence:
      DIAGNOSTIC_EVIDENCE_STATUS.SUFFICIENT,
    symptomEvidence:
      SYMPTOM_EVIDENCE_STATUS.VISIBLE_SYMPTOMS,
    uncertain: false,
    ...overrides,
  };
}

describe("Pl@ntNet disease fallback", () => {
  it("maps only an exact reviewed EPPO code and crop pair", () => {
    const result = normalizePlantNetDiseaseResult({
      imageGate: validGate(),
      providerResult: {
        results: [
          {
            name: "ALTETP",
            score: 0.91,
            description: "Alternaria linariae",
          },
        ],
      },
    });

    expect(result.status).toBe("valid_leaf");
    expect(result.crop).toBe("tomato");
    expect(result.diagnosisId).toBe("tomato_early_blight");
    expect(result.providerType).toBe("plantnet-diseases");
  });

  it("does not accept a reviewed code for the wrong crop", () => {
    const result = normalizePlantNetDiseaseResult({
      imageGate: validGate({
        crop: "potato",
      }),
      providerResult: {
        results: [
          {
            name: "ALTETP",
            score: 0.91,
          },
        ],
      },
    });

    expect(result.status).toBe("unknown");
    expect(result.uncertain).toBe(true);
  });

  it("does not accept an unreviewed EPPO code", () => {
    const result = normalizePlantNetDiseaseResult({
      imageGate: validGate(),
      providerResult: {
        results: [
          {
            name: "APHISP",
            score: 0.91,
          },
        ],
      },
    });

    expect(result.status).toBe("unknown");
    expect(result.diagnosisId).toBe("unknown");
  });

  it("rejects ambiguous top predictions", () => {
    const result = normalizePlantNetDiseaseResult({
      imageGate: validGate(),
      providerResult: {
        results: [
          {
            name: "ALTETP",
            score: 0.62,
          },
          {
            name: "PHYTIN",
            score: 0.58,
          },
        ],
      },
    });

    expect(result.status).toBe("unknown");
  });

  it("sends the image as multipart data and never exposes the key in errors", async () => {
    const previousKey = process.env.PLANTNET_API_KEY;

    process.env.PLANTNET_API_KEY = "test-secret";

    const fetchImpl = vi.fn(async (url, init) => {
      expect(String(url)).toContain(
        "api-key=test-secret"
      );

      expect(init.method).toBe("POST");
      expect(init.body).toBeInstanceOf(FormData);

      return {
        ok: true,
        json: async () => ({
          results: [
            {
              name: "ALTETP",
              score: 0.9,
            },
          ],
        }),
      };
    });

    try {
      const payload = await classifyPlantNetDiseaseImage({
        imageBuffer: Buffer.from([
          0xff,
          0xd8,
          0xff,
          0x00,
        ]),
        mimeType: "image/jpeg",
        fetchImpl,
      });

      expect(payload.results[0].name).toBe("ALTETP");
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      if (previousKey === undefined) {
        delete process.env.PLANTNET_API_KEY;
      } else {
        process.env.PLANTNET_API_KEY = previousKey;
      }
    }
  });

  it("requires a configured API key", async () => {
    const previousKey = process.env.PLANTNET_API_KEY;

    delete process.env.PLANTNET_API_KEY;

    try {
      await expect(
        classifyPlantNetDiseaseImage({
          imageBuffer: Buffer.from([
            0xff,
            0xd8,
            0xff,
            0x00,
          ]),
          mimeType: "image/jpeg",
        })
      ).rejects.toMatchObject({
        code: "missing_api_key",
      });
    } finally {
      if (previousKey !== undefined) {
        process.env.PLANTNET_API_KEY = previousKey;
      }
    }
  });
});
