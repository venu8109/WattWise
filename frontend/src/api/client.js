import axios from "axios";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000";
const USE_MOCK = import.meta.env.VITE_USE_MOCK !== "false";
const USE_MODEL_DEMOS = import.meta.env.VITE_USE_MODEL_DEMOS !== "false";
const AUTH_TOKEN_KEY = "wattwise-access-token";
const MODEL_FORECAST_TIMEOUT_MS = 60_000;
const MOCK_DELAY_MS = 420;

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  const token = getSavedAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export const isMockMode = USE_MOCK;

export function getSavedAccessToken() {
  return window.localStorage.getItem(AUTH_TOKEN_KEY) || window.sessionStorage.getItem(AUTH_TOKEN_KEY);
}

export function saveAccessToken(token, rememberMe = true) {
  if (!token) return;
  const storage = rememberMe ? window.localStorage : window.sessionStorage;
  const otherStorage = rememberMe ? window.sessionStorage : window.localStorage;
  otherStorage.removeItem(AUTH_TOKEN_KEY);
  storage.setItem(AUTH_TOKEN_KEY, token);
}

export function clearAccessToken() {
  window.localStorage.removeItem(AUTH_TOKEN_KEY);
  window.sessionStorage.removeItem(AUTH_TOKEN_KEY);
}

export async function authenticateAccount({ email, password }) {
  if (USE_MOCK) {
    await new Promise((resolve) => window.setTimeout(resolve, MOCK_DELAY_MS));
    return {
      user: { id: "demo", email, display_name: email.split("@")[0] },
      access_token: null,
      demo: true,
    };
  }
  const response = await api.post("/api/auth/login", { email, password });
  return response.data;
}

export async function registerAccount({ email, password, displayName }) {
  if (USE_MOCK) {
    await new Promise((resolve) => window.setTimeout(resolve, MOCK_DELAY_MS));
    return {
      session: {
        user: { id: "demo", email, display_name: displayName.trim() },
        access_token: null,
        demo: true,
      },
    };
  }
  const response = await api.post("/api/auth/register", {
    email,
    password,
    display_name: displayName,
  });
  if (response.status !== 202 || response.data?.status !== "verification_required") {
    throw new Error("The API server does not support email verification. Restart the backend before registering.");
  }
  return response.data;
}

export async function verifyEmailAddress(email, code) {
  const response = await api.post("/api/auth/verify-email", { email, code });
  return response.data;
}

export async function resendVerificationEmail(email) {
  const response = await api.post("/api/auth/resend-verification", { email });
  return response.data;
}

export async function getCurrentUser() {
  const response = await api.get("/api/auth/me");
  return response.data;
}

export async function importEnergyCsv(file) {
  const formData = new FormData();
  formData.append("file", file);
  const response = await api.post("/api/readings/import", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}

export async function getImportedReadingsSummary() {
  const response = await api.get("/api/readings/summary");
  return response.data;
}

function hashSeed(value) {
  return [...value].reduce((seed, character) => (seed * 31 + character.charCodeAt(0)) >>> 0, 7);
}

function seededNoise(seed) {
  let state = seed || 1;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function formatHour(hour) {
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;
  return `${displayHour} ${suffix}`;
}

function buildConsumption(range, seed) {
  const random = seededNoise(seed);
  const count = range === "24h" ? 24 : range === "7d" ? 7 : 30;
  return Array.from({ length: count }, (_, index) => {
    const hour = range === "24h" ? index : 18;
    const dailyCycle = 0.62 + 0.38 * Math.sin(((hour - 7) / 24) * Math.PI * 2);
    const eveningPeak = hour >= 17 && hour <= 21 ? 0.52 : 0;
    const value = Math.max(0.25, 0.75 + dailyCycle * 1.15 + eveningPeak + (random() - 0.5) * 0.42);
    const date = new Date();
    if (range === "24h") {
      date.setDate(date.getDate() - 1);
      date.setHours(index, 0, 0, 0);
    } else {
      date.setDate(date.getDate() - (count - index - 1));
    }
    return {
      label: range === "24h"
        ? formatHour(index)
        : date.toLocaleDateString("en-IN", { month: "short", day: "numeric" }),
      timestamp: date.toISOString(),
      usage: Number(value.toFixed(2)),
      previous: Number(Math.max(0.2, value * (0.91 + random() * 0.18)).toFixed(2)),
    };
  });
}

function buildHeatmap(seed) {
  const random = seededNoise(seed);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return days.map((day, dayIndex) => ({
    day,
    hours: Array.from({ length: 24 }, (_, hour) => {
      const morning = hour >= 6 && hour <= 8 ? 0.24 : 0;
      const evening = hour >= 17 && hour <= 21 ? 0.42 : 0;
      const weekendBoost = dayIndex > 4 ? 0.08 : 0;
      return Number(Math.max(0.12, 0.22 + random() * 0.48 + morning + evening + weekendBoost).toFixed(2));
    }),
  }));
}

export async function getDashboardData({ range = "24h" } = {}) {
  if (!USE_MOCK) {
    const response = await api.get("/api/consumption", { params: { range } });
    return { ...response.data, source: response.data.source || "api" };
  }

  await new Promise((resolve) => window.setTimeout(resolve, MOCK_DELAY_MS));
  const seed = hashSeed(`${new Date().toISOString().slice(0, 10)}-${range}`);
  const random = seededNoise(seed);
  const usage = buildConsumption(range, seed);
  const todayKwh = Number((18.4 + random() * 7.2).toFixed(1));
  const cost = Number((todayKwh * (7.2 + random() * 1.3)).toFixed(0));
  const peakHour = 18 + Math.floor(random() * 4);

  return {
    source: "demo",
    metrics: {
      todayKwh,
      todayCost: cost,
      peakHour: formatHour(peakHour),
      predictedDemand: Number((1.1 + random() * 0.8).toFixed(2)),
      carbonKg: Number((todayKwh * 0.71).toFixed(1)),
      efficiencyScore: 78 + Math.floor(random() * 17),
      weeklyChange: Number((-3.2 - random() * 8).toFixed(1)),
      costChange: Number((-2.1 - random() * 6).toFixed(1)),
    },
    usage,
    heatmap: buildHeatmap(seed + 13),
    appliances: [
      { name: "Kitchen", value: 34, color: "#53a878" },
      { name: "Laundry", value: 24, color: "#76b7d1" },
      { name: "Heating", value: 21, color: "#e5aa5e" },
      { name: "Other", value: 21, color: "#a18ad3" },
    ],
    insight: {
      title: "Shift one cycle to off-peak",
      description: "Your evening peak is consistently between 6–9 PM. Running laundry after 10 PM could lower its estimated cost.",
      savings: "₹42",
    },
    generatedAt: new Date().toISOString(),
  };
}

const MODEL_METRICS = {
  rf: { mae: 0.311, rmse: 0.452, r2: 0.586, mape: 41.5 },
  xgb: { mae: 0.306, rmse: 0.441, r2: 0.606, mape: 40.7 },
  lstm: { mae: 0.317, rmse: 0.458, r2: 0.573, mape: 40.7 },
};

const SAVED_TEST_METRICS = [
  { id: "baseline", name: "Naive baseline", mae: 0.502766, rmse: 0.748858, r2: -0.138288, mape: 65.889689, wape: 52.679270 },
  { id: "rf", name: "Random Forest", mae: 0.310763, rmse: 0.451795, r2: 0.585681, mape: 41.548818, wape: 32.561365 },
  { id: "xgb", name: "XGBoost", mae: 0.306130, rmse: 0.440693, r2: 0.605791, mape: 40.744083, wape: 32.075979 },
  { id: "lstm", name: "LSTM", mae: 0.316604, rmse: 0.458450, r2: 0.573384, mape: 40.719974, wape: 33.173377 },
];

const MODEL_OFFSETS = { rf: 0.035, xgb: 0, lstm: -0.018 };

function forecastLabel(index, horizon, granularity, start) {
  const date = new Date(start);
  if (horizon === "1h") {
    date.setMinutes(date.getMinutes() + index * 5);
    return index === 0 ? "Now" : date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  }
  if (horizon === "6h") {
    date.setMinutes(date.getMinutes() + index * 15);
    return index === 0 ? "Now" : date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  }
  if (horizon === "24h") {
    date.setHours(date.getHours() + index);
    return index === 0 ? "Now" : date.toLocaleTimeString("en-IN", { hour: "numeric" });
  }
  if (granularity === "daily") {
    date.setDate(date.getDate() + index);
    return date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" });
  }
  date.setHours(date.getHours() + index * 6);
  return index % 4 === 0
    ? date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" })
    : date.toLocaleTimeString("en-IN", { hour: "numeric" });
}

export async function getPredictionData({
  model = "xgb",
  horizon = "24h",
  granularity = "hourly",
} = {}) {
  const request = { model, horizon, granularity };
  if (!USE_MOCK && !USE_MODEL_DEMOS) {
    const response = await api.post("/api/predict", request, {
      timeout: MODEL_FORECAST_TIMEOUT_MS,
    });
    return response.data;
  }

  await new Promise((resolve) => window.setTimeout(resolve, MOCK_DELAY_MS));
  const now = new Date();
  const seed = hashSeed(`${now.toISOString().slice(0, 10)}-${model}-${horizon}-${granularity}`);
  const random = seededNoise(seed);
  const count = horizon === "1h" ? 12 : horizon === "6h" ? 24 : horizon === "24h" ? 24 : granularity === "daily" ? 7 : 28;
  const stepHours = horizon === "1h" ? 1 / 12 : horizon === "6h" ? 0.25 : horizon === "24h" ? 1 : granularity === "daily" ? 24 : 6;
  const history = [];

  for (let index = 0; index < count; index += 1) {
    const timestamp = new Date(now.getTime() + index * stepHours * 60 * 60 * 1000);
    const hour = timestamp.getHours();
    const dailyCycle = 0.88 + 0.48 * Math.sin(((hour - 7) / 24) * Math.PI * 2);
    const eveningPeak = hour >= 17 && hour <= 21 ? 0.62 : 0;
    const weeklyDrift = horizon === "7d" ? Math.sin((index / count) * Math.PI * 2) * 0.13 : 0;
    const baseDemand = Math.max(0.35, dailyCycle + eveningPeak + weeklyDrift + (random() - 0.5) * 0.18);
    const actual = Number(baseDemand.toFixed(2));
    const predictions = {
      rf: Number(Math.max(0.2, baseDemand + MODEL_OFFSETS.rf + (random() - 0.5) * 0.16).toFixed(2)),
      xgb: Number(Math.max(0.2, baseDemand + MODEL_OFFSETS.xgb + (random() - 0.5) * 0.12).toFixed(2)),
      lstm: Number(Math.max(0.2, baseDemand + MODEL_OFFSETS.lstm + (random() - 0.5) * 0.2).toFixed(2)),
    };
    const selectedPrediction = model === "compare" ? predictions.xgb : predictions[model];
    const uncertainty = Number((0.12 + random() * 0.13 + (horizon === "7d" ? 0.08 : 0)).toFixed(2));
    history.push({
      label: forecastLabel(index, horizon, granularity, now),
      timestamp: timestamp.toISOString(),
      actual,
      predicted: selectedPrediction,
      randomForest: predictions.rf,
      xgboost: predictions.xgb,
      lstm: predictions.lstm,
      lower: Number(Math.max(0, selectedPrediction - uncertainty).toFixed(2)),
      upper: Number((selectedPrediction + uncertainty).toFixed(2)),
      error: Number((selectedPrediction - actual).toFixed(2)),
    });
  }

  return {
    model,
    horizon,
    granularity,
    source: "demo",
    metrics: MODEL_METRICS[model === "compare" ? "xgb" : model],
    metricsModel: model === "compare" ? "XGBoost reference" : model.toUpperCase(),
    history,
    summary: {
      meanDemand: Number((history.reduce((sum, point) => sum + point.predicted, 0) / history.length).toFixed(2)),
      peakDemand: Number(Math.max(...history.map((point) => point.predicted)).toFixed(2)),
      peakTime: history.reduce((peak, point) => point.predicted > peak.predicted ? point : peak).label,
    },
  };
}

const EXPLANATION_SAMPLES = {
  morning: {
    sampleLabel: "Morning · 8:00 AM",
    baseline: 0.92,
    prediction: 1.48,
    contributions: [
      { feature: "target_lag_1h", label: "Previous hour demand", inputValue: "1.21 kW", shapValue: 0.24 },
      { feature: "target_rolling_mean_24h", label: "24-hour average demand", inputValue: "1.08 kW", shapValue: 0.16 },
      { feature: "same_hour_yesterday", label: "Same hour yesterday", inputValue: "1.17 kW", shapValue: 0.11 },
      { feature: "hour", label: "Time of day", inputValue: "8:00 AM", shapValue: 0.08 },
      { feature: "sub_metering_3_lag_1h", label: "Recent appliance draw", inputValue: "0.19 kW", shapValue: -0.03 },
    ],
  },
  midday: {
    sampleLabel: "Midday · 12:00 PM",
    baseline: 0.91,
    prediction: 1.32,
    contributions: [
      { feature: "target_lag_1h", label: "Previous hour demand", inputValue: "1.26 kW", shapValue: 0.21 },
      { feature: "target_rolling_mean_24h", label: "24-hour average demand", inputValue: "1.12 kW", shapValue: 0.13 },
      { feature: "hour", label: "Time of day", inputValue: "12:00 PM", shapValue: 0.08 },
      { feature: "same_hour_yesterday", label: "Same hour yesterday", inputValue: "0.97 kW", shapValue: -0.07 },
      { feature: "sub_metering_3_lag_1h", label: "Recent appliance draw", inputValue: "0.31 kW", shapValue: 0.06 },
    ],
  },
  evening: {
    sampleLabel: "Evening peak · 7:00 PM",
    baseline: 0.96,
    prediction: 1.74,
    contributions: [
      { feature: "target_lag_1h", label: "Previous hour demand", inputValue: "1.61 kW", shapValue: 0.36 },
      { feature: "target_rolling_mean_24h", label: "24-hour average demand", inputValue: "1.34 kW", shapValue: 0.25 },
      { feature: "same_hour_yesterday", label: "Same hour yesterday", inputValue: "1.39 kW", shapValue: 0.15 },
      { feature: "hour", label: "Time of day", inputValue: "7:00 PM", shapValue: 0.12 },
      { feature: "sub_metering_3_lag_1h", label: "Recent appliance draw", inputValue: "0.42 kW", shapValue: -0.10 },
    ],
  },
};

const GLOBAL_FEATURE_IMPORTANCE = [
  { feature: "target_lag_1h", label: "Previous hour demand", importance: 0.31 },
  { feature: "target_rolling_mean_24h", label: "24-hour average demand", importance: 0.24 },
  { feature: "same_hour_yesterday", label: "Same hour yesterday", importance: 0.19 },
  { feature: "hour", label: "Time of day", importance: 0.15 },
  { feature: "sub_metering_3_lag_1h", label: "Recent appliance draw", importance: 0.12 },
  { feature: "target_lag_24h", label: "Demand 24 hours ago", importance: 0.09 },
  { feature: "day_of_week", label: "Day of week", importance: 0.05 },
];

export async function getExplainabilityData({ sample = "evening" } = {}) {
  if (!USE_MOCK && !USE_MODEL_DEMOS) {
    const response = await api.post("/api/explain", { model: "xgb", sample });
    return response.data;
  }

  await new Promise((resolve) => window.setTimeout(resolve, MOCK_DELAY_MS));
  const selected = EXPLANATION_SAMPLES[sample] || EXPLANATION_SAMPLES.evening;
  return {
    ...selected,
    model: "XGBoost",
    source: "demo",
    globalImportance: GLOBAL_FEATURE_IMPORTANCE,
    generatedAt: new Date().toISOString(),
    explanation: "Each contribution shows how a feature moves this estimate away from the model's baseline. Positive values raise predicted demand; negative values lower it.",
  };
}

const RECOMMENDATION_APPLIANCES = [
  {
    id: "washing-machine",
    appliance: "Washing machine",
    power: 0.8,
    duration: 2,
    window: [6, 22],
    currentStart: 18,
    category: "Peak reduction",
    reason: "Move this flexible cycle out of the 6–9 PM peak-rate window.",
    starts: { Eco: 6, Balanced: 7, Comfort: 8 },
  },
  {
    id: "dishwasher",
    appliance: "Dishwasher",
    power: 1.2,
    duration: 2,
    window: [18, 23],
    currentStart: 18,
    category: "Peak reduction",
    reason: "Start at 9 PM so the final hour falls into the lower normal-rate period.",
    starts: { Eco: 21, Balanced: 21, Comfort: 21 },
  },
  {
    id: "water-heater",
    appliance: "Water heater",
    power: 2,
    duration: 3,
    window: [5, 23],
    currentStart: 18,
    category: "Off-peak scheduling",
    reason: "Use the 5 AM off-peak hour and avoid the evening demand peak.",
    starts: { Eco: 5, Balanced: 6, Comfort: 7 },
  },
  {
    id: "ev-charger",
    appliance: "EV charger",
    power: 3.5,
    duration: 4,
    window: [0, 23],
    currentStart: 18,
    category: "Off-peak scheduling",
    reason: "Charge overnight while all four hours are in the off-peak window.",
    starts: { Eco: 1, Balanced: 2, Comfort: 4 },
  },
];

const DEMO_TARIFF = { offPeak: 5.5, normal: 7.5, peak: 10.5 };

function tariffAt(hour) {
  if ([18, 19, 20, 21].includes(hour)) return DEMO_TARIFF.peak;
  if (hour >= 0 && hour < 6) return DEMO_TARIFF.offPeak;
  return DEMO_TARIFF.normal;
}

function applianceRunCost(appliance, startHour) {
  return appliance.power * Array.from(
    { length: appliance.duration },
    (_, index) => tariffAt((startHour + index) % 24),
  ).reduce((total, rate) => total + rate, 0);
}

export async function getRecommendationsData({ comfortLevel = "Balanced" } = {}) {
  const request = { comfort_level: comfortLevel };
  if (!USE_MOCK) {
    const response = await api.post("/api/recommendations/optimize", request);
    const result = response.data;
    const rows = result.best_schedule || result.schedule;
    if (!Array.isArray(rows)) {
      throw new Error("Schedule optimization response is missing its schedule.");
    }

    const schedule = rows.map((row) => {
      const appliance = RECOMMENDATION_APPLIANCES.find((item) => item.appliance === row.appliance);
      if (!appliance) {
        throw new Error(`Unknown appliance in optimized schedule: ${row.appliance}.`);
      }
      const startHour = Number(row.start_hour);
      const duration = Number(row.duration);
      if (!Number.isInteger(startHour) || !Number.isInteger(duration) || duration < 1) {
        throw new Error(`Invalid schedule time for ${row.appliance}.`);
      }
      if (startHour < appliance.window[0] || startHour + duration > appliance.window[1]) {
        throw new Error(`Optimized time falls outside the allowed window for ${row.appliance}.`);
      }
      return {
        id: appliance.id,
        appliance: appliance.appliance,
        start_hour: startHour,
        end_hour: startHour + duration,
        duration,
        power: appliance.power,
        window: appliance.window,
        baseline_start_hour: appliance.currentStart,
        category: appliance.category,
        reason: appliance.reason,
        estimated_saving: Number((applianceRunCost(appliance, appliance.currentStart) - applianceRunCost(appliance, startHour)).toFixed(2)),
      };
    });
    const baselineCost = Number(result.baseline_cost);
    const optimizedCost = Number(result.optimized_cost);
    if (!Number.isFinite(baselineCost) || !Number.isFinite(optimizedCost)) {
      throw new Error("Schedule optimization response is missing valid cost estimates.");
    }
    const savings = Number((baselineCost - optimizedCost).toFixed(2));
    const percentSaved = Number.isFinite(Number(result.percent_saved))
      ? Number(result.percent_saved)
      : Number((baselineCost ? savings / baselineCost * 100 : 0).toFixed(1));
    return {
      comfort_level: result.comfort_level || comfortLevel,
      baseline_cost: baselineCost,
      optimized_cost: optimizedCost,
      percent_saved: percentSaved,
      savings,
      schedule,
      source: "model",
    };
  }

  await new Promise((resolve) => window.setTimeout(resolve, MOCK_DELAY_MS));
  const schedule = RECOMMENDATION_APPLIANCES.map((item) => {
    const startHour = item.starts[comfortLevel] ?? item.starts.Balanced;
    return {
      id: item.id,
      appliance: item.appliance,
      start_hour: startHour,
      end_hour: startHour + item.duration,
      duration: item.duration,
      power: item.power,
      window: item.window,
      baseline_start_hour: item.currentStart,
      category: item.category,
      reason: item.reason,
      estimated_saving: Number((applianceRunCost(item, item.currentStart) - applianceRunCost(item, startHour)).toFixed(2)),
    };
  });
  const baselineCost = RECOMMENDATION_APPLIANCES.reduce(
    (total, item) => total + applianceRunCost(item, item.currentStart),
    0,
  );
  const optimizedCost = Number(schedule.reduce(
    (total, item) => total + applianceRunCost(
      RECOMMENDATION_APPLIANCES.find((appliance) => appliance.id === item.id),
      item.start_hour,
    ),
    0,
  ).toFixed(2));
  const savings = Number((baselineCost - optimizedCost).toFixed(2));

  return {
    comfort_level: comfortLevel,
    baseline_cost: Number(baselineCost.toFixed(2)),
    optimized_cost: optimizedCost,
    percent_saved: Number((baselineCost ? savings / baselineCost * 100 : 0).toFixed(1)),
    savings,
    schedule,
    source: "demo",
  };
}

export async function getModelComparisonData() {
  if (!USE_MOCK) {
    const response = await api.get("/api/models/compare");
    return response.data;
  }

  await new Promise((resolve) => window.setTimeout(resolve, MOCK_DELAY_MS));
  return {
    models: SAVED_TEST_METRICS,
    split: { train: 70, validation: 15, test: 15, strategy: "Chronological" },
    source: "saved_test_metrics",
  };
}

export async function getDataOverview() {
  if (!USE_MOCK) {
    const response = await api.get("/api/data/overview");
    return response.data;
  }

  await new Promise((resolve) => window.setTimeout(resolve, MOCK_DELAY_MS));
  return {
    source: "workspace_snapshot",
    raw: {
      name: "household_power_consumption.txt",
      path: "data/raw/household_power_consumption.txt",
      bytes: 132960755,
      format: "Semicolon-delimited minute readings",
      coverageStart: "2006-12-16",
      coverageEnd: "2010-11-26",
    },
    processed: {
      name: "hourly_v2.csv",
      path: "data/processed/hourly_v2.csv",
      bytes: 3922523,
      rows: 34589,
      cleanedRows: 32825,
    },
    quality: {
      missingHoursBeforeInterpolation: 421,
      interpolatedHours: 1,
      preservedLongGapHours: 420,
      longGapCount: 7,
      droppedFeatureRows: 1764,
      interpolationLimitHours: 3,
    },
    split: {
      method: "Chronological 70/15/15 after feature cleaning",
      train: { rows: 22977, start: "2006-12-23", end: "2009-09-02" },
      validation: { rows: 4924, start: "2009-09-02", end: "2010-04-13" },
      test: { rows: 4924, start: "2010-04-13", end: "2010-11-26" },
    },
    columns: [
      { name: "Global_active_power", unit: "kW", description: "Primary household demand target." },
      { name: "Global_reactive_power", unit: "kW", description: "Household reactive power." },
      { name: "Voltage", unit: "V", description: "Average voltage for the reporting interval." },
      { name: "Global_intensity", unit: "A", description: "Average current intensity." },
      { name: "Sub_metering_1", unit: "Wh", description: "Kitchen appliance sub-meter." },
      { name: "Sub_metering_2", unit: "Wh", description: "Laundry-room appliance sub-meter." },
      { name: "Sub_metering_3", unit: "Wh", description: "Water-heater and air-conditioning sub-meter." },
    ],
  };
}
