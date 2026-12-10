
from pathlib import Path

p = Path("server/disease.js")
s = p.read_text(encoding="utf-8")

kindwise_import = '''import {
  KindwiseCropHealthError,
  classifyKindwiseCropHealthImage,
} from "./kindwiseCropHealth.js";

'''
plantnet_import = '''import {
  PlantNetDiseaseError,
  classifyPlantNetDiseaseImage,
  normalizePlantNetDiseaseResult,
} from "./plantNetDisease.js";

'''

if 'from "./plantNetDisease.js"' not in s:
    if s.count(kindwise_import) != 1:
        raise SystemExit("STOP: Kindwise import not found exactly once.")
    s = s.replace(kindwise_import, kindwise_import + plantnet_import, 1)

start = s.find("export async function inferDisease(buffer, mimeType, options = {}) {")
end = s.find("\nfunction getSafeProviderError(error) {", start)

if start < 0 or end < 0:
    raise SystemExit("STOP: inferDisease boundaries not found.")

new_fn = '''export async function inferDisease(buffer, mimeType, options = {}) {
  const evaluateImageGate = options.evaluateImageGate || evaluateDiseaseImageGate;
  const classifyProvider = options.classifyProvider || classifyKindwiseCropHealthImage;
  const classifyPlantNet = options.classifyPlantNet || classifyPlantNetDiseaseImage;

  let imageGate;

  try {
    // Gemini image gate remains mandatory.
    imageGate = await evaluateImageGate({ imageBuffer: buffer, mimeType });
  } catch (error) {
    if (error instanceof DiseaseImageGateError && error.code === "malformed_response") {
      return {
        ...safeSpecialResult(DISEASE_RESULT_STATUS.UNKNOWN, 0, {
          crop: "unknown",
          cropConfidence: 0,
          plantParts: ["unknown"],
          diagnosticEvidence: DIAGNOSTIC_EVIDENCE_STATUS.UNKNOWN,
          symptomEvidence: SYMPTOM_EVIDENCE_STATUS.UNCLEAR,
          imageStatus: DISEASE_IMAGE_STATUS.AMBIGUOUS_IMAGE,
        }),
        note: "The image validation response was incomplete. Please upload a clearer image and try again.",
      };
    }
    throw error;
  }

  if (!imageGate) {
    throw new DiseaseImageGateError("malformed_response", "The mandatory image gate returned no result.");
  }

  if (imageGate.imageStatus !== DISEASE_IMAGE_STATUS.PLANT_IMAGE) {
    return normalizeDiseaseImageGateResult({ imageGate, providerResult: null });
  }

  const hasKindwiseKey = Boolean(process.env.KINDWISE_API_KEY);
  const hasPlantNetKey = Boolean(process.env.PLANTNET_API_KEY);

  if (!hasKindwiseKey && !hasPlantNetKey) {
    throw new KindwiseCropHealthError("missing_api_key", "No disease provider is configured.");
  }

  // Pl@ntNet accepts JPG and PNG only.
  if (!hasKindwiseKey) {
    const result = await classifyPlantNet({ imageBuffer: buffer, mimeType });
    return normalizePlantNetDiseaseResult({ imageGate, providerResult: result });
  }

  try {
    const providerResult = await classifyProvider({ imageBuffer: buffer, mimeType });
    // Do not replace a valid UNKNOWN result with another provider.
    return normalizeDiseaseImageGateResult({ imageGate, providerResult });
  } catch (error) {
    // Fallback only for genuine Kindwise service errors.
    if (
      options.classifyProvider ||
      !(error instanceof KindwiseCropHealthError) ||
      error.code === "mapping_error" ||
      !hasPlantNetKey ||
      (mimeType !== "image/jpeg" && mimeType !== "image/png")
    ) {
      throw error;
    }

    const result = await classifyPlantNet({ imageBuffer: buffer, mimeType });
    return normalizePlantNetDiseaseResult({ imageGate, providerResult: result });
  }
}
'''

s = s[:start] + new_fn + s[end:]

safe_anchor = '''  return {
    status: 502,
    code: "provider_error",
    message: "Disease detection service is unavailable. Try again later.",
  };
}'''

safe_replacement = '''  if (error instanceof PlantNetDiseaseError) {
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

''' + safe_anchor

if "error instanceof PlantNetDiseaseError" not in s:
    if s.count(safe_anchor) != 1:
        raise SystemExit("STOP: safe error handler anchor not found exactly once.")
    s = s.replace(safe_anchor, safe_replacement, 1)

old_route = '''      if (!process.env.KINDWISE_API_KEY) {
        settled = true;

        return res.status(503).json({
          code: "NOT_CONFIGURED",
          error: "Crop disease analysis is currently unavailable. Add KINDWISE_API_KEY to the server .env file to enable live disease detection.",
        });
      }'''

new_route = '''      if (!process.env.KINDWISE_API_KEY && !process.env.PLANTNET_API_KEY) {
        settled = true;
        return res.status(503).json({
          code: "NOT_CONFIGURED",
          error: "Disease detection is unavailable. Configure KINDWISE_API_KEY or PLANTNET_API_KEY on the server.",
        });
      }'''

if old_route in s:
    s = s.replace(old_route, new_route, 1)
elif "Configure KINDWISE_API_KEY or PLANTNET_API_KEY" not in s:
    raise SystemExit("STOP: route API-key check not found.")

p.write_text(s, encoding="utf-8")
print("Updated server/disease.js with Pl@ntNet integration.")
