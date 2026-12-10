
import {
  DISEASE_RESULT_STATUS,
  SYMPTOM_EVIDENCE_STATUS,
} from "../shared/diseaseTaxonomy.js";

import { getSupportedCrop } from "../shared/supportedCrops.js";

const MIN_GEMINI_CROP_CONFIDENCE = 0.5;
const MIN_KINDWISE_CROP_CONFIDENCE = 0.5;

const UNKNOWN_POLICY_NOTE =
  "The crop or condition could not be confirmed consistently enough for a reliable result. Please upload a focused photo of the affected part and verify the condition with an agricultural expert or laboratory before treatment.";

const CROP_CONFLICT_NOTE =
  "The crop identification from the image does not agree with the provider result, so no disease conclusion is shown. Please upload a focused photo of the affected part.";

const LOW_CONFIDENCE_NOTE =
  "Crop identification confidence is too low for a reliable result. Please upload a clearer image showing the crop and affected plant part.";

const HEALTH_CONFLICT_NOTE =
  "No visible symptoms were confirmed in the image, so a disease indication is not shown. Continue monitoring and upload a clear symptom photo if the crop condition changes.";

const PART_EVIDENCE_NOTE =
  "The visible plant part is not yet verified as sufficient for this crop's reviewed condition. Please upload a clear close-up of the affected part.";

const LEAF_STEM_PARTS = [
  "leaf",
  "stem",
  "whole_plant",
  "multiple_parts",
];

const LEAF_STEM_FRUIT_PARTS = [
  "leaf",
  "stem",
  "fruit",
  "whole_plant",
  "multiple_parts",
];

export const CROP_ACCEPTANCE_POLICY = Object.freeze({
  apple: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },
  banana: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },
  barley: { supportedPlantParts: LEAF_STEM_PARTS },
  cassava: { supportedPlantParts: LEAF_STEM_PARTS },
  citrus: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },
  cocoa: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },
  coffee: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },

  corn: {
    supportedPlantParts: [
      "leaf",
      "cob",
      "whole_plant",
      "multiple_parts",
    ],
  },

  cotton: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },
  cucumber: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },
  eggplant: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },
  garlic: { supportedPlantParts: LEAF_STEM_PARTS },
  grapevine: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },
  oil_palm: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },
  onion: { supportedPlantParts: LEAF_STEM_PARTS },
  oat: { supportedPlantParts: LEAF_STEM_PARTS },
  potato: { supportedPlantParts: ["leaf"] },
  rice: { supportedPlantParts: LEAF_STEM_PARTS },

  soybean: {
    supportedPlantParts: [
      "leaf",
      "stem",
      "pod",
      "whole_plant",
      "multiple_parts",
    ],
  },

  sugarcane: { supportedPlantParts: LEAF_STEM_PARTS },
  tea: { supportedPlantParts: LEAF_STEM_PARTS },
  tobacco: { supportedPlantParts: LEAF_STEM_PARTS },
  tomato: { supportedPlantParts: LEAF_STEM_FRUIT_PARTS },
  wheat: { supportedPlantParts: LEAF_STEM_PARTS },
});

export function canonicalizeCropName(value) {
  return getSupportedCrop(value)?.id || "unknown";
}

function hasValidConfidence(value, minimum) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= minimum &&
    value <= 1
  );
}

export function evaluateCropSpecificAcceptance({
  normalizedResult,
  imageGate,
  providerResult,
}) {
  const gateCrop = canonicalizeCropName(imageGate?.crop);
  const providerCrop = canonicalizeCropName(providerResult?.crop?.name);
  const normalizedCrop = canonicalizeCropName(normalizedResult?.crop);

  const policy = CROP_ACCEPTANCE_POLICY[gateCrop];

  if (!policy) {
    return {
      accepted: false,
      reason: UNKNOWN_POLICY_NOTE,
      reasonCode: "crop_outside_supported_scope",
    };
  }

  // Validate both crop confidence scores independently.
  if (
    !hasValidConfidence(
      imageGate?.cropConfidence,
      MIN_GEMINI_CROP_CONFIDENCE
    ) ||
    !hasValidConfidence(
      providerResult?.crop?.probability,
      MIN_KINDWISE_CROP_CONFIDENCE
    )
  ) {
    return {
      accepted: false,
      reason: LOW_CONFIDENCE_NOTE,
      reasonCode: "low_crop_confidence",
    };
  }

  const cropMatches =
    gateCrop !== "unknown" &&
    providerCrop !== "unknown" &&
    normalizedCrop !== "unknown" &&
    providerCrop === gateCrop &&
    normalizedCrop === gateCrop;

  if (!cropMatches) {
    return {
      accepted: false,
      reason: CROP_CONFLICT_NOTE,
      reasonCode: "crop_mismatch",
    };
  }

  const hasSupportedPart =
    Array.isArray(imageGate?.plantParts) &&
    policy.supportedPlantParts.some((part) =>
      imageGate.plantParts.includes(part)
    );

  if (!hasSupportedPart) {
    return {
      accepted: false,
      reason: PART_EVIDENCE_NOTE,
      reasonCode: "unsupported_plant_part",
    };
  }

  const symptomEvidence =
    imageGate?.symptomEvidence || SYMPTOM_EVIDENCE_STATUS.UNCLEAR;

  if (
    normalizedResult?.status ===
    DISEASE_RESULT_STATUS.HEALTHY_OR_NO_VISIBLE_DISEASE
  ) {
    return symptomEvidence ===
      SYMPTOM_EVIDENCE_STATUS.NO_VISIBLE_SYMPTOMS
      ? {
          accepted: true,
          reason: null,
          reasonCode: null,
        }
      : {
          accepted: false,
          reason: HEALTH_CONFLICT_NOTE,
          reasonCode: "healthy_conflicts_with_visible_or_unclear_symptoms",
        };
  }

  if (
    symptomEvidence !== SYMPTOM_EVIDENCE_STATUS.VISIBLE_SYMPTOMS
  ) {
    return {
      accepted: false,
      reason: HEALTH_CONFLICT_NOTE,
      reasonCode: "disease_without_visible_symptoms",
    };
  }

  return {
    accepted: true,
    reason: null,
    reasonCode: null,
  };
}
