import { useMemo, useState } from "react";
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
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Check,
  CircleHelp,
  RefreshCw,
  Sparkles,
  Target,
  Trophy,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { getModelComparisonData } from "../api/client.js";
import DashboardLayout from "../components/layout/DashboardLayout.jsx";

const MODEL_COLORS = {
  baseline: "#a6aea8",
  rf: "#c8924f",
  xgb: "#429b6c",
  lstm: "#8c75c3",
};
const METRICS = [
  { key: "mae", label: "MAE", unit: "kW", direction: "lower", description: "Mean absolute error. Average absolute difference between predicted and actual demand." },
  { key: "rmse", label: "RMSE", unit: "kW", direction: "lower", description: "Root mean squared error. Penalizes larger forecast errors more strongly." },
  { key: "r2", label: "R²", unit: "", direction: "higher", description: "Coefficient of determination. Higher is better; a negative score is worse than predicting the mean." },
  { key: "mape", label: "MAPE", unit: "%", direction: "lower", description: "Mean absolute percentage error. Zero actual values are excluded." },
  { key: "wape", label: "WAPE", unit: "%", direction: "lower", description: "Weighted absolute percentage error, normalized by total actual demand." },
];

function metricValue(metric, value) {
  return metric.unit === "%" ? `${value.toFixed(2)}%` : `${value.toFixed(3)}${metric.unit ? ` ${metric.unit}` : ""}`;
}

function bestModel(models, metric) {
  return [...models].sort((first, second) => metric.direction === "higher"
    ? second[metric.key] - first[metric.key]
    : first[metric.key] - second[metric.key])[0];
}

function ComparisonTooltip({ active, payload, label, metric }) {
  if (!active || !payload?.length) return null;
  const model = payload[0].payload;
  return (
    <div className="comparison-tooltip">
      <b>{model.name}</b>
      <span>{metric.label}: {metricValue(metric, model[metric.key])}</span>
    </div>
  );
}

function ModelSummaryCard({ title, value, note, icon: Icon, tone }) {
  return (
    <article className={`model-summary-card ${tone}`}>
      <span className="model-summary-icon"><Icon size={16} /></span>
      <span><small>{title}</small><b>{value}</b><em>{note}</em></span>
    </article>
  );
}

function ModelComparisonError({ onRetry }) {
  return (
    <div className="model-comparison-error" role="alert">
      <span><BarChart3 size={19} /></span>
      <b>Model results couldn't be loaded.</b>
      <small>Check the API connection and try again.</small>
      <button type="button" onClick={onRetry}><RefreshCw size={14} /> Retry</button>
    </div>
  );
}

function ModelComparisonContent({ data, metric, setMetric }) {
  const navigate = useNavigate();
  const ranking = useMemo(() => [...data.models].sort((first, second) => metric.direction === "higher"
    ? second[metric.key] - first[metric.key]
    : first[metric.key] - second[metric.key]), [data.models, metric]);
  const selectedWinner = ranking[0];
  const modelLeaders = useMemo(() => {
    const wins = Object.fromEntries(data.models.map((model) => [model.id, 0]));
    METRICS.forEach((item) => { wins[bestModel(data.models, item).id] += 1; });
    return wins;
  }, [data.models]);
  const overallWinner = [...data.models].sort((first, second) => (
    modelLeaders[second.id] - modelLeaders[first.id] || second.r2 - first.r2
  ))[0];
  const bestByMetric = bestModel(data.models, metric);
  const primaryLeaders = METRICS
    .filter((item) => item.key !== "mape" && bestModel(data.models, item).id === overallWinner.id)
    .map((item) => item.label);
  const mapeLeader = bestModel(data.models, METRICS.find((item) => item.key === "mape"));
  const reduceMotion = useReducedMotion();
  const variants = {
    initial: { opacity: 0, y: reduceMotion ? 0 : 10 },
    animate: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.3 } },
  };

  return (
    <motion.div variants={variants}>
      <div className="model-comparison-summary">
        <ModelSummaryCard
          title="Overall leader"
          value={overallWinner.name}
          note={`Leads ${modelLeaders[overallWinner.id]} of ${METRICS.length} metrics`}
          icon={Trophy}
          tone="leader"
        />
        <ModelSummaryCard
          title={`Best ${metric.label}`}
          value={bestByMetric.name}
          note={metricValue(metric, bestByMetric[metric.key])}
          icon={metric.direction === "lower" ? ArrowDown : ArrowUp}
          tone="metric"
        />
        <ModelSummaryCard
          title="Evaluation split"
          value={`${data.split.test}% test`}
          note={`${data.split.train}% train · ${data.split.validation}% validation`}
          icon={Target}
          tone="split"
        />
      </div>

      <div className="model-comparison-grid">
        <section className="widget-card metric-comparison-card" aria-labelledby="metric-comparison-title">
          <div className="model-card-heading">
            <div>
              <span className="model-comparison-kicker">HELD-OUT TEST PERFORMANCE</span>
              <h2 id="metric-comparison-title">Compare model metrics</h2>
              <p>{metric.description}</p>
            </div>
            <span className="metric-goal-pill">
              {metric.direction === "lower" ? <ArrowDown size={12} /> : <ArrowUp size={12} />}
              {metric.direction === "lower" ? "Lower is better" : "Higher is better"}
            </span>
          </div>
          <div className="metric-tabs" role="group" aria-label="Select comparison metric">
            {METRICS.map((item) => (
              <button
                type="button"
                key={item.key}
                className={metric.key === item.key ? "selected" : ""}
                aria-pressed={metric.key === item.key}
                title={item.description}
                onClick={() => setMetric(item)}
              >
                {item.label}<CircleHelp size={11} />
              </button>
            ))}
          </div>
          <div className="model-metric-chart" role="img" aria-label={`Horizontal comparison of model ${metric.label} scores`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ranking} layout="vertical" margin={{ top: 5, right: 24, left: 0, bottom: 3 }}>
                <CartesianGrid horizontal={false} stroke="var(--chart-grid)" strokeDasharray="3 5" />
                <XAxis
                  type="number"
                  domain={["dataMin - 0.08", "dataMax + 0.08"]}
                  tick={{ fill: "var(--chart-muted)", fontSize: 9 }}
                  tickFormatter={(value) => metric.unit === "%" ? `${Number(value).toFixed(0)}%` : Number(value).toFixed(2)}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis type="category" dataKey="name" width={105} tick={{ fill: "var(--muted)", fontSize: 9 }} axisLine={false} tickLine={false} />
                {metric.key === "r2" && <ReferenceLine x={0} stroke="var(--chart-muted)" strokeDasharray="3 3" />}
                <Tooltip content={<ComparisonTooltip metric={metric} />} cursor={{ fill: "var(--accent-soft)", opacity: 0.5 }} />
                <Bar dataKey={metric.key} name={metric.label} barSize={23} radius={[0, 4, 4, 0]}>
                  {ranking.map((model) => <Cell key={model.id} fill={MODEL_COLORS[model.id] || "#7e8d83"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="metric-chart-caption">
            <span><i style={{ background: MODEL_COLORS[bestByMetric.id] }} /> Best on {metric.label}: <b>{bestByMetric.name}</b></span>
            <span>{metric.unit || "score"} · chronological test set</span>
          </div>
        </section>

        <section className="widget-card model-insight-card" aria-labelledby="model-insight-title">
          <div className="model-insight-icon"><Sparkles size={17} /></div>
          <span className="model-comparison-kicker">WHAT THE RESULTS SAY</span>
          <h2 id="model-insight-title">Results favor {overallWinner.name}</h2>
          <p>
            {overallWinner.name} leads on {primaryLeaders.join(", ")}.{" "}
            {mapeLeader.id !== overallWinner.id
              ? `${mapeLeader.name} has the lowest MAPE.`
              : "It also has the lowest MAPE."}
          </p>
          <div className="model-insight-divider" />
          <div className="model-insight-row">
            <span>Selected metric leader</span>
            <b><i style={{ background: MODEL_COLORS[selectedWinner.id] }} /> {selectedWinner.name}</b>
          </div>
          <div className="model-insight-row">
            <span>Model count</span>
            <b>{data.models.length} evaluated</b>
          </div>
          <button type="button" onClick={() => navigate("/predictions")}>
            View predictions <ArrowRight size={14} />
          </button>
        </section>
      </div>

      <section className="widget-card model-scorecard" aria-labelledby="model-scorecard-title">
        <div className="model-card-heading">
          <div>
            <span className="model-comparison-kicker">FULL SCORECARD</span>
            <h2 id="model-scorecard-title">Test-set metrics by model</h2>
            <p>All models were evaluated against the same chronological holdout.</p>
          </div>
          <span className="model-scorecard-source"><Check size={12} /> {data.source === "saved_test_metrics" ? "Saved evaluation results" : "Model evaluation"}</span>
        </div>
        <div className="model-scorecard-table-wrap" role="region" aria-label="Model metrics table" tabIndex="0">
          <table>
            <thead>
              <tr><th>Model</th><th>MAE <small>↓ kW</small></th><th>RMSE <small>↓ kW</small></th><th>R² <small>↑</small></th><th>MAPE <small>↓ %</small></th><th>WAPE <small>↓ %</small></th></tr>
            </thead>
            <tbody>
              {data.models.map((model) => (
                <tr key={model.id} className={model.id === overallWinner.id ? "overall-model-leader" : ""}>
                  <th scope="row"><i style={{ background: MODEL_COLORS[model.id] }} />{model.name}{model.id === overallWinner.id && <span>TOP</span>}</th>
                  {METRICS.map((item) => (
                    <td key={item.key} className={bestModel(data.models, item).id === model.id ? "metric-leader-cell" : ""}>
                      {metricValue(item, model[item.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <aside className="model-comparison-note">
        <span><CircleHelp size={15} /></span>
        <p>
          <b>{data.source === "saved_test_metrics" ? "Based on saved test-set results." : "Evaluation details."}</b>{" "}
          Metrics use a chronological {data.split.train}/{data.split.validation}/{data.split.test} train/validation/test split. Lower MAE, RMSE, MAPE, and WAPE are better; higher R² is better. MAPE excludes zero-actual rows.
        </p>
      </aside>
    </motion.div>
  );
}

export default function ModelComparisonPage({ user, onLogout }) {
  const [metric, setMetric] = useState(METRICS[0]);
  const reduceMotion = useReducedMotion();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["model-comparison"],
    queryFn: getModelComparisonData,
  });
  const headingVariants = {
    initial: { opacity: 0, y: reduceMotion ? 0 : 10 },
    animate: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.3 } },
  };

  return (
    <DashboardLayout user={user} onLogout={onLogout} activePage="Model comparison">
      <div className="model-comparison-page">
        <motion.header className="model-comparison-heading" initial="initial" animate="animate" variants={headingVariants}>
          <div>
            <div className="dashboard-eyebrow"><span className="eyebrow-dot" /> MODEL BENCHMARK</div>
            <h1>Model comparison</h1>
            <p>Compare forecasting models on the same held-out test data and choose the metric that matters to you.</p>
          </div>
        </motion.header>
        {isError ? (
          <ModelComparisonError onRetry={() => refetch()} />
        ) : isLoading || !data ? (
          <div className="model-comparison-loading" role="status">Loading model evaluation results…</div>
        ) : (
          <ModelComparisonContent data={data} metric={metric} setMetric={setMetric} />
        )}
      </div>
    </DashboardLayout>
  );
}
