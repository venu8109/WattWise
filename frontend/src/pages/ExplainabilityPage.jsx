import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Info,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { getExplainabilityData } from "../api/client.js";
import DashboardLayout from "../components/layout/DashboardLayout.jsx";

const SAMPLE_OPTIONS = [
  { value: "morning", label: "Morning · 8:00 AM" },
  { value: "midday", label: "Midday · 12:00 PM" },
  { value: "evening", label: "Evening peak · 7:00 PM" },
];

function ContributionTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const contribution = payload[0].payload;

  return (
    <div className="explanation-tooltip">
      <b>{contribution.label}</b>
      <span>Input value: {contribution.inputValue}</span>
      <strong className={contribution.shapValue >= 0 ? "driver-up" : "driver-down"}>
        {contribution.shapValue > 0 ? "+" : ""}
        {contribution.shapValue.toFixed(2)} kW contribution
      </strong>
    </div>
  );
}

function SummaryCard({ label, value, unit, tone, icon: Icon }) {
  return (
    <article className={`explainability-stat ${tone}`}>
      <span className="explainability-stat-icon"><Icon size={16} /></span>
      <span className="explainability-stat-copy">
        <small>{label}</small>
        <b>{value}<em>{unit}</em></b>
      </span>
    </article>
  );
}

function ExplanationError({ onRetry, error }) {
  return (
    <div className="explainability-error" role="alert">
      <span><Activity size={19} /></span>
      <b>Explanation data couldn't be loaded.</b>
      <small>{error?.response?.data?.error?.message || "Check the API connection and try again."}</small>
      <button type="button" onClick={onRetry}><RefreshCw size={14} /> Retry</button>
    </div>
  );
}

function ExplainabilityContent({ data }) {
  const contributions = [...data.contributions].sort(
    (first, second) => Math.abs(second.shapValue) - Math.abs(first.shapValue),
  );
  const leadingDriver = contributions[0];
  const strongestOffset = contributions.find((item) => item.shapValue < 0);
  const netImpact = data.prediction - data.baseline;
  const maxImportance = Math.max(...data.globalImportance.map((item) => item.importance));

  return (
    <>
      <div className="explainability-stats">
        <SummaryCard label="Model baseline" value={data.baseline.toFixed(2)} unit="kW" tone="baseline" icon={Activity} />
        <SummaryCard label="Forecast output" value={data.prediction.toFixed(2)} unit="kW" tone="output" icon={Sparkles} />
        <SummaryCard
          label="Net feature impact"
          value={`${netImpact > 0 ? "+" : ""}${netImpact.toFixed(2)}`}
          unit="kW"
          tone={netImpact >= 0 ? "impact-positive" : "impact-negative"}
          icon={netImpact >= 0 ? ArrowUpRight : ArrowDownRight}
        />
        <SummaryCard label="Strongest driver" value={leadingDriver.label} unit="" tone="driver" icon={Clock3} />
      </div>

      <div className="explainability-grid">
        <section className="widget-card local-explanation-card" aria-labelledby="local-explanation-title">
          <div className="explainability-card-heading">
            <div>
              <span className="explainability-kicker">LOCAL EXPLANATION · {data.sampleLabel}</span>
              <h2 id="local-explanation-title">Why this forecast?</h2>
              <p>SHAP contribution of each feature to this single prediction.</p>
            </div>
            <span className="explainability-model-pill">{data.model}</span>
          </div>
          <div className="explanation-value-flow" aria-label={`Baseline ${data.baseline.toFixed(2)} kilowatts plus feature impact ${netImpact.toFixed(2)} kilowatts equals forecast ${data.prediction.toFixed(2)} kilowatts`}>
            <span><small>Baseline</small><b>{data.baseline.toFixed(2)} <em>kW</em></b></span>
            <ArrowRight size={16} />
            <span><small>Forecast</small><b>{data.prediction.toFixed(2)} <em>kW</em></b></span>
          </div>
          <div className="local-contribution-chart" role="img" aria-label="Horizontal chart of feature contributions. Orange increases demand and green decreases demand.">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={contributions} layout="vertical" margin={{ top: 5, right: 12, left: 0, bottom: 3 }}>
                <CartesianGrid horizontal={false} stroke="var(--chart-grid)" strokeDasharray="3 5" />
                <XAxis
                  type="number"
                  domain={["dataMin - 0.08", "dataMax + 0.08"]}
                  tick={{ fill: "var(--chart-muted)", fontSize: 9 }}
                  tickFormatter={(value) => Number(value).toFixed(1)}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={145}
                  tick={{ fill: "var(--muted)", fontSize: 9 }}
                  axisLine={false}
                  tickLine={false}
                />
                <ReferenceLine x={0} stroke="var(--chart-muted)" strokeDasharray="3 3" />
                <Tooltip content={<ContributionTooltip />} cursor={{ fill: "var(--accent-soft)", opacity: 0.5 }} />
                <Bar dataKey="shapValue" name="SHAP impact" barSize={18} radius={[3, 3, 3, 3]}>
                  {contributions.map((item) => (
                    <Cell key={item.feature} fill={item.shapValue >= 0 ? "#d47d54" : "#429b6c"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="explainability-axis-label">SHAP contribution (kW)</div>
          <div className="contribution-legend">
            <span><i className="driver-up-dot" /> Increases forecast</span>
            <span><i className="driver-down-dot" /> Decreases forecast</span>
          </div>
          <div className="local-explanation-summary">
            <Sparkles size={15} />
            <p>
              <b>{leadingDriver.label}</b> is the strongest driver at{" "}
              <strong className={leadingDriver.shapValue >= 0 ? "driver-up" : "driver-down"}>
                {leadingDriver.shapValue > 0 ? "+" : ""}{leadingDriver.shapValue.toFixed(2)} kW
              </strong>
              {strongestOffset && <>; {strongestOffset.label.toLowerCase()} offsets some demand.</>}
            </p>
          </div>
        </section>

        <section className="widget-card global-importance-card" aria-labelledby="global-importance-title">
          <div className="explainability-card-heading">
            <div>
              <span className="explainability-kicker">GLOBAL EXPLANATION</span>
              <h2 id="global-importance-title">What usually matters?</h2>
              <p>Average absolute SHAP contribution across test examples.</p>
            </div>
            <Info size={16} className="explainability-muted-icon" aria-hidden="true" />
          </div>
          <ol className="global-importance-list">
            {data.globalImportance.map((item, index) => (
              <li key={item.feature}>
                <div className="importance-label-row">
                  <span><i>{index + 1}</i>{item.label}</span>
                  <b>{item.importance.toFixed(2)} <small>kW</small></b>
                </div>
                <div
                  className="importance-track"
                  role="progressbar"
                  aria-label={`${item.label} global importance`}
                  aria-valuemin="0"
                  aria-valuemax={maxImportance}
                  aria-valuenow={item.importance}
                >
                  <span style={{ width: `${(item.importance / maxImportance) * 100}%` }} />
                </div>
              </li>
            ))}
          </ol>
          <p className="importance-footnote">Higher values mean a feature has a larger average influence on model output; they do not indicate whether demand rises or falls.</p>
        </section>
      </div>

      <aside className="explainability-note">
        <span><Info size={15} /></span>
        <p>
          <b>{data.source === "demo" ? "Illustrative demo values." : "Reading SHAP values."}</b>{" "}
          {data.source === "demo"
            ? "Feature contributions and global importance are sample data for this UI. Connect the trained model endpoint to show calculated explanations."
            : data.explanation}
        </p>
      </aside>
    </>
  );
}

export default function ExplainabilityPage({ user, onLogout }) {
  const [sample, setSample] = useState("evening");
  const reduceMotion = useReducedMotion();
  const { data, error, isLoading, isError, refetch } = useQuery({
    queryKey: ["explainability", sample],
    queryFn: () => getExplainabilityData({ sample }),
  });
  const variants = {
    initial: { opacity: 0, y: reduceMotion ? 0 : 10 },
    animate: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.3 } },
  };

  return (
    <DashboardLayout user={user} onLogout={onLogout} activePage="Explainability">
      <motion.div
        className="explainability-page"
        initial="initial"
        animate="animate"
        variants={{ animate: { transition: { staggerChildren: reduceMotion ? 0 : 0.06 } } }}
      >
        <motion.header className="explainability-heading" variants={variants}>
          <div>
            <div className="dashboard-eyebrow"><span className="eyebrow-dot" /> MODEL INSIGHTS</div>
            <h1>Explainability</h1>
            <p>See which signals are driving your energy forecast, from the overall model to one prediction.</p>
          </div>
          <label className="explanation-sample-control">
            <span className="control-label">EXPLAIN A FORECAST</span>
            <span className="select-control">
              <Clock3 size={15} />
              <select value={sample} onChange={(event) => setSample(event.target.value)} aria-label="Forecast sample">
                {SAMPLE_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
              </select>
            </span>
          </label>
        </motion.header>

        {isError ? (
          <ExplanationError onRetry={() => refetch()} error={error} />
        ) : isLoading || !data ? (
          <div className="explainability-loading" role="status">Loading model explanations…</div>
        ) : (
          <motion.div variants={variants}>
            <ExplainabilityContent data={data} />
          </motion.div>
        )}
      </motion.div>
    </DashboardLayout>
  );
}
