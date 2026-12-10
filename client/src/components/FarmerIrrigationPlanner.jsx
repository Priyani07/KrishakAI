
import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CloudRain,
  Droplets,
  LocateFixed,
  MapPin,
  Search,
  Sprout,
  Sun,
  Tractor,
  Sparkles,
} from "lucide-react";
import {
  getWeather,
  getWeatherForCoordinates,
} from "../services/weatherService.js";
import {
  FARMER_STAGES,
  buildFarmerIrrigationAdvice,
} from "../farmerIrrigationEngine.js";
import "./FarmerIrrigationPlanner.css";

const crops = ["Wheat", "Rice", "Maize", "Cotton", "Tomato", "Millet", "Potato"];
const soils = ["Loamy", "Clayey", "Sandy", "Black", "Silty", "Peaty"];
const methods = ["Drip", "Sprinkler", "Flood"];

const observations = [
  ["very_dry", "Very dry", "Leaves curling or crop looks stressed"],
  ["dry", "Dry", "Soil is dry below the surface"],
  ["moist", "Moist", "Soil feels cool and holds together"],
  ["standing_water", "Water standing", "Water is ponding or field is too wet"],
  ["not_checked", "Not checked", "I have not checked the root area yet"],
];

function weatherSummary(weather) {
  if (!weather) return null;

  const today = weather.forecast?.[0];

  return {
    rain: today?.precipitationMm,
  };
}

async function requestAiExplanation({ advice, form, weather }) {
  const recommendation = [
    advice.title,
    advice.summary,
    `Next step: ${advice.nextStep}`,
    ...(advice.reasons || []),
  ]
    .filter(Boolean)
    .join("\n");

  const response = await fetch("/api/irrigation-ai", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      plan: {
        recommendation,
        status: advice.status,
        urgency: advice.urgency,
      },
      weather: weather || null,
      fieldInputs: {
        crop: form.crop,
        stage: form.stage,
        soil: form.soil,
        method: form.method,
        area: form.area || null,
        fieldCondition: form.fieldCondition,
        location: form.location || null,
      },
      language: "en",
    }),
    signal: AbortSignal.timeout(35000),
  });

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error("The AI service returned an invalid response.");
  }

  if (!response.ok) {
    throw new Error(
      result?.message || "AI assistance is temporarily unavailable."
    );
  }

  if (
    !result ||
    typeof result.action !== "string" ||
    typeof result.why !== "string"
  ) {
    throw new Error("The AI service returned an incomplete explanation.");
  }

  return {
    action: result.action.trim(),
    why: result.why.trim(),
    caution:
      typeof result.caution === "string" ? result.caution.trim() : "",
  };
}

export function FarmerIrrigationPlanner({ PageFrame }) {
  const [form, setForm] = useState({
    crop: "Wheat",
    stage: "growing",
    soil: "Loamy",
    method: "Drip",
    area: "",
    fieldCondition: "not_checked",
    location: "",
  });

  const [weatherState, setWeatherState] = useState({
    status: "empty",
    data: null,
    message: "",
  });

  const [advice, setAdvice] = useState(null);

  const [aiState, setAiState] = useState({
    status: "idle",
    data: null,
    message: "",
  });

  const [locationMessage, setLocationMessage] = useState("");

  const update = (key) => (event) => {
    setForm((current) => ({
      ...current,
      [key]: event.target.value,
    }));

    setAdvice(null);
    setAiState({ status: "idle", data: null, message: "" });
  };

  const loadWeather = async (request) => {
    setWeatherState({
      status: "loading",
      data: null,
      message: "",
    });

    setAdvice(null);
    setAiState({ status: "idle", data: null, message: "" });

    try {
      const data = await request();

      setWeatherState({
        status: "success",
        data,
        message: "",
      });

      return data;
    } catch (error) {
      setWeatherState({
        status: "error",
        data: null,
        message:
          error.message || "Weather data is temporarily unavailable.",
      });

      return null;
    }
  };

  const searchWeather = () => {
    if (!form.location.trim()) {
      setWeatherState({
        status: "error",
        data: null,
        message: "Enter your village, town, or district first.",
      });
      return;
    }

    loadWeather(() => getWeather(form.location.trim()));
  };

  const useLocation = () => {
    setLocationMessage("");

    if (!navigator.geolocation) {
      setLocationMessage(
        "Your browser does not support GPS location."
      );
      return;
    }

    setWeatherState({
      status: "loading",
      data: null,
      message: "",
    });

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;

        await loadWeather(() =>
          getWeatherForCoordinates(latitude, longitude)
        );
      },
      (error) => {
        const message =
          error.code === error.PERMISSION_DENIED
            ? "Location permission denied. Enter your village or district manually."
            : "Unable to get your location. Please try manual location search.";

        setLocationMessage(message);

        setWeatherState({
          status: "empty",
          data: null,
          message: "",
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 300000,
      }
    );
  };

  const getAdvice = async () => {
    const weather =
      weatherState.status === "success"
        ? weatherState.data
        : null;

    // Deterministic advice is generated first and remains authoritative.
    const next = buildFarmerIrrigationAdvice({
      ...form,
      weather,
    });

    setAdvice(next);

    // Reset the previous AI explanation before requesting a new one.
    setAiState({
      status: "loading",
      data: null,
      message: "",
    });

    try {
      const explanation = await requestAiExplanation({
        advice: next,
        form,
        weather,
      });

      setAiState({
        status: "success",
        data: explanation,
        message: "",
      });
    } catch (error) {
      setAiState({
        status: "error",
        data: null,
        message:
          error?.name === "TimeoutError" ||
          error?.name === "AbortError"
            ? "The AI explanation request timed out. Your field advice is still available below."
            : error.message ||
              "AI assistance is currently unavailable. Your field advice is still available below.",
      });
    }
  };

  const summary = weatherSummary(weatherState.data);

  const AdviceIcon =
    advice?.urgency === "action"
      ? Droplets
      : advice?.urgency === "danger"
        ? AlertTriangle
        : advice?.urgency === "good"
          ? CheckCircle2
          : advice?.urgency === "rain"
            ? CloudRain
            : Tractor;

  return (
    <PageFrame footer="agricultural">
      <section className="farmer-planner">
        <div className="content-width farmer-planner__hero">
          <div>
            <p className="eyebrow">FIELD TOOL / FARMER'S WATER GUIDE</p>

            <h1>Should I water today?</h1>

            <p className="page-lead">
              Tell us what you see in the field. Krishak combines your
              observation with local weather to suggest the next safe step.
            </p>
          </div>

          <div className="farmer-planner__promise">
            <Sprout size={24} />
            <strong>SMART IRRIGATION GUIDANCE</strong>
            <span>Get practical, weather-aware irrigation recommendations to help you make informed decisions for your field.</span>
          </div>
        </div>

        <div className="content-width farmer-planner__layout">
          <section className="farmer-card farmer-card--questions">
            <div className="farmer-card__top">
              <span className="farmer-step">01</span>

              <div>
                <p className="section-kicker">YOUR FIELD TODAY</p>
                <h2>Answer in simple words</h2>
              </div>
            </div>

            <label>
              What are you growing?

              <select value={form.crop} onChange={update("crop")}>
                {crops.map((crop) => (
                  <option key={crop}>{crop}</option>
                ))}
              </select>
            </label>

            <label>
              Which stage is the crop in?

              <select value={form.stage} onChange={update("stage")}>
                {FARMER_STAGES.map((stage) => (
                  <option key={stage.value} value={stage.value}>
                    {stage.label}
                  </option>
                ))}
              </select>
            </label>

            <fieldset>
              <legend>How does the root-area soil look and feel?</legend>

              <div className="observation-list">
                {observations.map(([value, title, detail]) => (
                  <label
                    className={`observation ${
                      form.fieldCondition === value
                        ? "observation--selected"
                        : ""
                    }`}
                    key={value}
                  >
                    <input
                      type="radio"
                      name="fieldCondition"
                      value={value}
                      checked={form.fieldCondition === value}
                      onChange={update("fieldCondition")}
                    />

                    <span>
                      <strong>{title}</strong>
                      <small>{detail}</small>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <label>
              What kind of soil do you have?

              <select value={form.soil} onChange={update("soil")}>
                {soils.map((soil) => (
                  <option key={soil}>{soil}</option>
                ))}
              </select>

              <small className="field-hint">
                If unsure, choose the closest option or ask your local
                agriculture officer.
              </small>
            </label>

            <label>
              How do you normally water this field?

              <select value={form.method} onChange={update("method")}>
                {methods.map((method) => (
                  <option key={method}>{method}</option>
                ))}
              </select>
            </label>

            <label>
              Field size in acres <span className="optional">(optional)</span>

              <input
                value={form.area}
                onChange={update("area")}
                type="number"
                min="0"
                step="0.01"
                placeholder="e.g. 2"
              />

              <small className="field-hint">
                Used only for your field record. No water quantity is
                calculated from this value.
              </small>
            </label>
          </section>

          <div className="farmer-planner__main">
            <section className="farmer-card farmer-card--location">
              <div className="farmer-card__top">
                <span className="farmer-step">02</span>

                <div>
                  <p className="section-kicker">WEATHER FOR THIS FIELD</p>
                  <h2>Where is your field?</h2>
                </div>
              </div>

              <p className="farmer-copy">
                You do not need to type a location if you allow GPS.
              </p>

              <div className="location-choice">
                <button
                  className="button button--leaf"
                  type="button"
                  onClick={useLocation}
                >
                  <LocateFixed size={16} />
                  Use my current location
                </button>

                <span>or</span>

                <div className="location-search">
                  <Search size={16} />

                  <input
                    value={form.location}
                    onChange={update("location")}
                    placeholder="Village, town, or district"
                  />

                  <button
                    className="text-button"
                    type="button"
                    onClick={searchWeather}
                  >
                    Find weather
                  </button>
                </div>
              </div>

              {locationMessage && (
                <p className="inline-status" role="status">
                  {locationMessage}
                </p>
              )}

              {weatherState.status === "loading" && (
                <div className="weather-message">
                  <Sun className="spin" size={20} />
                  Getting weather for this field…
                </div>
              )}

              {weatherState.status === "error" && (
                <div className="weather-message weather-message--error">
                  <AlertTriangle size={20} />
                  {weatherState.message}
                </div>
              )}

              {weatherState.status === "success" &&
                weatherState.data?.location?.name && (
                  <p className="field-location-name">
                    <MapPin size={15} />
                    {weatherState.data.location.name}
                  </p>
                )}

              {weatherState.status === "success" && summary && (
                <div className="weather-strip">
                  <div>
                    <span>Today</span>

                    <strong>
                      {weatherState.data.current.temperatureC}°C
                    </strong>

                    <small>
                      {weatherState.data.current.condition}
                    </small>
                  </div>

                  <div>
                    <span>Rain forecast</span>

                    <strong>
                      {summary.rain ?? "—"} mm
                    </strong>

                    <small>next forecast day</small>
                  </div>

                  <div>
                    <span>Next check</span>

                    <strong>After rain</strong>

                    <small>
                      Recheck the root area before watering
                    </small>
                  </div>
                </div>
              )}

              <p className="truth-note">
                Weather is provider data. It is guidance, not a promise that
                rain will reach your field.
              </p>
            </section>

            <section className="farmer-card farmer-card--action">
              <div className="farmer-card__top">
                <span className="farmer-step">03</span>

                <div>
                  <p className="section-kicker">YOUR ANSWER</p>
                  <h2>Get today's water advice</h2>
                </div>
              </div>

              <p className="farmer-copy">
                We use your crop, field observation, soil, irrigation method,
                and local weather. No technical water maths is required.
              </p>

              <button
                className="button button--ochre farmer-advice-button"
                type="button"
                onClick={getAdvice}
                disabled={aiState.status === "loading"}
              >
                <Droplets size={18} />
                {aiState.status === "loading"
                  ? "Preparing your advice…"
                  : "Tell me what to do"}
              </button>

              {advice && (
                <div
                  className={`farmer-advice farmer-advice--${advice.urgency}`}
                  aria-live="polite"
                >
                  <div className="farmer-advice__title">
                    <AdviceIcon size={25} />

                    <div>
                      <span>{advice.status.replaceAll("_", " ")}</span>
                      <h3>{advice.title}</h3>
                    </div>
                  </div>

                  <p className="farmer-advice__summary">
                    {advice.summary}
                  </p>

                  <div className="farmer-next">
                    <strong>Next step</strong>
                    <span>{advice.nextStep}</span>
                  </div>

                  <div className="farmer-checks">
                    <strong>Quick checks</strong>

                    {advice.checks.map((check) => (
                      <span key={check}>• {check}</span>
                    ))}
                  </div>

                  <details>
                    <summary>Why this advice?</summary>

                    <ul>
                      {advice.reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </details>

                  <p className="farmer-disclaimer">
                    This is a field decision aid, not a guaranteed irrigation
                    quantity. Confirm local conditions before operating a pump.
                  </p>
                </div>
              )}

              {advice && (
                <section className="planner-ai-card" aria-live="polite">
                  <div className="farmer-card__top">
                    <Sparkles size={22} />

                    <div>
                      <p className="section-kicker">AI-ASSISTED GUIDANCE</p>
                      <h3>Additional explanation</h3>
                    </div>
                  </div>

                  {aiState.status === "loading" && (
                    <div className="weather-message">
                      <Sparkles className="spin" size={19} />
                      Preparing additional context from your field advice…
                    </div>
                  )}

                  {aiState.status === "error" && (
                    <div
                      className="weather-message weather-message--error"
                      role="status"
                    >
                      <AlertTriangle size={19} />

                      <span>
                        {aiState.message ||
                          "AI assistance is currently unavailable. Your field advice is still available above."}
                      </span>
                    </div>
                  )}

                  {aiState.status === "success" && aiState.data && (
                    <div className="planner-ai-content">
                      <div>
                        <strong>Additional context</strong>
                        <p>{aiState.data.why}</p>
                      </div>

                      {aiState.data.caution && (
                        <div>
                          <strong>Important caution</strong>
                          <p>{aiState.data.caution}</p>
                        </div>
                      )}
                    </div>
                  )}

                  <p className="farmer-disclaimer">
                    AI provides supporting explanation only. The field
                    recommendation above comes from Krishak's deterministic
                    irrigation engine. Verify field conditions before taking
                    action.
                  </p>
                </section>
              )}
            </section>

            <section className="farmer-card farmer-card--learn">
              <div>
                <p className="section-kicker">REMEMBER</p>

                <h2>Look at the field, not only the calendar.</h2>

                <p>
                  Plant and soil observation are practical irrigation
                  scheduling methods. Sandy soil usually dries faster; clayey
                  soil can stay wet longer. If water is standing, stop and
                  check drainage.
                </p>
              </div>

              <div className="learn-chips">
                <span>
                  <CloudRain size={15} /> Rain can change the plan
                </span>

                <span>
                  <MapPin size={15} /> Advice follows your field
                </span>

                <span>
                  <Sprout size={15} /> Crop stage matters
                </span>
              </div>
            </section>
          </div>
        </div>
      </section>
    </PageFrame>
  );
}
