import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowDownRight,
  ArrowRight,
  BatteryCharging,
  Check,
  Clock3,
  Info,
  Lightbulb,
  RefreshCw,
  Sparkles,
  Thermometer,
  TrendingDown,
  Utensils,
  WashingMachine,
  Zap,
} from "lucide-react";
import toast from "react-hot-toast";
import { getRecommendationsData } from "../api/client.js";
import DashboardLayout from "../components/layout/DashboardLayout.jsx";

const COMFORT_LEVELS = ["Eco", "Balanced", "Comfort"];
const FILTERS = [
  { value: "all", label: "All suggestions" },
  { value: "Peak reduction", label: "Reduce peak use" },
  { value: "Off-peak scheduling", label: "Off-peak schedule" },
];
const APPLIANCE_ICONS = {
  "washing-machine": WashingMachine,
  dishwasher: Utensils,
  "water-heater": Thermometer,
  "ev-charger": BatteryCharging,
};

function getApplianceVisual(item) {
  const identity = `${item.id} ${item.appliance}`.toLowerCase();
  if (/washing|washer|laundry/.test(identity)) return "washer";
  if (/dishwasher/.test(identity)) return "dishwasher";
  if (/water.?heater|geyser|boiler/.test(identity)) return "water-heater";
  if (/\bev\b|charger|charging|electric vehicle/.test(identity)) return "ev-charger";
  if (/air.?condition|aircon|(^|\W)ac(\W|$)|hvac/.test(identity)) return "air-conditioner";
  if (/refrigerator|fridge/.test(identity)) return "refrigerator";
  return "appliance";
}

function ApplianceIllustration({ applianceId, type }) {
  const gradientId = `appliance-${String(applianceId).replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg className="recommendation-appliance-art" viewBox="0 0 140 140" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${gradientId}-front`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--appliance-highlight)" />
          <stop offset="1" stopColor="var(--appliance-face)" />
        </linearGradient>
        <linearGradient id={`${gradientId}-side`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--appliance-side)" />
          <stop offset="1" stopColor="var(--appliance-shadow-color)" />
        </linearGradient>
        <linearGradient id={`${gradientId}-top`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--appliance-highlight)" />
          <stop offset="1" stopColor="var(--appliance-side)" />
        </linearGradient>
        <radialGradient id={`${gradientId}-glass`} cx="0" cy="0" r="1" gradientTransform="matrix(28 30 -28 26 49 52)" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--appliance-glass-highlight)" />
          <stop offset="1" stopColor="var(--appliance-glass)" />
        </radialGradient>
      </defs>
      <ellipse cx="70" cy="121" rx="43" ry="7" fill="var(--appliance-shadow-color)" opacity=".55" />
      {type === "washer" && (
        <g stroke="var(--appliance-outline)" strokeLinejoin="round" strokeWidth="1.5">
          <path d="m35 34 44-15 25 9-45 16-24-10Z" fill={`url(#${gradientId}-top)`} />
          <path d="m79 19 25 9v76l-25-9V19Z" fill={`url(#${gradientId}-side)`} />
          <path d="m35 34 44-15v76l-44 15V34Z" fill={`url(#${gradientId}-front)`} />
          <path d="m41 39 32-11v11L41 50V39Z" fill="var(--appliance-panel)" />
          <circle cx="66" cy="34" r="3" fill="var(--accent)" stroke="none" />
          <ellipse cx="57" cy="72" rx="15" ry="19" fill="var(--appliance-side)" />
          <ellipse cx="57" cy="71" rx="11" ry="14" fill={`url(#${gradientId}-glass)`} />
          <path d="M48 62c4-5 10-7 15-6" stroke="var(--appliance-highlight)" strokeLinecap="round" opacity=".8" />
          <path d="m42 102 5-2m24-6 5-2m10-64 4 2" stroke="var(--appliance-outline)" strokeLinecap="round" />
        </g>
      )}
      {type === "dishwasher" && (
        <g stroke="var(--appliance-outline)" strokeLinejoin="round" strokeWidth="1.5">
          <path d="m35 34 44-15 25 9-45 16-24-10Z" fill={`url(#${gradientId}-top)`} />
          <path d="m79 19 25 9v76l-25-9V19Z" fill={`url(#${gradientId}-side)`} />
          <path d="m35 34 44-15v76l-44 15V34Z" fill={`url(#${gradientId}-front)`} />
          <path d="m41 39 32-11v11L41 50V39Z" fill="var(--appliance-panel)" />
          <circle cx="68" cy="33" r="2.5" fill="var(--accent)" stroke="none" />
          <path d="m49 56 21-7m-21 17 21-7m-21 17 21-7m-21 17 21-7" stroke="var(--appliance-side)" strokeLinecap="round" />
          <path d="m50 59 1 4m9-7 1 4m-11 13 1 4m9-7 1 4m-11 13 1 4m9-7 1 4" stroke="var(--appliance-highlight)" strokeLinecap="round" opacity=".8" />
          <path d="m43 101 4-1m24-8 4-1m10-64 4 2" stroke="var(--appliance-outline)" strokeLinecap="round" />
        </g>
      )}
      {type === "water-heater" && (
        <g stroke="var(--appliance-outline)" strokeLinejoin="round" strokeWidth="1.5">
          <path d="M43 43c0-8 12-15 27-15s27 7 27 15v55c0 8-12 15-27 15s-27-7-27-15V43Z" fill={`url(#${gradientId}-front)`} />
          <path d="M88 34c6 3 9 6 9 9v55c0 5-4 9-11 12V39l2-5Z" fill={`url(#${gradientId}-side)`} stroke="none" />
          <ellipse cx="70" cy="43" rx="27" ry="14" fill={`url(#${gradientId}-top)`} />
          <path d="M43 98c0 8 12 15 27 15s27-7 27-15" />
          <rect x="61" y="58" width="18" height="22" rx="5" fill="var(--appliance-panel)" />
          <circle cx="70" cy="68" r="5" fill="var(--accent)" stroke="none" />
          <path d="M66 68h8m-4-4v8" stroke="var(--appliance-highlight)" strokeLinecap="round" />
          <path d="M53 45c3-4 8-7 13-8" stroke="var(--appliance-highlight)" strokeLinecap="round" opacity=".8" />
          <path d="M58 113v5m24-5v5" strokeLinecap="round" />
        </g>
      )}
      {type === "ev-charger" && (
        <g stroke="var(--appliance-outline)" strokeLinejoin="round" strokeWidth="1.5">
          <path d="m48 33 36-12 18 8-37 13-17-9Z" fill={`url(#${gradientId}-top)`} />
          <path d="m84 21 18 8v62l-18 7V21Z" fill={`url(#${gradientId}-side)`} />
          <path d="m48 33 36-12v70l-36 12V33Z" fill={`url(#${gradientId}-front)`} />
          <path d="m55 41 22-7v24l-22 8V41Z" fill="var(--appliance-panel)" />
          <path d="m68 42-7 12h6l-3 8 10-14h-6l3-6h-3Z" fill="var(--accent)" stroke="none" />
          <path d="M89 53c16 9 20 19 14 29-5 7-13 9-13 17" stroke="var(--appliance-outline)" strokeLinecap="round" />
          <path d="m89 94 8-3 4 9-8 4-4-10Z" fill={`url(#${gradientId}-top)`} />
          <path d="m56 105 22-7v8l-22 7v-8Z" fill="var(--appliance-side)" />
          <path d="m60 117 18-6v4l-18 6v-4Z" fill="var(--appliance-outline)" stroke="none" />
        </g>
      )}
      {type === "air-conditioner" && (
        <g stroke="var(--appliance-outline)" strokeLinejoin="round" strokeWidth="1.5">
          <path d="m25 51 58-19 31 11-59 21-30-14Z" fill={`url(#${gradientId}-top)`} />
          <path d="m83 32 31 11v35L83 67V32Z" fill={`url(#${gradientId}-side)`} />
          <path d="m25 51 58-19v35L25 87V51Z" fill={`url(#${gradientId}-front)`} />
          <path d="m31 57 47-16v15L31 73V57Z" fill="var(--appliance-panel)" />
          <circle cx="70" cy="48" r="2.5" fill="var(--accent)" stroke="none" />
          <path d="m33 78 46-15m-38 17 37-12m-27 14 26-9" stroke="var(--appliance-side)" strokeLinecap="round" />
          <path d="m40 89 41-14" stroke="var(--appliance-highlight)" strokeLinecap="round" opacity=".8" />
        </g>
      )}
      {type === "refrigerator" && (
        <g stroke="var(--appliance-outline)" strokeLinejoin="round" strokeWidth="1.5">
          <path d="m37 31 43-14 24 9-44 15-23-10Z" fill={`url(#${gradientId}-top)`} />
          <path d="m80 17 24 9v83l-24-9V17Z" fill={`url(#${gradientId}-side)`} />
          <path d="m37 31 43-14v83l-43 15V31Z" fill={`url(#${gradientId}-front)`} />
          <path d="m37 67 43-14" stroke="var(--appliance-outline)" />
          <path d="m72 44 2 0m-2 34 2-1" stroke="var(--accent)" strokeLinecap="round" strokeWidth="3" />
          <path d="M44 38c8-4 17-7 25-9" stroke="var(--appliance-highlight)" strokeLinecap="round" opacity=".8" />
          <path d="m45 113 5-2m25-8 5-2m9-80 5 2" strokeLinecap="round" />
        </g>
      )}
      {type === "appliance" && (
        <g stroke="var(--appliance-outline)" strokeLinejoin="round" strokeWidth="1.5">
          <path d="m39 34 42-14 23 9-43 14-22-9Z" fill={`url(#${gradientId}-top)`} />
          <path d="m81 20 23 9v74l-23-9V20Z" fill={`url(#${gradientId}-side)`} />
          <path d="m39 34 42-14v74l-42 14V34Z" fill={`url(#${gradientId}-front)`} />
          <rect x="49" y="47" width="23" height="24" rx="5" fill="var(--appliance-panel)" />
          <path d="m59 50-7 12h6l-2 7 10-13h-6l3-6h-4Z" fill="var(--accent)" stroke="none" />
        </g>
      )}
    </svg>
  );
}

function formatTime(hour) {
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;
  return `${displayHour}:00 ${suffix}`;
}

function money(value) {
  return `₹${Number(value).toFixed(2)}`;
}

function RecommendationCard({ item, inPlan, onTogglePlan }) {
  const Icon = APPLIANCE_ICONS[item.id] || Zap;
  const visual = getApplianceVisual(item);
  return (
    <article className="widget-card recommendation-card">
      <div className="recommendation-card-hero">
        <div className="recommendation-card-copy">
          <div className="recommendation-card-top">
            <span className="recommendation-appliance-icon"><Icon size={18} /></span>
            <span className="recommendation-category">{item.category}</span>
          </div>
          <h2>{item.appliance}</h2>
          <p className="recommendation-reason">{item.reason}</p>
          {item.estimated_saving > 0 && (
            <span className="recommendation-saving-chip"><TrendingDown size={12} /> {money(item.estimated_saving)} / run</span>
          )}
        </div>
        <div className={`recommendation-illustration recommendation-illustration-${visual}`}>
          <ApplianceIllustration applianceId={item.id} type={visual} />
        </div>
      </div>
      <div className="recommendation-schedule">
        <span><small>Current start</small><b>{formatTime(item.baseline_start_hour)}</b></span>
        <ArrowRight size={16} aria-hidden="true" />
        <span className="recommendation-suggested-time"><small>Suggested start</small><b>{formatTime(item.start_hour)}</b></span>
        <span className="recommendation-duration"><Clock3 size={12} /> {item.duration}h</span>
      </div>
      <div className="recommendation-card-footer">
        <span><Zap size={12} /> {item.power.toFixed(1)} kW · per complete run</span>
        <button
          type="button"
          className={inPlan ? "recommendation-added" : ""}
          aria-pressed={inPlan}
          onClick={() => onTogglePlan(item)}
        >
          {inPlan ? <Check size={13} /> : <Lightbulb size={13} />}
          {inPlan ? "Added to plan" : "Add to plan"}
        </button>
      </div>
    </article>
  );
}

function RecommendationsError({ onRetry }) {
  return (
    <div className="recommendations-error" role="alert">
      <span><Lightbulb size={19} /></span>
      <b>Recommendations couldn't be generated.</b>
      <small>Check the API connection and try again.</small>
      <button type="button" onClick={onRetry}><RefreshCw size={14} /> Retry</button>
    </div>
  );
}

function RecommendationsContent({ data, comfortLevel, setComfortLevel, isFetching, refetch, plannedIds, onTogglePlan }) {
  const [filter, setFilter] = useState("all");
  const filteredSchedule = useMemo(
    () => filter === "all" ? data.schedule : data.schedule.filter((item) => item.category === filter),
    [data.schedule, filter],
  );
  const reducedMotion = useReducedMotion();
  const pageVariants = {
    initial: { opacity: 0, y: reducedMotion ? 0 : 10 },
    animate: { opacity: 1, y: 0, transition: { duration: reducedMotion ? 0 : 0.3 } },
  };

  return (
    <motion.div variants={pageVariants}>
      <section className="recommendation-optimizer widget-card" aria-label="Schedule optimizer">
        <div className="recommendation-optimizer-copy">
          <span className="recommendation-eyebrow"><Sparkles size={13} /> SCHEDULE OPTIMIZER</span>
          <h2>Shift flexible loads away from peak rates.</h2>
          <p>Suggested appliance start times balance tariff savings with your comfort preference.</p>
          <span className={`recommendation-data-badge ${data.source === "demo" ? "demo" : ""}`}>
            <i /> {data.source === "demo" ? "SIMULATED ESTIMATE" : "OPTIMIZED SCHEDULE"}
          </span>
        </div>
        <div className="recommendation-savings-highlight">
          <small>Estimated savings</small>
          <b>{money(data.savings)}</b>
          <span>{data.percent_saved.toFixed(1)}% lower for these appliance runs</span>
        </div>
        <div className="recommendation-optimizer-controls">
          <label>
            <span className="control-label">COMFORT PREFERENCE</span>
            <span className="select-control">
              <Lightbulb size={15} />
              <select value={comfortLevel} onChange={(event) => setComfortLevel(event.target.value)} aria-label="Comfort preference">
                {COMFORT_LEVELS.map((level) => <option value={level} key={level}>{level}</option>)}
              </select>
            </span>
          </label>
          <button type="button" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw size={14} className={isFetching ? "recommendation-spinning" : ""} />
            {isFetching ? "Optimizing…" : "Optimize schedule"}
          </button>
        </div>
      </section>

      <section className="recommendation-cost-overview" aria-label="Cost comparison">
        <article className="recommendation-cost-card">
          <span>Baseline cost</span><b>{money(data.baseline_cost)}</b><small>Current start times</small>
        </article>
        <div className="recommendation-cost-progress" aria-label={`${data.percent_saved.toFixed(1)} percent estimated cost reduction`}>
          <span><i style={{ width: `${Math.min(data.percent_saved, 100)}%` }} /></span>
          <small><ArrowDownRight size={12} /> Estimated reduction</small>
        </div>
        <article className="recommendation-cost-card optimized">
          <span>Optimized cost</span><b>{money(data.optimized_cost)}</b><small>Suggested start times</small>
        </article>
      </section>

      <div className="recommendation-section-heading">
        <div>
          <h2>Suggested appliance schedule</h2>
          <p>Choose the ideas that fit your household routine.</p>
        </div>
        <span className="recommendation-plan-count">
          <Check size={13} /> {plannedIds.length} added to plan
        </span>
      </div>

      <div className="recommendation-filters" role="group" aria-label="Filter recommendations">
        {FILTERS.map((item) => (
          <button
            type="button"
            key={item.value}
            className={filter === item.value ? "selected" : ""}
            aria-pressed={filter === item.value}
            onClick={() => setFilter(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {filteredSchedule.length > 0 ? (
        <div className="recommendation-grid">
          {filteredSchedule.map((item) => (
            <RecommendationCard
              key={item.id}
              item={item}
              inPlan={plannedIds.includes(item.id)}
              onTogglePlan={onTogglePlan}
            />
          ))}
        </div>
      ) : (
        <p className="recommendation-empty">No suggestions match this filter.</p>
      )}

      <aside className="recommendations-note">
        <span><Info size={15} /></span>
        <p>
          <b>{data.source === "demo" ? "Demo tariff assumptions." : "Cost estimates are approximate."}</b>{" "}
          Costs compare one complete run of each flexible appliance using the configured rates: ₹5.50/kWh off-peak, ₹7.50/kWh normal, and ₹10.50/kWh peak. Actual savings depend on your utility tariff and usage.
        </p>
      </aside>
    </motion.div>
  );
}

export default function RecommendationsPage({ user, onLogout }) {
  const [comfortLevel, setComfortLevel] = useState("Balanced");
  const [plannedIds, setPlannedIds] = useState([]);
  const reduceMotion = useReducedMotion();
  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ["recommendations", comfortLevel],
    queryFn: () => getRecommendationsData({ comfortLevel }),
  });
  const headingVariants = {
    initial: { opacity: 0, y: reduceMotion ? 0 : 10 },
    animate: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.3 } },
  };

  function togglePlan(item) {
    const alreadyPlanned = plannedIds.includes(item.id);
    setPlannedIds((current) => alreadyPlanned
      ? current.filter((id) => id !== item.id)
      : [...current, item.id]);
    toast.success(alreadyPlanned ? `${item.appliance} removed from your plan.` : `${item.appliance} added to your plan.`);
  }

  return (
    <DashboardLayout user={user} onLogout={onLogout} activePage="Recommendations">
      <div className="recommendations-page">
        <motion.header className="recommendations-heading" initial="initial" animate="animate" variants={headingVariants}>
          <div>
            <div className="dashboard-eyebrow"><span className="eyebrow-dot" /> SMARTER ENERGY ROUTINES</div>
            <h1>Recommendations</h1>
            <p>Practical schedule changes to help reduce peak demand and lower estimated energy costs.</p>
          </div>
        </motion.header>

        {isError ? (
          <RecommendationsError onRetry={() => refetch()} />
        ) : isLoading || !data ? (
          <div className="recommendations-loading" role="status">Preparing your appliance schedule…</div>
        ) : (
          <RecommendationsContent
            data={data}
            comfortLevel={comfortLevel}
            setComfortLevel={setComfortLevel}
            isFetching={isFetching}
            refetch={refetch}
            plannedIds={plannedIds}
            onTogglePlan={togglePlan}
          />
        )}
      </div>
    </DashboardLayout>
  );
}
