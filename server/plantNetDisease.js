
import {
  DISEASE_IMAGE_STATUS,
  DISEASE_RESULT_STATUS,
  DIAGNOSTIC_EVIDENCE_STATUS,
  SYMPTOM_EVIDENCE_STATUS,
  getDiseaseKnowledge,
  getSpecialResultByStatus,
  VERIFIED_TREATMENT_UNAVAILABLE,
} from "../shared/diseaseTaxonomy.js";
import { getSupportedCrop } from "../shared/supportedCrops.js";

export const PLANTNET_DISEASE_PROVIDER = "plantnet-diseases";
export const PLANTNET_DISEASE_PROVIDER_NAME = "Pl@ntNet disease detection (Beta)";
export const PLANTNET_DISEASE_ENDPOINT = "https://my-api.plantnet.org/v2/diseases/identify";
export const PLANTNET_TIMEOUT_MS = 20000;

// Krishak internal acceptance thresholds.
// These are NOT official Pl@ntNet thresholds.
export const MIN_PLANTNET_DISEASE_CONFIDENCE = 0.5;
export const MIN_PLANTNET_TOP_RESULT_MARGIN = 0.1;

export class PlantNetDiseaseError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "PlantNetDiseaseError";
    this.code = code;
  }
}

// Only exact crop + disease combinations reviewed in Krishak.
const REVIEWED_PLANTNET_EPPO_MAPPINGS = Object.freeze({
  ALTETP: Object.freeze({
    tomato: "tomato_early_blight",
  }),
  PHYTIN: Object.freeze({
    potato: "potato_late_blight",
    tomato: "tomato_late_blight",
  }),
  SETOTU: Object.freeze({
    corn: "corn_northern_leaf_blight",
  }),
});

function safeUnknown(note, metadata = {}) {
  const special = getSpecialResultByStatus(
    DISEASE_RESULT_STATUS.UNKNOWN
  );

  return {
    provider: PLANTNET_DISEASE_PROVIDER_NAME,
    providerType: PLANTNET_DISEASE_PROVIDER,
    status: special.status,
    crop: metadata.crop || "unknown",
    diagnosisId: special.diagnosisId,
    diagnosis: special.displayName,
    confidence:
      typeof metadata.confidence === "number"
        ? metadata.confidence
        : 0,
    uncertain: true,
    guidanceStatus: "unavailable",

    ...(metadata.providerClassId
      ? { providerClassId: metadata.providerClassId }
      : {}),

    ...(metadata.providerClassName
      ? { providerClassName: metadata.providerClassName }
      : {}),

    ...(typeof metadata.providerConfidence === "number"
      ? { providerConfidence: metadata.providerConfidence }
      : {}),

    ...(typeof metadata.imageGateCropConfidence === "number"
      ? { imageGateCropConfidence: metadata.imageGateCropConfidence }
      : {}),

    ...(metadata.plantParts
      ? { plantParts: metadata.plantParts }
      : {}),

    ...(metadata.imageStatus
      ? { imageStatus: metadata.imageStatus }
      : {}),

    ...(metadata.diagnosticEvidence
      ? { diagnosticEvidence: metadata.diagnosticEvidence }
      : {}),

    ...(metadata.symptomEvidence
      ? { symptomEvidence: metadata.symptomEvidence }
      : {}),

    note: note || special.note,
  };
}

function validateProviderPayload(payload) {
  if (
    !payload ||
    typeof payload !== "object" ||
    !Array.isArray(payload.results)
  ) {
    throw new PlantNetDiseaseError(
      "malformed_response",
      "Pl@ntNet returned an invalid disease response."
    );
  }

  return payload.results;
}

export function normalizePlantNetDiseaseResult({
  providerResult,
  imageGate,
}) {
  const gateCrop = getSupportedCrop(imageGate?.crop);
  const gateConfidence = imageGate?.cropConfidence;

  const gateMetadata = {
    crop: gateCrop?.id || "unknown",

    ...(typeof gateConfidence === "number"
      ? { imageGateCropConfidence: gateConfidence }
      : {}),

    plantParts: imageGate?.plantParts,
    imageStatus: imageGate?.imageStatus,
    diagnosticEvidence: imageGate?.diagnosticEvidence,
    symptomEvidence: imageGate?.symptomEvidence,
  };

  // Mandatory Gemini image-gate checks.
  if (
    imageGate?.imageStatus !== DISEASE_IMAGE_STATUS.PLANT_IMAGE ||
    imageGate?.uncertain === true ||
    !gateCrop ||
    typeof gateConfidence !== "number" ||
    !Number.isFinite(gateConfidence) ||
    gateConfidence < 0.5 ||
    imageGate?.diagnosticEvidence !==
      DIAGNOSTIC_EVIDENCE_STATUS.SUFFICIENT ||
    imageGate?.symptomEvidence !==
      SYMPTOM_EVIDENCE_STATUS.VISIBLE_SYMPTOMS
  ) {
    return safeUnknown(
      "The image validation did not provide sufficiently clear crop and symptom evidence for the Pl@ntNet fallback. Please upload a clearer photo of the affected plant part.",
      {
        ...gateMetadata,
        crop: "unknown",
        diagnosticEvidence:
          DIAGNOSTIC_EVIDENCE_STATUS.INSUFFICIENT,
      }
    );
  }

  const results = validateProviderPayload(providerResult);
  const top = results[0];

  if (
    !top ||
    typeof top.name !== "string" ||
    typeof top.score !== "number" ||
    !Number.isFinite(top.score) ||
    top.score < 0 ||
    top.score > 1
  ) {
    return safeUnknown(
      "Pl@ntNet did not return a usable disease prediction. No diagnosis has been selected.",
      gateMetadata
    );
  }

  const secondScore = results[1]?.score;

  // Reject low-confidence or ambiguous predictions.
  if (
    top.score < MIN_PLANTNET_DISEASE_CONFIDENCE ||
    (
      typeof secondScore === "number" &&
      Number.isFinite(secondScore) &&
      top.score - secondScore <
        MIN_PLANTNET_TOP_RESULT_MARGIN
    )
  ) {
    return safeUnknown(
      "Pl@ntNet's disease predictions were not sufficiently distinct for Krishak's conservative acceptance policy. Please upload another clear image or seek local expert confirmation.",
      {
        ...gateMetadata,
        providerClassId: top.name,
        providerClassName: top.description,
        confidence: top.score,
        providerConfidence: top.score,
      }
    );
  }

  const eppoCode = top.name.trim().toUpperCase();

  const diagnosisId =
    REVIEWED_PLANTNET_EPPO_MAPPINGS[eppoCode]?.[gateCrop.id];

  // Unknown EPPO code or crop combination: never force a diagnosis.
  if (!diagnosisId) {
    return safeUnknown(
      "Pl@ntNet returned a disease code that Krishak has not reviewed for this crop. No treatment recommendation is provided.",
      {
        ...gateMetadata,
        providerClassId: eppoCode,
        providerClassName: top.description,
        confidence: top.score,
        providerConfidence: top.score,
      }
    );
  }

  const knowledge = getDiseaseKnowledge(diagnosisId);

  if (!knowledge || knowledge.crop !== gateCrop.id) {
    throw new PlantNetDiseaseError(
      "mapping_error",
      "The reviewed Pl@ntNet mapping is incomplete."
    );
  }

  return {
    provider: PLANTNET_DISEASE_PROVIDER_NAME,
    providerType: PLANTNET_DISEASE_PROVIDER,

    status: DISEASE_RESULT_STATUS.VALID_LEAF,

    crop: knowledge.crop,
    diagnosisId: knowledge.diagnosisId,
    diagnosis: knowledge.displayName,

    confidence: top.score,
    uncertain: false,

    guidanceStatus:
      knowledge.treatmentGuidance ===
      VERIFIED_TREATMENT_UNAVAILABLE
        ? "unavailable"
        : "available",

    providerClassId: eppoCode,

    providerClassName:
      typeof top.description === "string"
        ? top.description
        : eppoCode,

    providerConfidence: top.score,
    imageGateCropConfidence: gateConfidence,

    plantParts: imageGate.plantParts,
    imageStatus: imageGate.imageStatus,
    diagnosticEvidence: imageGate.diagnosticEvidence,
    symptomEvidence: imageGate.symptomEvidence,

    note: "Pl@ntNet disease detection (Beta) provided an initial EPPO-code indication. Krishak matched it to a reviewed crop-specific record; this is not a confirmed diagnosis. Seek local agricultural expert or laboratory confirmation before treatment.",
  };
}

export async function classifyPlantNetDiseaseImage({
  imageBuffer,
  mimeType,
  fetchImpl = fetch,
  timeoutMs = PLANTNET_TIMEOUT_MS,
} = {}) {
  const apiKey = process.env.PLANTNET_API_KEY;

  if (!apiKey) {
    throw new PlantNetDiseaseError(
      "missing_api_key",
      "Pl@ntNet API key is not configured."
    );
  }

  if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
    throw new PlantNetDiseaseError(
      "invalid_image",
      "A valid image is required for Pl@ntNet disease identification."
    );
  }

  if (
    mimeType !== "image/jpeg" &&
    mimeType !== "image/png"
  ) {
    throw new PlantNetDiseaseError(
      "unsupported_image_type",
      "Pl@ntNet disease identification accepts JPG and PNG images only."
    );
  }

  const form = new FormData();

  form.append(
    "images",
    new Blob([imageBuffer], { type: mimeType }),
    mimeType === "image/png" ? "crop.png" : "crop.jpg"
  );

  form.append("organs", "auto");
  form.append("lang", "en");
  form.append("nb-results", "5");

  const url = new URL(PLANTNET_DISEASE_ENDPOINT);
  url.searchParams.set("api-key", apiKey);

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    timeoutMs
  );

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      body: form,
      signal: controller.signal,
    });

    if (!response.ok) {
      if (
        response.status === 401 ||
        response.status === 403
      ) {
        throw new PlantNetDiseaseError(
          "invalid_api_key",
          "Pl@ntNet rejected the configured API key."
        );
      }

      if (response.status === 429) {
        throw new PlantNetDiseaseError(
          "rate_limited",
          "Pl@ntNet daily identification quota is unavailable."
        );
      }

      if (
        response.status === 400 ||
        response.status === 413 ||
        response.status === 415
      ) {
        throw new PlantNetDiseaseError(
          "invalid_request",
          "Pl@ntNet could not process this image request."
        );
      }

      throw new PlantNetDiseaseError(
        "provider_error",
        "Pl@ntNet disease identification is temporarily unavailable."
      );
    }

    let payload;

    try {
      payload = await response.json();
    } catch {
      throw new PlantNetDiseaseError(
        "malformed_response",
        "Pl@ntNet returned an unreadable response."
      );
    }

    validateProviderPayload(payload);

    return payload;
  } catch (error) {
    if (error instanceof PlantNetDiseaseError) {
      throw error;
    }

    if (error?.name === "AbortError") {
      throw new PlantNetDiseaseError(
        "timeout",
        "Pl@ntNet disease identification timed out."
      );
    }

    throw new PlantNetDiseaseError(
      "network_error",
      "Pl@ntNet disease identification could not be reached."
    );
  } finally {
    clearTimeout(timeout);
  }
}
