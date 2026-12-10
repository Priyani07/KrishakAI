
/**
 * Crop Disease Support Registry — Honest Behaviour Tests
 *
 * These tests distinguish:
 * 1. Live-verified disease class support.
 * 2. Actual runtime inference acceptance.
 * 3. Documented provider coverage.
 *
 * Registry entries alone do not prove runtime support.
 */

import { describe, it, expect } from "vitest";

import {
  CROP_SUPPORT_REGISTRY,
  SUPPORT_EVIDENCE,
  getVerifiedSupportedCrops,
  getInferenceEnabledCrops,
  getDocumentedOnlyCrops,
  getCropSupportEntry,
} from "../shared/cropDiseaseSupport.js";

import {
  KINDWISE_SUPPORTED_CROPS,
  getSupportedCrop,
} from "../shared/supportedCrops.js";

import { CROP_ACCEPTANCE_POLICY } from "./diseaseAcceptancePolicy.js";

const policyKeys = new Set(Object.keys(CROP_ACCEPTANCE_POLICY));

function resolveRuntimeCrop(id, entry) {
  const candidates = [
    id,
    entry.providerCropName,
    ...(entry.aliases || []),
  ].filter(Boolean);

  for (const candidate of candidates) {
    const crop = getSupportedCrop(candidate);

    if (crop) return crop;
  }

  return null;
}

describe("CROP_SUPPORT_REGISTRY — honesty and consistency", () => {
  it("evidence values are defined and unique", () => {
    const values = Object.values(SUPPORT_EVIDENCE);

    expect(new Set(values).size).toBe(values.length);
    expect(values).toContain("kindwise_live_class_id");
    expect(values).toContain("kindwise_inference_enabled");
    expect(values).toContain("kindwise_documented_only");
    expect(values).toContain("unsupported");
  });

  it("every registry entry has valid required fields", () => {
    for (const [id, entry] of Object.entries(CROP_SUPPORT_REGISTRY)) {
      expect(entry.canonicalId, id).toBe(id);
      expect(Array.isArray(entry.aliases), id).toBe(true);
      expect(typeof entry.provider, id).toBe("string");
      expect(Object.values(SUPPORT_EVIDENCE)).toContain(entry.supportEvidence);
      expect(typeof entry.supported, id).toBe("boolean");
      expect(typeof entry.inferenceEnabled, id).toBe("boolean");
      expect(typeof entry.acceptancePolicyEnabled, id).toBe("boolean");
      expect(Array.isArray(entry.verifiedDiseaseIds), id).toBe(true);
      expect(typeof entry.evidenceNote, id).toBe("string");
      expect(entry.evidenceNote.length, id).toBeGreaterThan(10);
    }
  });

  it("supported:true is reserved for live-verified class IDs", () => {
    for (const [id, entry] of Object.entries(CROP_SUPPORT_REGISTRY)) {
      if (entry.supported) {
        expect(entry.supportEvidence, id).toBe(
          SUPPORT_EVIDENCE.KINDWISE_LIVE_CLASS_ID
        );

        expect(entry.verifiedDiseaseIds.length, id).toBeGreaterThan(0);
      }
    }
  });

  it("documented-only entries cannot claim runtime inference", () => {
    for (const [id, entry] of Object.entries(CROP_SUPPORT_REGISTRY)) {
      if (
        entry.supportEvidence ===
        SUPPORT_EVIDENCE.KINDWISE_DOCUMENTED_ONLY
      ) {
        expect(entry.supported, id).toBe(false);
        expect(entry.inferenceEnabled, id).toBe(false);
        expect(entry.acceptancePolicyEnabled, id).toBe(false);
      }
    }
  });

  it("inference-enabled entries must not claim reviewed class IDs", () => {
    for (const [id, entry] of Object.entries(CROP_SUPPORT_REGISTRY)) {
      if (
        entry.supportEvidence ===
        SUPPORT_EVIDENCE.KINDWISE_INFERENCE_ENABLED
      ) {
        expect(entry.supported, id).toBe(false);
      }
    }
  });

  it("every inference-enabled entry resolves to an actual runtime crop and policy", () => {
    for (const [id, entry] of Object.entries(CROP_SUPPORT_REGISTRY)) {
      if (!entry.inferenceEnabled) continue;

      expect(entry.provider, id).toBe("kindwise-crop-health");

      const runtimeCrop = resolveRuntimeCrop(id, entry);

      expect(
        runtimeCrop,
        `${id}: inferenceEnabled but not present in shared/supportedCrops.js`
      ).not.toBeNull();

      expect(
        policyKeys.has(runtimeCrop.id),
        `${id}: runtime crop "${runtimeCrop.id}" has no acceptance policy`
      ).toBe(true);

      expect(entry.acceptancePolicyEnabled, id).toBe(true);
    }
  });

  it("acceptancePolicyEnabled cannot be true without actual runtime mapping", () => {
    for (const [id, entry] of Object.entries(CROP_SUPPORT_REGISTRY)) {
      if (!entry.acceptancePolicyEnabled) continue;

      const runtimeCrop = resolveRuntimeCrop(id, entry);

      expect(
        runtimeCrop,
        `${id}: acceptancePolicyEnabled but crop is not runtime-supported`
      ).not.toBeNull();

      expect(
        policyKeys.has(runtimeCrop.id),
        `${id}: resolved crop "${runtimeCrop.id}" is missing from acceptance policy`
      ).toBe(true);
    }
  });

  it("canonical IDs are unique", () => {
    const ids = Object.values(CROP_SUPPORT_REGISTRY).map(
      (entry) => entry.canonicalId
    );

    expect(new Set(ids).size).toBe(ids.length);
  });

  it("aliases do not collide with another canonical ID", () => {
    const canonicalIds = new Set(Object.keys(CROP_SUPPORT_REGISTRY));

    for (const [id, entry] of Object.entries(CROP_SUPPORT_REGISTRY)) {
      for (const alias of entry.aliases) {
        const normalized = alias.toLowerCase().trim();

        const collision = [...canonicalIds].find(
          (canonicalId) =>
            canonicalId !== id && canonicalId === normalized
        );

        expect(
          collision,
          `Alias "${alias}" of ${id} collides with canonical ID ${collision}`
        ).toBeUndefined();
      }
    }
  });

  it("exactly three crops currently have live-verified class IDs", () => {
    const verified = getVerifiedSupportedCrops();

    expect(verified).toContain("tomato");
    expect(verified).toContain("potato");
    expect(verified).toContain("corn");
    expect(verified.length).toBe(3);
    expect(verified.length).toBeLessThan(50);
  });

  it("inference-enabled count reflects actual registry flags without an artificial minimum", () => {
    const inferenceEnabled = getInferenceEnabledCrops();

    for (const id of inferenceEnabled) {
      const entry = getCropSupportEntry(id);

      expect(entry).not.toBeNull();
      expect(entry.inferenceEnabled).toBe(true);
      expect(entry.provider).toBe("kindwise-crop-health");
    }
  });

  it("runtime crop list and acceptance policy are consistent", () => {
    for (const crop of KINDWISE_SUPPORTED_CROPS) {
      expect(
        policyKeys.has(crop.id),
        `${crop.id}: runtime-supported crop has no acceptance policy`
      ).toBe(true);
    }
  });

  it("key live-verified crops remain available", () => {
    const verified = new Set(getVerifiedSupportedCrops());

    expect(verified.has("tomato")).toBe(true);
    expect(verified.has("potato")).toBe(true);
    expect(verified.has("corn")).toBe(true);
  });

  it("documented-only count matches registry", () => {
    const documented = getDocumentedOnlyCrops();

    for (const id of documented) {
      const entry = getCropSupportEntry(id);

      expect(entry).not.toBeNull();
      expect(entry.supported).toBe(false);
      expect(entry.inferenceEnabled).toBe(false);
    }
  });

  it("unknown crop lookup returns null", () => {
    expect(getCropSupportEntry("not_a_real_crop")).toBeNull();
    expect(getCropSupportEntry("")).toBeNull();

    const tomato = getCropSupportEntry("tomato");

    expect(tomato).not.toBeNull();
    expect(tomato.canonicalId).toBe("tomato");
    expect(tomato.supported).toBe(true);

    const wheat = getCropSupportEntry("wheat");

    expect(wheat).not.toBeNull();
    expect(wheat.supported).toBe(false);
  });

  it("registry contains no fake, demo, mock or simulated entries", () => {
    const content = JSON.stringify(CROP_SUPPORT_REGISTRY).toLowerCase();

    for (const forbidden of [
      "demo",
      "fake",
      "simulation",
      "hardcoded",
      "mock",
      "rotating",
    ]) {
      expect(content).not.toContain(forbidden);
    }
  });

  it("all providers are known providers", () => {
    const allowedProviders = [
      "kindwise-crop-health",
      "local38",
      "unsupported",
    ];

    for (const [id, entry] of Object.entries(CROP_SUPPORT_REGISTRY)) {
      expect(
        allowedProviders,
        `${id}: unknown provider ${entry.provider}`
      ).toContain(entry.provider);
    }
  });

  it("registry retains at least 60 documented crop records", () => {
    expect(Object.keys(CROP_SUPPORT_REGISTRY).length).toBeGreaterThanOrEqual(
      60
    );
  });
});
