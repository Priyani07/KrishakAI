
export const FARMER_STAGES = [
  { value: "new", label: "Just planted / small plants" },
  { value: "growing", label: "Growing leaves and stems" },
  { value: "flowering", label: "Flowering / fruiting" },
  { value: "maturing", label: "Grain, fruit, or pod filling" },
  { value: "harvest", label: "Near harvest" },
];

const soilAdvice = {
  Sandy: "Sandy soil generally dries faster. Check the root area more often.",
  Loamy: "Loamy soil can hold a balanced amount of water. Check the root area before watering.",
  Clayey: "Clayey soil can hold water longer. Avoid adding water when the field is already wet.",
  Black: "Black soil can retain water for longer. Check below the surface before watering again.",
  Silty: "Silty soil can retain water. Watch for runoff and surface sealing.",
  Peaty: "Peaty soil can remain wet. Check drainage before adding more water.",
};

function getForecastRain(weather) {
  const value = weather?.forecast?.[0]?.precipitationMm;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function buildFarmerIrrigationAdvice({
  crop,
  stage,
  soil,
  method,
  fieldCondition,
  weather,
}) {
  if (!weather) {
    return {
      status: "NEED_WEATHER",
      title: "Connect weather first",
      summary: "Get weather for your field before using weather-informed advice.",
      nextStep: "Use GPS or search for your village, town, or district.",
      urgency: "neutral",
      reasons: ["Local weather information is not available yet."],
      checks: ["Check the root-area soil by hand.", "Look for signs of crop stress."],
    };
  }

  const rain = getForecastRain(weather);
  const condition = fieldCondition || "not_checked";
  const reasons = [];

  if (soilAdvice[soil]) reasons.push(soilAdvice[soil]);
  if (rain !== null) {
    reasons.push(`The next forecast day reports ${rain} mm of precipitation.`);
  }
  if (crop) reasons.push(`Selected crop: ${crop}.`);
  if (stage) reasons.push(`Selected crop stage: ${stage}.`);
  if (method) reasons.push(`Usual irrigation method: ${method}.`);

  if (condition === "standing_water") {
    return {
      status: "STOP_WATER",
      title: "Do not water now",
      summary: "Water is already standing in the field. Stop irrigation and check drainage before adding more water.",
      nextStep: "Check drainage outlets and revisit the field after water has cleared.",
      urgency: "danger",
      reasons,
      checks: [
        "Look for blocked drainage outlets.",
        "Do not add more irrigation while water is standing.",
      ],
    };
  }

 if (condition === "very_dry") {
  return {
    status: "CHECK_URGENTLY",
    title: "Urgent field attention needed",
    summary: "The root-area soil is very dry. The crop may be under water stress, so inspect it promptly and arrange irrigation if the field conditions allow.",
    nextStep: "Check the root area and crop for stress, then follow the locally recommended irrigation practice.",
    urgency: "action",
    reasons,
    checks: [
      "Confirm that the soil is very dry near the active roots.",
      "Look for leaf curling, wilting, or other signs of crop stress.",
      "Check for standing water before starting irrigation.",
      "Avoid runoff and waterlogging."
    ],
  };
}

  if (condition === "dry") {
  return {
    status: "FIELD_DRY",
    title: "Water today",
    summary: "The root area feels dry. Irrigation may be needed, but first consider the crop stage and local weather.",
    nextStep: "Confirm the dryness below the surface and decide whether irrigation is needed.",
    urgency: "action",
    reasons,
    checks: [
      "Check soil near the active roots, not only the top surface.",
      "Consider the crop's current growth stage.",
      "Check the local weather forecast.",
      "Avoid watering if the field is already wet."
    ],
  };
}

  if (condition === "moist") {
    return {
      status: "WAIT_AND_CHECK",
      title: "Wait and check tomorrow",
      summary: "The root area still feels moist. Avoid watering only because the calendar says it is time.",
      nextStep: "Recheck the root area later and watch for changes in the crop.",
      urgency: "good",
      reasons,
      checks: [
        "Check below the surface.",
        "Watch for wilting or leaf curling.",
      ],
    };
  }

  return {
    status: "CHECK_FIELD",
    title: "Check the field before watering",
    summary: "There is no field observation yet. Krishak cannot reliably decide whether irrigation is needed without knowing the root-area condition.",
    nextStep: "Check the soil near the roots and select the condition you actually observe.",
    urgency: "neutral",
    reasons,
    checks: [
      "Check the root-area soil by hand.",
      "Look for standing water or crop stress.",
    ],
  };
}
