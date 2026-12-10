import { describe, expect, it } from "vitest";
import {
  IRRIGATION_STATUS,
  buildIrrigationRecommendation,
  createPlannerTask,
  getPlannerTaskPriority,
  validatePlannerInputs,
} from "../client/src/irrigationPlanner.js";

const validInputs = {
  crop: "Tomato",
  soil: "Loamy",
  method: "Drip",
  area: "1",
  lastWatered: "2026-08-20",
};

const clearWeather = {
  location: { name: "Mandsaur" },
  current: {
    temperatureC: 31,
    humidityPercent: 45,
    condition: "Clear sky",
  },
  forecast: [
    {
      date: "2026-08-24",
      weatherCode: 0,
      condition: "Clear sky",
    },
  ],
};

describe("weather-informed irrigation planner", () => {
  describe("input validation", () => {
    it.each([
      [{ ...validInputs, area: "0" }, "Enter a plot area greater than 0 acres."],
      [{ ...validInputs, area: "-1" }, "Enter a plot area greater than 0 acres."],
      [{ ...validInputs, area: "" }, "Enter a plot area greater than 0 acres."],
      [{ ...validInputs, area: "abc" }, "Enter a plot area greater than 0 acres."],
      [{ ...validInputs, crop: "" }, "Select a crop before creating a plan."],
      [{ ...validInputs, soil: "" }, "Select a soil type before creating a plan."],
      [{ ...validInputs, method: "" }, "Select an irrigation method before creating a plan."],
      [{ ...validInputs, lastWatered: "2999-01-01" }, "Last-watered date cannot be in the future."],
    ])("rejects invalid planner inputs", (inputs, expected) => {
      expect(validatePlannerInputs(inputs)).toBe(expected);
    });

    it("accepts valid planner inputs", () => {
      expect(validatePlannerInputs(validInputs)).toBe("");
    });
  });

  describe("recommendation behaviour", () => {
    it("returns insufficient data when weather is unavailable", () => {
      const result = buildIrrigationRecommendation(validInputs, null);

      expect(result.status).toBe(IRRIGATION_STATUS.INSUFFICIENT_DATA);
      expect(result.estimatedWaterLitres).toBeNull();
      expect(result.limitations).toContain(
        "Water quantity cannot be estimated reliably from the available verified inputs."
      );
    });

    it("reports unavailable weather without fabricating a recommendation", () => {
      const result = buildIrrigationRecommendation(validInputs, null, {
        weatherUnavailable: true,
      });

      expect(result.status).toBe(IRRIGATION_STATUS.INSUFFICIENT_DATA);
      expect(result.reason).toContain("Weather data is temporarily unavailable");
    });

    it("does not issue irrigation timing without verified crop-water inputs", () => {
      const result = buildIrrigationRecommendation(validInputs, clearWeather);

      expect(result.status).toBe(IRRIGATION_STATUS.INSUFFICIENT_DATA);
      expect(result.recommendation).toBe("No irrigation timing is issued");
      expect(result.weatherFactors).toContain("Current temperature: 31°C");
      expect(result.estimatedWaterLitres).toBeNull();
    });

    it("marks rain-coded forecast conditions as weather-dependent", () => {
      const rainyWeather = {
        ...clearWeather,
        forecast: [
          {
            date: "2026-08-24",
            weatherCode: 63,
            condition: "Moderate rain",
          },
        ],
      };

      const result = buildIrrigationRecommendation(validInputs, rainyWeather);

      expect(result.status).toBe(IRRIGATION_STATUS.WEATHER_DEPENDENT);
      expect(result.reason).toContain(
        "Rain-coded conditions are present in the selected-location forecast."
      );
      expect(result.estimatedWaterLitres).toBeNull();
    });

    it("keeps crop, soil and irrigation method visible in the input summary", () => {
      const result = buildIrrigationRecommendation(
        {
          ...validInputs,
          crop: "Rice",
          soil: "Clayey",
          method: "Flood",
        },
        clearWeather
      );

      const summary = result.inputSummary.join(" ");

      expect(summary).toContain("Crop: Rice");
      expect(summary).toContain("Soil type: Clayey");
      expect(summary).toContain("Irrigation method: Flood");
    });

    it("explains missing verified crop-specific guidance", () => {
      const result = buildIrrigationRecommendation(
        {
          ...validInputs,
          crop: "Rice",
          soil: "Clayey",
          method: "Flood",
        },
        clearWeather
      );

      expect(result.limitations.join(" ")).toContain(
        "Crop-specific irrigation guidance is not available from a verified source for the selected Rice."
      );
    });

    it("does not estimate water quantity without verified inputs", () => {
      const result = buildIrrigationRecommendation(validInputs, clearWeather);

      expect(result.estimatedWaterLitres).toBeNull();
    });
  });

  describe("task management", () => {
    it("assigns high priority to immediate irrigation", () => {
      expect(
        getPlannerTaskPriority(IRRIGATION_STATUS.IRRIGATE_NOW)
      ).toBe("High");
    });

    it("assigns medium priority to weather-dependent irrigation", () => {
      expect(
        getPlannerTaskPriority(IRRIGATION_STATUS.WEATHER_DEPENDENT)
      ).toBe("Medium");
    });

    it("creates a session task with the supplied details", () => {
      const task = createPlannerTask({
        title: "Review forecast",
        dueDate: "2026-08-24",
        priority: "Low",
      });

      expect(task).toMatchObject({
        title: "Review forecast",
        dueDate: "2026-08-24",
        priority: "Low",
        completed: false,
      });
    });

    it("rejects a task without a title", () => {
      expect(() =>
        createPlannerTask({
          title: "",
          dueDate: "2026-08-24",
          priority: "Low",
        })
      ).toThrow("Enter a task title.");
    });

    it("rejects a task without a due date", () => {
      expect(() =>
        createPlannerTask({
          title: "Review",
          dueDate: "",
          priority: "Low",
        })
      ).toThrow("Choose a due date");
    });
  });
});