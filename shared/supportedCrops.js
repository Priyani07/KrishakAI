
export const KINDWISE_SUPPORTED_CROPS = [
  {
    id: "apple",
    name: "Apple",
    hindiName: "सेब",
    scientificName: "Malus domestica",
    aliases: ["apple"],
  },
  {
    id: "banana",
    name: "Banana",
    hindiName: "केला",
    scientificName: "Musa spp.",
    aliases: ["banana"],
  },
  {
    id: "barley",
    name: "Barley",
    hindiName: "जौ",
    scientificName: "Hordeum vulgare",
    aliases: ["barley"],
  },
  {
    id: "cassava",
    name: "Cassava",
    hindiName: "कसावा",
    scientificName: "Manihot esculenta",
    aliases: ["cassava", "manioc"],
  },
  {
    id: "citrus",
    name: "Citrus",
    hindiName: "नींबू वर्गीय",
    scientificName: "Citrus spp.",
    aliases: ["citrus", "orange", "lemon", "lime"],
  },
  {
    id: "cocoa",
    name: "Cocoa",
    hindiName: "कोको",
    scientificName: "Theobroma cacao",
    aliases: ["cocoa", "cacao"],
  },
  {
    id: "coffee",
    name: "Coffee",
    hindiName: "कॉफी",
    scientificName: "Coffea spp.",
    aliases: ["coffee"],
  },
  {
    id: "corn",
    name: "Corn",
    hindiName: "मक्का",
    scientificName: "Zea mays",
    aliases: ["corn", "maize"],
  },
  {
    id: "cotton",
    name: "Cotton",
    hindiName: "कपास",
    scientificName: "Gossypium spp.",
    aliases: ["cotton"],
  },
  {
    id: "cucumber",
    name: "Cucumber",
    hindiName: "खीरा",
    scientificName: "Cucumis sativus",
    aliases: ["cucumber"],
  },
  {
    id: "eggplant",
    name: "Eggplant",
    hindiName: "बैंगन",
    scientificName: "Solanum melongena",
    aliases: ["eggplant", "aubergine", "brinjal"],
  },
  {
    id: "garlic",
    name: "Garlic",
    hindiName: "लहसुन",
    scientificName: "Allium sativum",
    aliases: ["garlic"],
  },
  {
    id: "grapevine",
    name: "Grapevine",
    hindiName: "अंगूर",
    scientificName: "Vitis spp.",
    aliases: ["grapevine", "grape", "grapes"],
  },
  {
    id: "oil_palm",
    name: "Oil palm",
    hindiName: "ऑयल पाम",
    scientificName: "Elaeis guineensis",
    aliases: ["oil palm", "oil_palm"],
  },
  {
    id: "onion",
    name: "Onion",
    hindiName: "प्याज",
    scientificName: "Allium cepa",
    aliases: ["onion"],
  },
  {
    id: "potato",
    name: "Potato",
    hindiName: "आलू",
    scientificName: "Solanum tuberosum",
    aliases: ["potato"],
  },
  {
    id: "rice",
    name: "Rice",
    hindiName: "धान",
    scientificName: "Oryza spp.",
    aliases: ["rice", "paddy"],
  },
  {
    id: "soybean",
    name: "Soybean",
    hindiName: "सोयाबीन",
    scientificName: "Glycine max",
    aliases: ["soybean", "soya bean"],
  },
  {
    id: "sugarcane",
    name: "Sugarcane",
    hindiName: "गन्ना",
    scientificName: "Saccharum officinarum",
    aliases: ["sugarcane", "sugar cane"],
  },
  {
    id: "tea",
    name: "Tea",
    hindiName: "चाय",
    scientificName: "Camellia sinensis",
    aliases: ["tea"],
  },
  {
    id: "tobacco",
    name: "Tobacco",
    hindiName: "तंबाकू",
    scientificName: "Nicotiana tabacum",
    aliases: ["tobacco"],
  },
  {
    id: "tomato",
    name: "Tomato",
    hindiName: "टमाटर",
    scientificName: "Solanum lycopersicum",
    aliases: ["tomato"],
  },
  {
    id: "wheat",
    name: "Wheat",
    hindiName: "गेहूं",
    scientificName: "Triticum spp.",
    aliases: ["wheat"],
  },
];

function normalizeCropText(value) {
  if (typeof value !== "string") return "";

  return value
    .trim()
    .toLowerCase()
    .replace(/[()]/g, " ")
    .replace(/[._-]/g, " ")
    .replace(/\s+/g, " ");
}

const cropLookup = new Map();

for (const crop of KINDWISE_SUPPORTED_CROPS) {
  const values = [
    crop.id,
    crop.name,
    crop.hindiName,
    crop.scientificName,
    ...crop.aliases,
  ];

  for (const value of values) {
    cropLookup.set(normalizeCropText(value), crop);
  }
}

export function getSupportedCrop(value) {
  const normalized = normalizeCropText(value);

  if (!normalized) return null;

  return cropLookup.get(normalized) || null;
}

export function isSupportedCrop(value) {
  return getSupportedCrop(value) !== null;
}

export function getSupportedCropNames() {
  return KINDWISE_SUPPORTED_CROPS.map((crop) => crop.name);
}
