
import Busboy from "busboy";

import {
  ACTIVE_DISEASE_PROVIDER,
  GEMINI_DISEASE_PROVIDER,
  classifyDiseaseImageWithVisionLLM,
  DiseaseVisionProviderError,
} from "./diseaseProvider.js";

import {
  KindwiseCropHealthError,
  classifyKindwiseCropHealthImage,
} from "./kindwiseCropHealth.js";

import {
  PlantNetDiseaseError,
  classifyPlantNetDiseaseImage,
  normalizePlantNetDiseaseResult,
} from "./plantNetDisease.js";

import {
  DiseaseImageGateError,
  evaluateDiseaseImageGate,
  safeGateResult,
} from "./diseaseImageGate.js";

import { evaluateCropSpecificAcceptance } from "./diseaseAcceptancePolicy.js";

import { getSupportedCrop } from "../shared/supportedCrops.js";

import {
  DIAGNOSTIC_EVIDENCE_STATUS,
  DISEASE_IMAGE_STATUS,
  DISEASE_KNOWLEDGE_BASE,
  DISEASE_RESULT_STATUS,
  getAllowedInferenceDiagnosisIds,
  getAllowedInferenceLabels,
  getAllowedInferenceStatuses,
  getDiseaseKnowledge,
  getDiseaseKnowledgeByModelLabel,
  getKnownCrops,
  getSpecialResultByStatus,
  SYMPTOM_EVIDENCE_STATUS,
  VERIFIED_TREATMENT_UNAVAILABLE,
} from "../shared/diseaseTaxonomy.js";

import {
  KINDWISE_CROP_HEALTH_PROVIDER_NAME,
  getReviewedKindwiseDiseaseMapping,
  isVerifiedKindwiseHealthyClassId,
} from "../shared/kindwiseDiseaseMappings.js";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const DISEASE_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

const MIN_KINDWISE_CROP_CONFIDENCE = 0.5;
const MIN_GEMINI_CROP_CONFIDENCE = 0.5;

// Pl@ntNet fallback is permitted only for temporary Kindwise service failures.
const FALLBACK_KINDWISE_ERROR_CODES = new Set([
  "timeout",
  "network_error",
  "provider_unavailable",
  "rate_limited",
]);

const SUPPORTED_CROPS = getKnownCrops();
const ALLOWED_DIAGNOSIS_IDS = getAllowedInferenceDiagnosisIds();
const ALLOWED_STATUSES = getAllowedInferenceStatuses();
const ALLOWED_LABELS = getAllowedInferenceLabels();

function extractText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";

  return content
    .filter((part) => part?.type === "text")
    .map((part) => part.text)
    .join("\n");
}

function normalizeIdentifiedCropName(crop) {
  if (typeof crop !== "string" || !crop.trim()) {
    return "unknown";
  }

  const normalized = crop.trim().toLowerCase().replace(/\s+/g, " ");

  return normalized === "unknown" ? "unknown" : normalized;
}

function hasValidCropConfidence(confidence) {
  return (
    typeof confidence === "number" &&
    Number.isFinite(confidence) &&
    confidence >= MIN_GEMINI_CROP_CONFIDENCE &&
    confidence <= 1
  );
}

export function safeSpecialResult(
  status = DISEASE_RESULT_STATUS.UNKNOWN,
  confidence = 0,
  metadata = {}
) {
  const specialResult =
    getSpecialResultByStatus(status) ||
    getSpecialResultByStatus(DISEASE_RESULT_STATUS.UNKNOWN);

  return {
    provider: metadata.provider || DISEASE_MODEL,
    providerType: metadata.providerType || GEMINI_DISEASE_PROVIDER,
    status: specialResult.status,
    crop: metadata.crop || "unknown",
    diagnosisId: specialResult.diagnosisId,
    diagnosis: specialResult.displayName,
    confidence,
    uncertain: true,
    note: specialResult.note,

    ...(metadata.providerClassId
      ? { providerClassId: metadata.providerClassId }
      : {}),

    ...(metadata.providerClassName
      ? { providerClassName: metadata.providerClassName }
      : {}),

    ...(typeof metadata.providerConfidence === "number"
      ? { providerConfidence: metadata.providerConfidence }
      : {}),

    ...(metadata.providerCropClassId
      ? { providerCropClassId: metadata.providerCropClassId }
      : {}),

    ...(metadata.providerCropName
      ? { providerCropName: metadata.providerCropName }
      : {}),

    ...(metadata.guidanceStatus
      ? { guidanceStatus: metadata.guidanceStatus }
      : {}),

    ...(typeof metadata.cropConfidence === "number"
      ? { cropConfidence: metadata.cropConfidence }
      : {}),

    ...(typeof metadata.imageGateCropConfidence === "number"
      ? { imageGateCropConfidence: metadata.imageGateCropConfidence }
      : {}),

    ...(Array.isArray(metadata.plantParts)
      ? { plantParts: metadata.plantParts }
      : {}),

    ...(metadata.diagnosticEvidence
      ? { diagnosticEvidence: metadata.diagnosticEvidence }
      : {}),

    ...(metadata.symptomEvidence
      ? { symptomEvidence: metadata.symptomEvidence }
      : {}),

    ...(metadata.imageStatus
      ? { imageStatus: metadata.imageStatus }
      : {}),
  };
}

function knownOrUnknownCrop(crop) {
  return getSupportedCrop(crop)?.id || "unknown";
}

export function isSupportedImageSignature(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;

  if (mimeType === "image/jpeg") {
    return (
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    );
  }

  if (mimeType === "image/png") {
    return (
      buffer.length >= 8 &&
      buffer
        .subarray(0, 8)
        .equals(
          Buffer.from([
            0x89, 0x50, 0x4e, 0x47,
            0x0d, 0x0a, 0x1a, 0x0a,
          ])
        )
    );
  }

  if (mimeType === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }

  return false;
}

function supportedTaxonomyPrompt() {
  return DISEASE_KNOWLEDGE_BASE
    .map(
      (entry) =>
        `${entry.crop} / ${entry.diagnosisId} / labels: ${entry.acceptedModelLabels
          .map((label) => `"${label}"`)
          .join(" or ")}`
    )
    .join("; ");
}

export function parseInferenceResponse(response) {
  const content = extractText(
    response?.choices?.[0]?.message?.content
  );

  if (!content) {
    throw new Error("Disease detection returned an empty response.");
  }

  let parsed;

  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("Disease detection returned an invalid response.");
  }

  if (
    typeof parsed.status !== "string" ||
    typeof parsed.diagnosis !== "string" ||
    !parsed.diagnosis.trim()
  ) {
    throw new Error("Disease detection returned an invalid response.");
  }

  if (
    typeof parsed.crop !== "string" ||
    typeof parsed.diagnosisId !== "string"
  ) {
    throw new Error("Disease detection returned an invalid response.");
  }

  if (
    typeof parsed.confidence !== "number" ||
    !Number.isFinite(parsed.confidence) ||
    parsed.confidence < 0 ||
    parsed.confidence > 1
  ) {
    throw new Error("Disease detection returned an invalid confidence value.");
  }

  if (typeof parsed.uncertain !== "boolean") {
    throw new Error("Disease detection returned an invalid uncertainty value.");
  }

  if (
    !ALLOWED_STATUSES.includes(parsed.status) ||
    !ALLOWED_DIAGNOSIS_IDS.includes(parsed.diagnosisId) ||
    !ALLOWED_LABELS.includes(parsed.diagnosis)
  ) {
    return safeSpecialResult(
      DISEASE_RESULT_STATUS.UNKNOWN,
      parsed.confidence
    );
  }

  if (parsed.status !== DISEASE_RESULT_STATUS.VALID_LEAF) {
    const specialResult = getSpecialResultByStatus(parsed.status);

    if (
      !specialResult ||
      parsed.diagnosisId !== specialResult.diagnosisId ||
      parsed.diagnosis !== specialResult.displayName ||
      (specialResult.requiresUncertain && parsed.uncertain !== true) ||
      (
        parsed.status ===
          DISEASE_RESULT_STATUS.HEALTHY_OR_NO_VISIBLE_DISEASE &&
        parsed.uncertain === true
      )
    ) {
      return safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        parsed.confidence
      );
    }

    return {
      provider: DISEASE_MODEL,
      providerType: GEMINI_DISEASE_PROVIDER,
      status: specialResult.status,
      crop: specialResult.allowsKnownCrop
        ? knownOrUnknownCrop(parsed.crop)
        : "unknown",
      diagnosisId: specialResult.diagnosisId,
      diagnosis: specialResult.displayName,
      confidence: parsed.confidence,
      uncertain: specialResult.requiresUncertain ? true : false,
      note: specialResult.note,
    };
  }

  const requestedDiagnosis = getDiseaseKnowledge(parsed.diagnosisId);

  const labelDiagnosis = getDiseaseKnowledgeByModelLabel(
    parsed.diagnosis,
    parsed.crop
  );

  const cropMatches =
    requestedDiagnosis &&
    getSupportedCrop(parsed.crop)?.id === requestedDiagnosis.crop;

  if (
    !requestedDiagnosis ||
    !labelDiagnosis ||
    labelDiagnosis.diagnosisId !== requestedDiagnosis.diagnosisId ||
    !cropMatches ||
    parsed.uncertain
  ) {
    return safeSpecialResult(
      DISEASE_RESULT_STATUS.UNKNOWN,
      parsed.confidence
    );
  }

  return {
    provider: DISEASE_MODEL,
    providerType: GEMINI_DISEASE_PROVIDER,
    status: DISEASE_RESULT_STATUS.VALID_LEAF,
    crop: requestedDiagnosis.crop,
    diagnosisId: requestedDiagnosis.diagnosisId,
    diagnosis: requestedDiagnosis.displayName,
    confidence: parsed.confidence,
    uncertain: parsed.uncertain,
    note:
      typeof parsed.note === "string" && parsed.note.trim()
        ? parsed.note.trim()
        : "AI-based detection is an initial indication, not a substitute for laboratory or expert diagnosis.",
  };
}

export async function inferDiseaseWithVisionLLM(buffer, mimeType) {
  const imageUrl = `data:${mimeType};base64,${buffer.toString("base64")}`;

  const response = await classifyDiseaseImageWithVisionLLM({
    model: DISEASE_MODEL,
    imageUrl,

    systemPrompt: `You are a cautious vision LLM providing an initial crop-health indication, not a trained agricultural classifier or a treatment authority. First assess whether the image visibly contains a plant or leaf, whether enough leaf area is visible, whether image quality is usable, and whether visible symptoms are distinguishable. Then return exactly one controlled outcome. The only supported disease records are: ${supportedTaxonomyPrompt()}. Use status "valid_leaf" only when the image is a usable leaf/plant image and one supported disease record matches. Use "healthy_or_no_visible_disease" only when a usable plant/leaf image shows no visible disease and you are not uncertain. Use "low_quality" when leaf detail or image quality is insufficient. Use "not_a_plant_image" when the image does not show a plant/leaf area. Use "unsupported" when the visible condition or crop is outside the supported taxonomy. Use "unknown" when symptoms are ambiguous, evidence is insufficient, or the disease cannot be safely distinguished. Do not force a disease choice. Never invent disease names, guidance, pesticide, or fertilizer instructions.`,

    userPrompt:
      "Perform the image validity gate and controlled classification. Return only the structured fields.",

    responseFormat: {
      type: "json_schema",
      json_schema: {
        name: "plant_disease_detection",
        strict: true,
        schema: {
          type: "object",
          properties: {
            status: { type: "string", enum: ALLOWED_STATUSES },
            crop: {
              type: "string",
              enum: [...SUPPORTED_CROPS, "unknown"],
            },
            diagnosisId: {
              type: "string",
              enum: ALLOWED_DIAGNOSIS_IDS,
            },
            diagnosis: {
              type: "string",
              enum: ALLOWED_LABELS,
            },
            confidence: {
              type: "number",
              minimum: 0,
              maximum: 1,
            },
            uncertain: { type: "boolean" },
            note: { type: "string" },
          },
          required: [
            "status",
            "crop",
            "diagnosisId",
            "diagnosis",
            "confidence",
            "uncertain",
            "note",
          ],
          additionalProperties: false,
        },
      },
    },
  });

  return parseInferenceResponse(response);
}

export function normalizeKindwiseCropHealthResult(providerResult) {
  const baseMetadata = {
    provider: KINDWISE_CROP_HEALTH_PROVIDER_NAME,
    providerType: ACTIVE_DISEASE_PROVIDER,
  };

  if (!providerResult?.isPlant) {
    return safeSpecialResult(
      DISEASE_RESULT_STATUS.NOT_A_PLANT_IMAGE,
      providerResult?.isPlantProbability || 0,
      baseMetadata
    );
  }

  const providerClassId = providerResult.disease?.id;
  const providerCropClassId = providerResult.crop?.id;
  const providerCropName = providerResult.crop?.name || "unknown";
  const cropConfidence = providerResult.crop?.probability;
  const supportedCrop = getSupportedCrop(providerCropName);

  const metadata = {
    ...baseMetadata,
    providerClassId,
    providerClassName: providerResult.disease?.name,
    ...(providerCropClassId ? { providerCropClassId } : {}),
    ...(providerCropName !== "unknown" ? { providerCropName } : {}),
    crop: supportedCrop?.id || "unknown",
    ...(typeof cropConfidence === "number" ? { cropConfidence } : {}),
    imageStatus: DISEASE_IMAGE_STATUS.PLANT_IMAGE,
    diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.SUFFICIENT,
    symptomEvidence: SYMPTOM_EVIDENCE_STATUS.UNCLEAR,
  };

  if (
    !supportedCrop ||
    typeof cropConfidence !== "number" ||
    !Number.isFinite(cropConfidence) ||
    cropConfidence < MIN_KINDWISE_CROP_CONFIDENCE ||
    cropConfidence > 1
  ) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        0,
        {
          ...metadata,
          crop: "unknown",
          providerConfidence: providerResult.disease?.probability,
          diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.INSUFFICIENT,
        }
      ),
      note: !supportedCrop
        ? "The crop could not be matched to Krishak's officially supported 23 crops. Please upload a clearer image of a supported crop."
        : "The crop identification confidence is too low to provide a reliable disease result. Please upload a clearer image showing the crop and affected plant part.",
    };
  }

  const diseaseConfidence = providerResult.disease?.probability;

  if (
    typeof diseaseConfidence !== "number" ||
    !Number.isFinite(diseaseConfidence) ||
    diseaseConfidence < 0 ||
    diseaseConfidence > 1
  ) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        0,
        {
          ...metadata,
          crop: "unknown",
          diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.INSUFFICIENT,
        }
      ),
      note: "The disease provider returned an invalid confidence value. No diagnosis can be confirmed.",
    };
  }

  const providerDetails = providerResult.disease?.details;

  const providerGuidanceMetadata =
    providerDetails &&
    typeof providerDetails === "object" &&
    !Array.isArray(providerDetails)
      ? { providerDetails }
      : {};

  if (isVerifiedKindwiseHealthyClassId(providerClassId)) {
    const healthy = getSpecialResultByStatus(
      DISEASE_RESULT_STATUS.HEALTHY_OR_NO_VISIBLE_DISEASE
    );

    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.HEALTHY_OR_NO_VISIBLE_DISEASE,
        diseaseConfidence,
        metadata
      ),
      uncertain: false,
      note: healthy.note,
    };
  }

  const mapping = getReviewedKindwiseDiseaseMapping({
    providerDiseaseClassId: providerClassId,
    providerCropClassId,
  });

  if (mapping) {
    const knowledge = getDiseaseKnowledge(mapping.canonicalDiagnosisId);

    if (!knowledge) {
      throw new KindwiseCropHealthError(
        "mapping_error",
        "The reviewed Kindwise mapping is incomplete."
      );
    }

    const guidanceStatus =
      knowledge.treatmentGuidance === VERIFIED_TREATMENT_UNAVAILABLE
        ? "unavailable"
        : "available";

    return {
      ...metadata,
      ...providerGuidanceMetadata,
      status: DISEASE_RESULT_STATUS.VALID_LEAF,
      crop: knowledge.crop,
      diagnosisId: knowledge.diagnosisId,
      diagnosis: knowledge.displayName,
      confidence: diseaseConfidence,
      uncertain: false,
      guidanceStatus,
      note: "Kindwise crop.health provided an initial image-based indication. Review the source-backed guidance and seek expert confirmation before treatment.",
    };
  }

  return {
    ...metadata,
    ...providerGuidanceMetadata,
    status: DISEASE_RESULT_STATUS.VALID_LEAF,
    crop: supportedCrop.id,
    diagnosisId: "unreviewed_provider_condition",
    diagnosis:
      typeof providerResult.disease?.name === "string" &&
      providerResult.disease.name.trim()
        ? providerResult.disease.name.trim()
        : "Unreviewed provider condition",
    confidence: diseaseConfidence,
    uncertain: false,
    guidanceStatus: "unavailable",
    note: "Disease detected, but detailed treatment guidance from a verified agricultural source is not yet available for this condition. Krishak has not reviewed a treatment recommendation for it. Provider-supplied information, when available, is shown separately and should be verified locally before treatment.",
  };
}

export function normalizeDiseaseImageGateResult({
  imageGate,
  providerResult,
}) {
  const gateCrop = getSupportedCrop(imageGate.crop);
  const identifiedCropName = normalizeIdentifiedCropName(imageGate.crop);
  const gateCropConfidence = imageGate.cropConfidence;

  const gateMetadata = {
    crop: gateCrop?.id || "unknown",
    ...(typeof gateCropConfidence === "number"
      ? { imageGateCropConfidence: gateCropConfidence }
      : {}),
    plantParts: imageGate.plantParts,
    diagnosticEvidence: imageGate.diagnosticEvidence,
    symptomEvidence: imageGate.symptomEvidence,
    imageStatus: imageGate.imageStatus,
  };

  if (imageGate.imageStatus === DISEASE_IMAGE_STATUS.NON_PLANT_IMAGE) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.NOT_A_PLANT_IMAGE,
        0,
        gateMetadata
      ),
      note: "This image does not appear to contain a crop or plant. Please upload a clear photo of the plant or affected plant part.",
    };
  }

  if (imageGate.imageStatus === DISEASE_IMAGE_STATUS.LOW_QUALITY_IMAGE) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.LOW_QUALITY,
        0,
        gateMetadata
      ),
      note: "The image quality is not sufficient for reliable diagnosis. Please upload a clearer photo in good lighting.",
    };
  }

  if (imageGate.imageStatus === DISEASE_IMAGE_STATUS.AMBIGUOUS_IMAGE) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        0,
        gateMetadata
      ),
      note: "There is not enough visible evidence to identify the crop condition reliably. Please upload a clearer photo of the affected part, ideally showing the symptoms close-up.",
    };
  }

  // Do not accept an uncertain image-gate result.
  if (imageGate.uncertain === true) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        0,
        {
          ...gateMetadata,
          crop: "unknown",
          diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.INSUFFICIENT,
        }
      ),
      note: "The image validation system reported uncertainty. Please upload a clearer image showing the crop and affected plant part.",
    };
  }

  // Crop identification is independent from the disease support registry.
  if (
    identifiedCropName === "unknown" ||
    !hasValidCropConfidence(gateCropConfidence)
  ) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        0,
        {
          ...gateMetadata,
          crop: "unknown",
          diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.INSUFFICIENT,
        }
      ),
      note: "The crop could not be identified with sufficient confidence. Please upload a clearer image.",
    };
  }

  // A recognizable crop outside the disease registry can still be identified.
  // No disease diagnosis or treatment is claimed for unsupported crops.
  if (!gateCrop) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        0,
        {
          ...gateMetadata,
          crop: identifiedCropName,
          cropConfidence: gateCropConfidence,
          imageGateCropConfidence: gateCropConfidence,
          diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.INSUFFICIENT,
        }
      ),
      note: "Crop identified, but verified disease detection is not currently available for this crop.",
    };
  }

  if (!providerResult) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        0,
        {
          ...gateMetadata,
          crop: gateCrop.id,
          cropConfidence: gateCropConfidence,
          diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.INSUFFICIENT,
        }
      ),
      note: "The primary crop-health provider did not return a usable result. Please try again later.",
    };
  }

  const normalized = normalizeKindwiseCropHealthResult(providerResult);

  // A low-confidence or unsupported Kindwise crop must remain unknown.
  // Never replace it with Gemini's crop identification.
  if (normalized.crop === "unknown") {
    return {
      ...normalized,
      crop: "unknown",
      imageGateCropConfidence: gateCropConfidence,
      plantParts: imageGate.plantParts,
      imageStatus: imageGate.imageStatus,
      diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.INSUFFICIENT,
      symptomEvidence: imageGate.symptomEvidence,
      uncertain: true,
    };
  }

  // Both systems must independently identify the same supported crop.
  if (normalized.crop !== gateCrop.id) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        0,
        {
          provider: normalized.provider,
          providerType: normalized.providerType,
          providerClassId: normalized.providerClassId,
          providerClassName: normalized.providerClassName,
          providerConfidence: normalized.confidence,
          providerCropClassId: normalized.providerCropClassId,
          providerCropName: normalized.providerCropName,
          crop: "unknown",
          cropConfidence: normalized.cropConfidence,
          imageGateCropConfidence: gateCropConfidence,
          plantParts: imageGate.plantParts,
          diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.INSUFFICIENT,
          symptomEvidence: imageGate.symptomEvidence,
          imageStatus: imageGate.imageStatus,
        }
      ),
      note: "The image gate and Kindwise identified different crops. A reliable diagnosis cannot be provided. Please upload a clearer image.",
    };
  }

  // Preserve Kindwise crop confidence. Gemini confidence is separate metadata.
  const normalizedWithGate = {
    ...normalized,
    crop: normalized.crop,
    cropConfidence: normalized.cropConfidence,
    imageGateCropConfidence: gateCropConfidence,
    plantParts: imageGate.plantParts,
    imageStatus: imageGate.imageStatus,
    diagnosticEvidence: imageGate.diagnosticEvidence,
    symptomEvidence: imageGate.symptomEvidence,
  };

  if (
    imageGate.diagnosticEvidence !==
    DIAGNOSTIC_EVIDENCE_STATUS.SUFFICIENT
  ) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        0,
        {
          provider: normalized.provider,
          providerType: normalized.providerType,
          providerClassId: normalized.providerClassId,
          providerClassName: normalized.providerClassName,
          providerCropClassId: normalized.providerCropClassId,
          providerCropName: normalized.providerCropName,
          crop: gateCrop.id,
          cropConfidence: normalized.cropConfidence,
          imageGateCropConfidence: gateCropConfidence,
          plantParts: imageGate.plantParts,
          diagnosticEvidence: imageGate.diagnosticEvidence,
          symptomEvidence: imageGate.symptomEvidence,
          imageStatus: imageGate.imageStatus,
        }
      ),
      note: "There is not enough visible evidence to identify the crop condition reliably. Please upload a clearer photo of the affected part.",
    };
  }

  const acceptance = evaluateCropSpecificAcceptance({
    normalizedResult: normalizedWithGate,
    imageGate,
    providerResult,
  });

  if (!acceptance.accepted) {
    return {
      ...safeSpecialResult(
        DISEASE_RESULT_STATUS.UNKNOWN,
        0,
        {
          provider: normalized.provider,
          providerType: normalized.providerType,
          providerClassId: normalized.providerClassId,
          providerClassName: normalized.providerClassName,
          providerConfidence: normalized.confidence,
          providerCropClassId: normalized.providerCropClassId,
          providerCropName: normalized.providerCropName,
          crop: gateCrop.id,
          cropConfidence: normalized.cropConfidence,
          imageGateCropConfidence: gateCropConfidence,
          plantParts: imageGate.plantParts,
          diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.INSUFFICIENT,
          symptomEvidence: imageGate.symptomEvidence,
          imageStatus: imageGate.imageStatus,
        }
      ),
      note: acceptance.reason,
    };
  }

  return normalizedWithGate;
}




export async function inferDisease(buffer, mimeType, options = {}) {
  const classifyProvider =
    options.classifyProvider || classifyKindwiseCropHealthImage;

  const classifyPlantNet =
    options.classifyPlantNet || classifyPlantNetDiseaseImage;

  const evaluateImageGate =
    options.evaluateImageGate || evaluateDiseaseImageGate;

  const hasKindwiseKey =
    Boolean(process.env.KINDWISE_API_KEY) ||
    Boolean(options.classifyProvider);

  const hasPlantNetKey =
    Boolean(process.env.PLANTNET_API_KEY) ||
    Boolean(options.classifyPlantNet);

  // PlantNet is secondary and must also pass image validation.
  const runPlantNetFallback = async (validatedGate = null) => {
    if (
      !hasPlantNetKey ||
      (mimeType !== "image/jpeg" && mimeType !== "image/png")
    ) {
      throw new KindwiseCropHealthError(
        "missing_api_key",
        "No compatible secondary disease provider is configured."
      );
    }

    const imageGate =
      validatedGate ||
      await evaluateImageGate({
        imageBuffer: buffer,
        mimeType,
      });

    if (!imageGate) {
      throw new DiseaseImageGateError(
        "malformed_response",
        "The mandatory image gate returned no result."
      );
    }

    if (imageGate.imageStatus !== DISEASE_IMAGE_STATUS.PLANT_IMAGE) {
      return normalizeDiseaseImageGateResult({
        imageGate,
        providerResult: null,
      });
    }

    const result = await classifyPlantNet({
      imageBuffer: buffer,
      mimeType,
    });

    return normalizePlantNetDiseaseResult({
      imageGate,
      providerResult: result,
    });
  };

  if (!hasKindwiseKey && !hasPlantNetKey) {
    throw new KindwiseCropHealthError(
      "missing_api_key",
      "No disease provider is configured."
    );
  }

  if (!hasKindwiseKey) {
    return runPlantNetFallback();
  }

  // STEP 1: Mandatory image validation BEFORE Kindwise.
  let imageGate;

  try {
    const gateResult = await evaluateImageGate({
      imageBuffer: buffer,
      mimeType,
    });

    imageGate =
      options.useImageGate === false ? null : gateResult;

    if (!imageGate) {
      throw new DiseaseImageGateError(
        "malformed_response",
        "The mandatory image gate returned no result."
      );
    }
  } catch (error) {
    // A timeout may allow an unconfirmed provider indication.
    if (
      error instanceof DiseaseVisionProviderError &&
      error.code === "timeout"
    ) {
      const providerResult = await classifyProvider({
        imageBuffer: buffer,
        mimeType,
      });

      const normalized =
        normalizeKindwiseCropHealthResult(providerResult);

      return {
        ...safeSpecialResult(
          DISEASE_RESULT_STATUS.UNKNOWN,
          0,
          {
            provider: normalized.provider,
            providerType: normalized.providerType,
            providerClassId: normalized.providerClassId,
            providerClassName: normalized.providerClassName,
            providerCropClassId: normalized.providerCropClassId,
            providerCropName: normalized.providerCropName,
          }
        ),
        note:
          "Image validation timed out. The provider indication is not confirmed. Please retry with a clear crop image before relying on this result.",
      };
    }

    // Explicitly disabled mandatory gate must reject.
    if (options.useImageGate === false) {
      throw error;
    }

    // A malformed gate response must never reach Kindwise.
    if (
      error instanceof DiseaseImageGateError &&
      error.code === "malformed_response"
    ) {
      return normalizeDiseaseImageGateResult({
        imageGate: safeGateResult({
          imageStatus: DISEASE_IMAGE_STATUS.AMBIGUOUS_IMAGE,
          diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.UNKNOWN,
        }),
        providerResult: null,
      });
    }

    // Authentication and other gate failures must not be bypassed.
    throw error;
  }

  // STEP 2: Reject non-plant, uncertain, or insufficient images.
  if (
    imageGate.imageStatus !== DISEASE_IMAGE_STATUS.PLANT_IMAGE ||
    imageGate.uncertain === true ||
    imageGate.diagnosticEvidence !==
      DIAGNOSTIC_EVIDENCE_STATUS.SUFFICIENT
  ) {
    return normalizeDiseaseImageGateResult({
      imageGate,
      providerResult: null,
    });
  }

  // STEP 3: Only validated plant images reach Kindwise.
  try {
    const providerResult = await classifyProvider({
      imageBuffer: buffer,
      mimeType,
    });

    return normalizeDiseaseImageGateResult({
      imageGate,
      providerResult,
    });
  } catch (error) {
    // Do not fallback for injected providers or unsupported errors.
    if (
      options.classifyProvider ||
      !(error instanceof KindwiseCropHealthError) ||
      error.code === "mapping_error" ||
      !FALLBACK_KINDWISE_ERROR_CODES.has(error.code) ||
      !hasPlantNetKey
    ) {
      throw error;
    }

    console.warn(
      "[Disease] Kindwise temporary failure; trying PlantNet fallback:",
      error.code
    );

    return runPlantNetFallback(imageGate);
  }
}



function getSafeProviderError(error) {
  if (
    error instanceof DiseaseVisionProviderError &&
    error.code === "missing_api_key"
  ) {
    return {
      status: 503,
      code: error.code,
      message: "The required disease image validation service is not configured.",
    };
  }

  if (error instanceof DiseaseVisionProviderError) {
    return {
      status: 502,
      code: error.code,
      message: "The required disease image validation service is unavailable. Try again later.",
    };
  }

  if (
    error instanceof KindwiseCropHealthError &&
    error.code === "missing_api_key"
  ) {
    return {
      status: 503,
      code: error.code,
      message: "Disease detection is not configured. Try again later.",
    };
  }

  if (
    error instanceof KindwiseCropHealthError &&
    error.code === "rate_limited"
  ) {
    return {
      status: 502,
      code: error.code,
      message: "Kindwise disease detection quota is unavailable. Please try again later.",
    };
  }

  if (error instanceof KindwiseCropHealthError) {
    return {
      status: 502,
      code: error.code,
      message: "Disease detection service is unavailable. Try again later.",
    };
  }

  if (error instanceof PlantNetDiseaseError) {
    if (error.code === "missing_api_key") {
      return {
        status: 503,
        code: error.code,
        message: "No disease detection provider is currently configured.",
      };
    }

    if (error.code === "rate_limited") {
      return {
        status: 502,
        code: error.code,
        message: "Pl@ntNet daily identification quota is unavailable. Please try again later.",
      };
    }

    return {
      status: 502,
      code: error.code,
      message: "The secondary disease detection service is unavailable. Please try again later.",
    };
  }

  return {
    status: 502,
    code: "provider_error",
    message: "Disease detection service is unavailable. Try again later.",
  };
}

export function registerDiseaseRoutes(app) {
  app.post("/api/disease-detection", (req, res) => {
    const contentType = String(req.headers["content-type"] || "");

    if (!contentType.toLowerCase().includes("multipart/form-data")) {
      res.status(400).json({
        error: "Upload the image as multipart form data.",
      });
      return;
    }

    let fileBuffer = [];
    let fileType = "";
    let fileSeen = false;
    let fileTooLarge = false;
    let fileFieldValid = false;
    let settled = false;

    const finishWithError = (status, message, details = {}) => {
      if (settled) return;

      settled = true;
      res.status(status).json({
        error: message,
        ...details,
      });
    };

    let parser;

    try {
      parser = Busboy({
        headers: req.headers,
        limits: {
          files: 1,
          fileSize: MAX_IMAGE_BYTES,
        },
      });
    } catch {
      finishWithError(400, "The image upload could not be read.");
      return;
    }

    parser.on("file", (fieldName, file, info) => {
      if (fieldName !== "image") {
        file.resume();
        return;
      }

      fileSeen = true;
      fileFieldValid = true;
      fileType = info.mimeType;

      file.on("data", (chunk) => fileBuffer.push(chunk));

      file.on("limit", () => {
        fileTooLarge = true;
      });
    });

    parser.on("error", () => {
      finishWithError(400, "The image upload could not be read.");
    });

    parser.on("finish", async () => {
      if (settled) return;

      if (!fileSeen || !fileFieldValid) {
        return finishWithError(
          400,
          "Choose an image before starting the check."
        );
      }

      if (fileTooLarge) {
        return finishWithError(
          413,
          "Choose an image smaller than 8 MB."
        );
      }

      if (!ALLOWED_TYPES.has(fileType)) {
        return finishWithError(
          415,
          "Use a JPG, PNG, or WEBP image."
        );
      }

      const buffer = Buffer.concat(fileBuffer);

      if (!buffer.length) {
        return finishWithError(
          400,
          "Choose an image before starting the check."
        );
      }

      if (!isSupportedImageSignature(buffer, fileType)) {
        return finishWithError(
          415,
          "The uploaded file content is not a valid JPG, PNG, or WEBP image."
        );
      }
      if (!process.env.KINDWISE_API_KEY && !process.env.PLANTNET_API_KEY) {
  settled = true;
  return res.status(503).json({
    code: "NOT_CONFIGURED",
    error: "Disease detection is unavailable. Configure KINDWISE_API_KEY or PLANTNET_API_KEY on the server.",
  });
}

      try {
        const result = await inferDisease(buffer, fileType);

        if (settled) return;


        if (settled) return;

        settled = true;
        res.json(result);
      } catch (error) {
        console.error("[Disease] Image analysis provider failure:", {
          name: error?.name || "UnknownError",
          code: error?.code || "unknown",
          status: Number.isInteger(error?.status) ? error.status : undefined,
        });

        const safeError = getSafeProviderError(error);

        finishWithError(
          safeError.status,
          safeError.message,
          { code: safeError.code }
        );
      }
    });

    req.pipe(parser);
  });
}

export {
  getSafeProviderError,
};
