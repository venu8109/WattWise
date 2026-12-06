import { useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import CountUp from "react-countup";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Maximize2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Thermometer,
  Users,
  Zap,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { getPredictionData } from "../api/client.js";
import DashboardLayout from "../components/layout/DashboardLayout.jsx";

const MODELS = [
  { value: "rf", label: "Random Forest", short: "RF" },
  { value: "xgb", label: "XGBoost", short: "XGB" },
  { value: "lstm", label: "LSTM", short: "LSTM" },
  { value: "compare", label: "Compare all", short: "ALL" },
];
const HORIZONS = [
  { value: "1h", label: "1 hour" },
  { value: "6h", label: "6 hours" },
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
];
const SERIES = [
  { key: "actual", label: "Actual", color: "#66736b" },
  { key: "predicted", label: "Predicted", color: "#429b6c" },
  { key: "error", label: "Error", color: "#dc8b55" },
];

function Slider({ label, value, min, max, step = 1, unit, icon: Icon, onChange, description }) {
  return (
    <label className="sim-slider">
      <span className="sim-slider-heading">
        <span className="sim-slider-label"><Icon size={15} />{label}<span className="sim-help" title={description}><CircleHelp size={12} /></span></span>
        <b>{value}<small>{unit}</small></b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
      />
      <span className="sim-slider-bounds"><span>{min}{unit}</span><span>{max}{unit}</span></span>
    </label>
  );
}

function MetricCard({ label, value, unit, description, tone }) {
  const decimals = label === "MAPE" ? 1 : 3;
  return (
    <article className={`prediction-metric ${tone}`}>
      <span>{label}<i title={description}><CircleHelp size={12} /></i></span>
      <b><CountUp end={value} decimals={decimals} duration={0.75} preserveValue />{unit && <small>{unit}</small>}</b>
    </article>
  );
}

function ForecastTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const items = payload.filter((entry) => (
    entry.value !== null
    && entry.value !== undefined
    && !Array.isArray(entry.value)
    && Number.isFinite(Number(entry.value))
  ));
  return (
    <div className="prediction-tooltip">
      <b>{label}</b>
      {items.map((entry) => (
        <span key={entry.dataKey} style={{ color: entry.color }}>
          <i style={{ background: entry.color }} />{entry.name}: {Number(entry.value).toFixed(2)} kW
        </span>
      ))}
    </div>
  );
}

function ForecastChart({ data, source, model, seriesVisibility, onToggleSeries, isLoading }) {
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    function syncFullscreen() {
      setFullscreen(Boolean(document.fullscreenElement?.classList.contains("forecast-chart-card")));
    }
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  async function toggleFullscreen(event) {
    const card = event.currentTarget.closest(".forecast-chart-card");
    try {
      if (!document.fullscreenElement) {
        await card.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      toast.error("Fullscreen mode is not available in this browser.");
    }
  }

  const compareModels = model === "compare";

  return (
    <section className={`widget-card forecast-chart-card ${fullscreen ? "forecast-fullscreen" : ""}`}>
      <div className="prediction-card-heading">
        <div>
          <h2>Forecast vs actual</h2>
          <p>{source === "model"
            ? "Recent readings and recursive model forecasts."
            : "Demand estimates with a confidence range."}</p>
        </div>
        <button className="widget-icon-btn fullscreen-trigger" type="button" onClick={toggleFullscreen} aria-label="Toggle fullscreen forecast chart" title="Toggle fullscreen">
          <Maximize2 size={16} />
        </button>
      </div>
      <div className="prediction-series-controls" role="group" aria-label="Forecast chart series">
        {SERIES.map((series) => (
          <button
            type="button"
            key={series.key}
            className={seriesVisibility[series.key] ? "series-active" : ""}
            onClick={() => onToggleSeries(series.key)}
            aria-pressed={seriesVisibility[series.key]}
          >
            <i style={{ "--series-color": series.color }} />
            {series.label}
            {seriesVisibility[series.key] && <Check size={12} />}
          </button>
        ))}
        <span className="confidence-key"><i /> confidence band</span>
      </div>
      <div className={`forecast-chart-wrap ${isLoading ? "chart-refreshing" : ""}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 14, right: 7, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="confidenceFill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#429b6c" stopOpacity=".2" />
                <stop offset="100%" stopColor="#429b6c" stopOpacity=".025" />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 5" />
            <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "var(--chart-muted)", fontSize: 9 }} minTickGap={20} />
            <YAxis yAxisId="demand" axisLine={false} tickLine={false} tick={{ fill: "var(--chart-muted)", fontSize: 9 }} tickFormatter={(value) => `${value}`} />
            {seriesVisibility.error && <YAxis yAxisId="error" orientation="right" axisLine={false} tickLine={false} tick={{ fill: "#d18b5f", fontSize: 8 }} tickFormatter={(value) => `${value}`} width={32} />}
            <Tooltip content={<ForecastTooltip />} />
            {seriesVisibility.predicted && (
              <Area
                yAxisId="demand"
                type="monotone"
                dataKey="confidence"
                name="Confidence band"
                stroke="none"
                fill="url(#confidenceFill)"
                connectNulls
                isAnimationActive={false}
                tooltipType="none"
              />
            )}
            {seriesVisibility.actual && <Line yAxisId="demand" type="monotone" dataKey="actual" name="Actual" stroke="#66736b" strokeWidth={2} dot={false} activeDot={{ r: 4 }} animationDuration={650} />}
            {seriesVisibility.predicted && (
              compareModels ? (
                <>
                  <Line yAxisId="demand" type="monotone" dataKey="randomForest" name="Random Forest" stroke="#c8924f" strokeWidth={1.8} dot={false} activeDot={{ r: 4 }} animationDuration={650} />
                  <Line yAxisId="demand" type="monotone" dataKey="xgboost" name="XGBoost" stroke="#429b6c" strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} animationDuration={650} />
                  <Line yAxisId="demand" type="monotone" dataKey="lstm" name="LSTM" stroke="#8c75c3" strokeWidth={1.8} dot={false} activeDot={{ r: 4 }} animationDuration={650} />
                </>
              ) : (
                <Line yAxisId="demand" type="monotone" dataKey="predicted" name="Predicted" stroke="#429b6c" strokeWidth={2.5} dot={false} activeDot={{ r: 5 }} animationDuration={650} />
              )
            )}
            {seriesVisibility.error && <ReferenceLine yAxisId="error" y={0} stroke="#e0b794" strokeDasharray="3 4" />}
            {seriesVisibility.error && <Line yAxisId="error" type="monotone" dataKey="error" name="Prediction error" stroke="#dc8b55" strokeWidth={1.6} strokeDasharray="4 4" dot={false} activeDot={{ r: 3 }} animationDuration={650} />}
          </ComposedChart>
        </ResponsiveContainer>
        {isLoading && <div className="forecast-loading-overlay" role="status">Updating forecast…</div>}
      </div>
      <div className="forecast-chart-foot">
        <span><i />{source === "model"
          ? "Band shows held-out one-hour error; longer horizons are not calibrated."
          : "Shaded region shows prediction uncertainty."}</span>
        <span>Demand (kW)</span>
      </div>
    </section>
  );
}

function WhatIfSimulator({ assumptions, update, onReset, impact }) {
  return (
    <section className="widget-card simulator-card">
      <div className="prediction-card-heading">
        <div className="sim-title-icon"><SlidersHorizontal size={17} /></div>
        <div className="sim-heading-text"><h2>What-if simulator</h2><p>Explore how household changes affect demand.</p></div>
      </div>
      <div className="sim-impact">
        <span className="sim-impact-icon"><Activity size={15} /></span>
        <span><small>Forecast impact</small><b className={impact > 0 ? "impact-up" : impact < 0 ? "impact-down" : ""}>{impact > 0 ? "+" : ""}{impact.toFixed(1)}%</b></span>
        {impact !== 0 && (impact > 0 ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />)}
      </div>
      <div className="sim-sliders">
        <Slider
          label="Temperature"
          value={assumptions.temperature}
          min={16}
          max={35}
          unit="°C"
          icon={Thermometer}
          description="Higher heating or cooling demand can affect household consumption."
          onChange={(value) => update("temperature", value)}
        />
        <Slider
          label="People at home"
          value={assumptions.occupants}
          min={1}
          max={8}
          unit=""
          icon={Users}
          description="More occupants may increase typical electricity use."
          onChange={(value) => update("occupants", value)}
        />
        <Slider
          label="Appliance usage"
          value={assumptions.applianceUsage}
          min={50}
          max={150}
          unit="%"
          icon={Zap}
          description="Adjust total appliance usage relative to your usual baseline."
          onChange={(value) => update("applianceUsage", value)}
        />
      </div>
      <div className="sim-footer">
        <span><Sparkles size={13} /> Scenario only — no settings are changed.</span>
        <button type="button" onClick={onReset}><RefreshCw size={13} /> Reset</button>
      </div>
    </section>
  );
}

function ModelMetrics({ metrics, modelName, isLoading }) {
  const metricCards = [
    { label: "MAE", value: metrics.mae, unit: " kW", description: "Mean absolute forecast error.", tone: "green" },
    { label: "RMSE", value: metrics.rmse, unit: " kW", description: "Root mean squared forecast error.", tone: "blue" },
    { label: "R²", value: metrics.r2, unit: "", description: "Variance explained by the model.", tone: "purple" },
    { label: "MAPE", value: metrics.mape, unit: "%", description: "Mean absolute percentage error.", tone: "amber" },
  ];
  return (
    <div className={`prediction-metrics ${isLoading ? "metrics-refreshing" : ""}`} aria-label={`Model metrics for ${modelName}`}>
      <div className="metrics-caption"><span><BarChart3 size={14} /> MODEL PERFORMANCE</span><small>{modelName} · held-out test data</small></div>
      <div className="metrics-grid">
        {metricCards.map((metric) => <MetricCard key={metric.label} {...metric} />)}
      </div>
    </div>
  );
}

function PredictionError({ onRetry, error }) {
  return (
    <div className="prediction-error" role="alert">
      <span><Activity size={19} /></span>
      <b>Forecast data couldn't be loaded.</b>
      <small>{error?.response?.data?.error?.message || "Check the API connection and try again."}</small>
      <button type="button" onClick={onRetry}><RefreshCw size={14} /> Retry</button>
    </div>
  );
}

export default function PredictionsPage({ user, onLogout }) {
  const [model, setModel] = useState("xgb");
  const [horizon, setHorizon] = useState("24h");
  const [granularity, setGranularity] = useState("hourly");
  const [seriesVisibility, setSeriesVisibility] = useState({ actual: true, predicted: true, error: false });
  const [assumptions, setAssumptions] = useState({ temperature: 22, occupants: 2, applianceUsage: 100 });
  const reduceMotion = useReducedMotion();
  const { data, error, isLoading, isError, refetch } = useQuery({
    queryKey: ["predictions", model, horizon, granularity],
    queryFn: () => getPredictionData({ model, horizon, granularity }),
  });

  const scenarioImpact = (assumptions.temperature - 22) * 1.8
    + (assumptions.occupants - 2) * 3.5
    + (assumptions.applianceUsage - 100) * 0.17;
  const adjustedForecast = useMemo(() => {
    if (!data) return [];
    const multiplier = 1 + scenarioImpact / 100;
    return data.history.map((point) => {
      const predictionFields = ["predicted", "randomForest", "xgboost", "lstm", "lower", "upper"];
      const adjusted = { ...point };
      if (data.source !== "model" || !Number.isFinite(point.actual)) {
        predictionFields.forEach((field) => {
          if (typeof adjusted[field] === "number") adjusted[field] = Number(Math.max(0, adjusted[field] * multiplier).toFixed(2));
        });
      }
      adjusted.confidence = [adjusted.lower, adjusted.upper];
      adjusted.error = Number.isFinite(adjusted.predicted) && Number.isFinite(adjusted.actual)
        ? Number((adjusted.predicted - adjusted.actual).toFixed(2))
        : null;
      return adjusted;
    });
  }, [data, scenarioImpact]);

  function updateAssumption(name, value) {
    setAssumptions((current) => ({ ...current, [name]: value }));
  }

  function toggleSeries(name) {
    setSeriesVisibility((current) => ({ ...current, [name]: !current[name] }));
  }

  function resetAssumptions() {
    setAssumptions({ temperature: 22, occupants: 2, applianceUsage: 100 });
  }

  const loadingVariants = {
    initial: { opacity: 0, y: reduceMotion ? 0 : 12 },
    animate: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.35 } },
  };

  return (
    <DashboardLayout user={user} onLogout={onLogout} activePage="Predictions">
      <motion.div className="predictions-page" initial="initial" animate="animate" variants={{ animate: { transition: { staggerChildren: reduceMotion ? 0 : 0.07 } } }}>
        <motion.header className="predictions-heading" variants={loadingVariants}>
          <div>
            <div className="dashboard-eyebrow"><span className="eyebrow-dot" /> FORECASTING STUDIO</div>
            <h1>Demand predictions</h1>
            <p>Explore upcoming energy use and see how everyday changes could shape your forecast.</p>
          </div>
          <div className="prediction-updated">
            <span className="prediction-live-dot" />
            {data?.source === "demo" ? "DEMO FORECAST" : "Forecast ready"}
            <span>·</span> refreshes with your selections
          </div>
        </motion.header>

        <motion.section className="prediction-controls-card widget-card" variants={loadingVariants} aria-label="Forecast options">
          <div className="model-select-section">
            <span className="control-label">FORECAST MODEL</span>
            <div className="model-selector" role="group" aria-label="Select forecast model">
              {MODELS.map((item) => (
                <button type="button" key={item.value} className={model === item.value ? "selected" : ""} onClick={() => setModel(item.value)} aria-pressed={model === item.value}>
                  <span>{item.short}</span>{item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="forecast-filters">
            <label>
              <span className="control-label">FORECAST HORIZON</span>
              <span className="select-control"><Clock3 size={15} /><select value={horizon} onChange={(event) => setHorizon(event.target.value)} aria-label="Forecast horizon">{HORIZONS.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select><ChevronDown size={14} /></span>
            </label>
            <label>
              <span className="control-label">GRANULARITY</span>
              <span className="select-control"><Activity size={15} /><select value={granularity} onChange={(event) => setGranularity(event.target.value)} aria-label="Forecast granularity"><option value="hourly">Hourly</option><option value="daily">Daily</option></select><ChevronDown size={14} /></span>
            </label>
          </div>
        </motion.section>

        {isError ? (
          <PredictionError onRetry={() => refetch()} error={error} />
        ) : (
          <>
            <motion.div variants={loadingVariants}>
              <ModelMetrics metrics={data?.metrics || { mae: 0, rmse: 0, r2: 0, mape: 0 }} modelName={data?.metricsModel || "Loading"} isLoading={isLoading} />
            </motion.div>

            <div className="prediction-main-grid">
              <motion.div variants={loadingVariants} className="prediction-chart-column">
                {data ? (
                  <ForecastChart
                    data={adjustedForecast}
                    source={data.source}
                    model={model}
                    seriesVisibility={seriesVisibility}
                    onToggleSeries={toggleSeries}
                    isLoading={isLoading}
                  />
                ) : (
                  <div className="forecast-chart-skeleton" aria-label="Loading forecast chart" />
                )}
                <div className="forecast-summary-row">
                  <span className="summary-icon"><Zap size={15} /></span>
                  <span><b>Expected demand</b><small>Mean forecast across the selected period</small></span>
                  <strong>{data ? <CountUp end={data.summary.meanDemand * (1 + scenarioImpact / 100)} decimals={2} duration={0.7} /> : "—"} <small>kW</small></strong>
                </div>
              </motion.div>
              <motion.div variants={loadingVariants}>
                <WhatIfSimulator assumptions={assumptions} update={updateAssumption} onReset={resetAssumptions} impact={scenarioImpact} />
              </motion.div>
            </div>
            <motion.div className="prediction-note" variants={loadingVariants}>
              <span><Sparkles size={15} /></span>
              <p><b>About this forecast</b> {data?.source === "model"
                ? `Forecasts use saved models and the latest dataset record (${new Date(data.sourceTimestamp).toLocaleString("en-IN")}). Future appliance and weather readings are held at their last observations. The shaded one-hour test-error band is not calibrated for longer horizons.`
                : "Forecast values are illustrative demo data; saved test metrics are separate historical evaluations. What-if adjustments are simulated."}</p>
              <button type="button" onClick={() => toast("Model training and SHAP explanations are documented in the ML pipeline.")}>How forecasts work <ArrowRight size={14} /></button>
            </motion.div>
          </>
        )}
      </motion.div>
    </DashboardLayout>
  );
}
