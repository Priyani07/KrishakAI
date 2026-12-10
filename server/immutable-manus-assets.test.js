
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const immutableAssets = Object.freeze({
  "krishak-mark (2).svg": {
    path: "../client/public/krishak-mark (2).svg",
    hash: "f584af00407466d437681075234765a1e303e9404dd2b37a5d761261055a8a3d",
  },
  "krishak-hub-hero_83017072.jpg": {
    path: "../client/public/images/krishak-hub-hero_83017072.jpg",
    hash: "b1cbba8cc4cc885738b493677575c83d2e663ae7230eb3fb777882c3a3d06571",
  },
  "krishak-field-detail_05c7e3a9.jpg": {
    path: "../client/public/images/krishak-field-detail_05c7e3a9.jpg",
    hash: "621e450a84d79f6ec446f573e7efb73e9b32b9be9d6173de47e0811210b35a7c",
  },
  "krishak-network-texture_7aee977c.jpg": {
    path: "../client/public/images/krishak-network-texture_7aee977c.jpg",
    hash: "5de9ddaf50db452616bc3af4a4abec726e03b00fdbac410b4514c591072176d9",
  },
});

const appSource = readFileSync(new URL("../client/src/App.jsx", import.meta.url), "utf8");
const indexSource = readFileSync(new URL("../client/index.html", import.meta.url), "utf8");
const manifestSource = readFileSync(
  new URL("../client/public/images/IMMUTABLE_ASSETS.sha256", import.meta.url),
  "utf8",
);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

describe("immutable Krishak UI image assets", () => {
  it("preserves every current asset byte-for-byte", () => {
    for (const [fileName, asset] of Object.entries(immutableAssets)) {
      const bytes = readFileSync(new URL(asset.path, import.meta.url));
      expect(sha256(bytes), fileName).toBe(asset.hash);
      expect(manifestSource).toContain(`${asset.hash}  ${fileName}`);
    }
  });

  it("keeps the current local asset mapping", () => {
    expect(appSource).toContain('const mark = "krishak-mark (2).svg";');
    expect(appSource).toContain('const heroImage = "/images/krishak-hub-hero_83017072.jpg";');
    expect(appSource).toContain('const fieldImage = "/images/krishak-field-detail_05c7e3a9.jpg";');
    expect(appSource).toContain('const networkTexture = "/images/krishak-network-texture_7aee977c.jpg";');

    expect(appSource).toContain("url(${networkTexture})");
    expect(appSource).toContain('<img src={fieldImage} alt="Crop field detail" />');
    expect(appSource).toContain('<img src={heroImage} alt="Aerial farm landscape" />');
    expect(appSource).toContain("url(${heroImage})");
    expect(appSource).toContain("url(${fieldImage})");
  });

  it("uses a local SVG favicon and does not reference removed Manus storage", () => {
    expect(indexSource).toContain('href="/krishak-mark%20(2).svg"');
    expect(indexSource).not.toContain("/manus-storage/");
    expect(appSource).not.toContain("/manus-storage/");
  });
});
