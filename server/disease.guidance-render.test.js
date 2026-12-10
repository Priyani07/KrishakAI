import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DiseaseActionGuidance } from "../client/src/components/DiseaseActionGuidance.jsx";
import {
  VERIFIED_TREATMENT_UNAVAILABLE,
} from "../client/src/services/diseaseGuidance.js";

function renderGuidance(result) {
  return renderToStaticMarkup(
    React.createElement(DiseaseActionGuidance, {
      result,
      onCheckAnother: vi.fn(),
    })
  );
}

describe("Disease post-result guidance rendering", () => {
  it("renders verified Tomato Early Blight guidance and its agricultural source", () => {
    const markup = renderGuidance({
      status: "valid_leaf",
      crop: "tomato",
      diagnosisId: "tomato_early_blight",
      diagnosis: "Tomato Early Blight",
      confidence: 0.84,
      uncertain: false,
      guidanceStatus: "available",
    });

    // Current image-check section
    expect(markup).toContain("IMAGE CHECK");
    expect(markup).toContain("Image quality");

    // Verified disease-specific information
    expect(markup).toContain("SYMPTOMS");
    expect(markup).toContain("What to compare");
    expect(markup).toContain("Affected parts:");
    expect(markup).toContain("Leaves, Stems, Fruit");

    // Practical farmer actions
    expect(markup).toContain("What to do now");
    expect(markup).toContain("What to avoid");
    expect(markup).toContain("Prevent further spread");
    expect(markup).toContain("Treatment guidance");
    expect(markup).toContain("Monitor your crop");
    expect(markup).toContain("When to contact an expert");

    // Verified agricultural source
    expect(markup).toContain("University of Minnesota Extension");
    expect(markup).toContain("Early blight in tomato and potato");
    expect(markup).toContain("reviewed 2024");
    expect(markup).toContain(
      "https://extension.umn.edu/agriculture/specialty-crops/vegetable-farming/disease-management/early-blight-in-tomato-and-potato"
    );

    // Safe treatment policy
    expect(markup).toContain("does not show pesticide products");
    expect(markup).toContain("or tank mixes");

    // Next action
    expect(markup).toContain("Check another image");
  });

  it("renders a safe fallback for an unsupported diagnosis", () => {
    const markup = renderGuidance({
      status: "unsupported",
      crop: "unknown",
      diagnosisId: "unsupported",
      diagnosis: "Unsupported condition",
      confidence: 0.84,
      uncertain: true,
    });

    expect(markup).toContain(VERIFIED_TREATMENT_UNAVAILABLE);
    expect(markup).toContain("outside the application");
    expect(markup).toContain("supported disease taxonomy");
    expect(markup).toContain(
      "Avoid applying disease-specific treatment"
    );

    expect(markup).toContain("Image quality");
    expect(markup).toContain("Check another image");

    expect(markup).not.toContain(
      "University of Minnesota Extension"
    );
  });

  it.each([
    "not_a_plant_image",
    "low_quality",
    "unknown",
  ])("renders image-check guidance for %s results", (status) => {
    const markup = renderGuidance({
      status,
      crop: "unknown",
      diagnosisId: status,
      diagnosis: "Uncertain image result",
      confidence: 0,
      uncertain: true,
    });

    expect(markup).toContain("IMAGE CHECK");
    expect(markup).toContain("Image quality");
    expect(markup).toContain(VERIFIED_TREATMENT_UNAVAILABLE);

    expect(markup).not.toContain("What to compare");
    expect(markup).not.toContain("Prevent further spread");
    expect(markup).not.toContain("University of Minnesota Extension");
  });

  it("suppresses disease-specific guidance for uncertain results", () => {
    const markup = renderGuidance({
      status: "valid_leaf",
      crop: "tomato",
      diagnosisId: "tomato_early_blight",
      diagnosis: "Tomato Early Blight",
      confidence: 0.34,
      uncertain: true,
      guidanceStatus: "available",
    });

    expect(markup).toContain(
      "Uncertain result — treat this as an initial indication"
    );
    expect(markup).toContain(VERIFIED_TREATMENT_UNAVAILABLE);

    expect(markup).not.toContain(
      "University of Minnesota Extension"
    );
    expect(markup).not.toContain("Prevent further spread");
  });

  it("does not show provider treatment as verified agricultural guidance", () => {
    const markup = renderGuidance({
      status: "valid_leaf",
      crop: "tomato",
      diagnosisId: "tomato_unreviewed_condition",
      diagnosis: "Unreviewed tomato condition",
      confidence: 0.82,
      uncertain: false,
      guidanceStatus: "unavailable",
      providerDetails: {
        description: "Provider supplied condition description.",
        treatment: {
          chemical: ["Provider supplied treatment information."],
        },
      },
    });

    expect(markup).toContain(VERIFIED_TREATMENT_UNAVAILABLE);
    expect(markup).toContain(
      "Treatment details are not available from a verified source"
    );

    expect(markup).not.toContain(
      "Provider supplied treatment information."
    );
    expect(markup).not.toContain(
      "University of Minnesota Extension"
    );
  });
});
