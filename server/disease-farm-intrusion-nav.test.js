
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appSource = fs.readFileSync(
  path.join(here, "../client/src/App.jsx"),
  "utf8",
);
const voiceSource = fs.readFileSync(
  path.join(here, "../client/src/voiceNavigation.js"),
  "utf8",
);

describe("navItems — actual App.jsx", () => {
  const match = appSource.match(/const navItems = \[([\s\S]*?)\];/);
  const block = match?.[1] || "";

  it("defines navItems", () => {
    expect(match).not.toBeNull();
  });

  it("links Disease Detection & Farm Intrusion to its overview route", () => {
    expect(block).toContain('href: "/disease-farm-intrusion"');
    expect(block).toContain('label: "Disease Detection & Farm Intrusion"');
  });

  it("does not point the overview navigation item directly to disease detection", () => {
    const entry = block
      .split("\n")
      .find((line) => line.includes("Disease Detection & Farm Intrusion"));

    expect(entry).toBeDefined();
    expect(entry).toContain("/disease-farm-intrusion");
    expect(entry).not.toContain("/disease-detection");
  });
});

describe("hubCards — actual App.jsx", () => {
  const match = appSource.match(/const hubCards = \[([\s\S]*?)\];/);
  const block = match?.[1] || "";

  it("defines hubCards", () => {
    expect(match).not.toBeNull();
  });

  it("includes the disease and farm overview route", () => {
    expect(block).toContain("/disease-farm-intrusion");
  });

  it("does not point the disease overview card to the operational route", () => {
    const cards = block.split(/,\s*\{/);
    const card = cards.find((item) =>
      item.includes("Disease Detection & Farm Intrusion"),
    );

    expect(card).toBeDefined();
    expect(card).toContain("/disease-farm-intrusion");
    expect(card).not.toContain('href: "/disease-detection"');
  });
});

describe("Routes — actual App.jsx", () => {
  it("registers the overview page", () => {
    expect(appSource).toContain('path === "/disease-farm-intrusion"');
    expect(appSource).toContain("DiseaseFarmIntrusionOverviewPage");
  });

  it("preserves the operational disease detection route", () => {
    expect(appSource).toContain('path === "/disease-detection"');
    expect(appSource).toContain('kind="disease"');
  });

  it("preserves the operational animal intrusion route", () => {
    expect(appSource).toContain('path === "/animal-intrusion"');
    expect(appSource).toContain('kind="intrusion"');
  });

  it("protects the admin route", () => {
    expect(appSource).toContain("RequireCommunityAuth");
    expect(appSource).toContain("AdminDashboardPage");

    const adminIndex = appSource.indexOf('path === "/admin"');
    const guardIndex = appSource.lastIndexOf(
      "RequireCommunityAuth",
      adminIndex,
    );

    expect(guardIndex).toBeGreaterThan(-1);
    expect(adminIndex - guardIndex).toBeLessThan(300);
  });
});

describe("Disease overview internals — actual App.jsx", () => {
  it("renders exactly two farm safety cards", () => {
    expect(
      (appSource.match(/className="farm-safety-card /g) || []).length,
    ).toBe(2);
  });

  it("links the disease card to operational disease detection", () => {
    expect(appSource).toContain('href="/disease-detection"');
  });

  it("links the intrusion card to operational intrusion monitoring", () => {
    expect(appSource).toContain('href="/animal-intrusion"');
  });

  it("includes the Get Started scroll target", () => {
    expect(appSource).toContain('id="farm-safety-features"');
    expect(appSource).toContain("scrollToTools");
  });

  it("supports reduced motion", () => {
    expect(appSource).toContain("prefers-reduced-motion: reduce");
  });
});

describe("Voice navigation — actual voiceNavigation.js", () => {
  it("registers animal as an exact alias for the animal intrusion route", () => {
    const intent = voiceSource.match(
      /\{\s*route:\s*"\/animal-intrusion"[\s\S]*?\}/,
    );

    expect(intent).not.toBeNull();
    expect(intent[0]).toMatch(/exactAliases:\s*\[[^\]]*"animal"/);
  });

  it("registers the disease overview route", () => {
    expect(voiceSource).toContain('route: "/disease-farm-intrusion"');
  });

  it("registers the operational disease route", () => {
    expect(voiceSource).toContain('route: "/disease-detection"');
  });

  it("registers the admin route", () => {
    expect(voiceSource).toContain('"/admin"');
  });
});
