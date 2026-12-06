import { useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import CountUp from "react-countup";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  Clock3,
  Download,
  FileImage,
  FileText,
  Leaf,
  Maximize2,
  MoreHorizontal,
  RefreshCw,
  Settings2,
  Sparkles,
  Zap,
} from "lucide-react";
import toast from "react-hot-toast";
import { getDashboardData } from "../api/client.js";
import DashboardLayout from "../components/layout/DashboardLayout.jsx";

const RANGE_OPTIONS = [
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "custom", label: "Custom" },
];
const WIDGETS = [
  { id: "kpis", label: "KPI cards" },
  { id: "usage", label: "Energy usage chart" },
  { id: "heatmap", label: "Peak-hour patterns" },
  { id: "insights", label: "Insights" },
];
const DEFAULT_VISIBILITY = { kpis: true, usage: true, heatmap: true, insights: true };
const DEFAULT_PREFERENCES = { density: "comfortable", chartType: "area" };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HOUR_LABELS = [0, 3, 6, 9, 12, 15, 18, 21];

function readStoredJson(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? { ...fallback, ...JSON.parse(stored) } : fallback;
  } catch {
    return fallback;
  }
}

function persistJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    toast.error("Dashboard preferences could not be saved in this browser.");
  }
}

function getDisplayName(user) {
  const firstWord = String(user || "there").trim().split(/[\s._@-]+/).find(Boolean) || "there";
  const capitalized = firstWord.charAt(0).toUpperCase() + firstWord.slice(1);
  return capitalized.length > 16 ? `${capitalized.slice(0, 15)}…` : capitalized;
}

function relativeChange(value, previous) {
  if (!Number.isFinite(value) || !Number.isFinite(previous) || Math.abs(previous) < 1e-8) return null;
  return ((value - previous) / Math.abs(previous)) * 100;
}

function getDayComparison(data) {
  const latestDate = (data?.lastTimestamp || data?.usage?.at(-1)?.timestamp)?.slice(0, 10);
  const latestDay = data?.usage?.filter((point) => point.timestamp?.slice(0, 10) === latestDate) || [];
  const current = latestDay.reduce((sum, point) => sum + (Number(point.usage) || 0), 0);
  const previous = latestDay.reduce((sum, point) => sum + (Number(point.previous) || 0), 0);
  return {
    usage: relativeChange(current, previous),
    current: latestDay,
    previous,
  };
}

function summarizeHeatmap(data) {
  const values = (data || []).flatMap((row) => row.hours.map(Number)).filter(Number.isFinite);
  if (!values.length) return null;

  const hourAverages = Array.from({ length: 24 }, (_, hour) => {
    const column = (data || []).map((row) => Number(row.hours[hour])).filter(Number.isFinite);
    return column.length ? column.reduce((sum, value) => sum + value, 0) / column.length : 0;
  });
  const weekdayValues = (data || []).filter((row) => !["Sat", "Sun"].includes(row.day)).flatMap((row) => row.hours.map(Number)).filter(Number.isFinite);
  const weekendValues = (data || []).filter((row) => ["Sat", "Sun"].includes(row.day)).flatMap((row) => row.hours.map(Number)).filter(Number.isFinite);
  const average = (items) => items.length ? items.reduce((sum, value) => sum + value, 0) / items.length : 0;
  const peakHour = hourAverages.indexOf(Math.max(...hourAverages));
  const lowestHour = hourAverages.indexOf(Math.min(...hourAverages));
  const weekdayAverage = average(weekdayValues);
  const weekendAverage = average(weekendValues);
  const peakAverage = hourAverages[peakHour];
  const lowAverage = hourAverages[lowestHour];

  return {
    peakHour,
    peakAverage,
    lowestHour,
    weekdayAverage,
    weekendAverage,
    weekendChange: relativeChange(weekendAverage, weekdayAverage),
    peakWindowDifference: peakAverage - lowAverage,
    values,
  };
}

function formatHour(hour) {
  return new Date(2024, 0, 1, hour).toLocaleTimeString("en", { hour: "numeric" });
}

function getPeakTitle(hour) {
  if (hour >= 17 && hour <= 21) return "Evening peak detected";
  if (hour >= 5 && hour <= 11) return "Morning peak detected";
  if (hour >= 12 && hour <= 16) return "Midday peak detected";
  return "Overnight peak detected";
}

function PageHeader({ user, date, source, onExport, exportOpen, exportButtonRef, onCustomize, customizing, customizeButtonRef, children }) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  return (
    <>
      <header className="dashboard-heading">
        <div className="dashboard-heading-copy">
          <div className="dashboard-eyebrow"><span className="eyebrow-dot" /> YOUR ENERGY AT A GLANCE</div>
          <h1>Good {greeting}, {getDisplayName(user)}</h1>
          <p>A considered view of your home&apos;s energy use.</p>
        </div>
        <div className="dashboard-heading-actions">
          <button ref={customizeButtonRef} type="button" className={`customize-button ${customizing ? "active" : ""}`} onClick={onCustomize} aria-expanded={customizing}>
            <Settings2 size={16} /><span>Customize</span><ChevronDown size={14} />
          </button>
          <div className="export-menu-wrap">
            <button ref={exportButtonRef} type="button" className="export-button" onClick={onExport} aria-expanded={exportOpen} aria-haspopup="menu">
              <Download size={15} /><span>Export</span><ChevronDown size={14} />
            </button>
            {children}
          </div>
        </div>
      </header>
      <div className="dashboard-meta-row">
        <span className="today-date"><Clock3 size={15} />Latest record · {date}</span>
        <span className={`mock-badge ${source === "demo" ? "demo" : ""}`}>
          <span />{source === "demo" ? "Demo data" : source === "csv_import" ? "CSV import" : "Historical dataset"}
        </span>
      </div>
    </>
  );
}

function CustomizePanel({ open, visibility, preferences, onToggle, onPreference, onClose, panelRef }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="customize-panel"
          ref={panelRef}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.15 }}
          role="dialog"
          aria-label="Customize dashboard"
        >
          <div className="customize-panel-heading">
            <span><Settings2 size={16} /> Customize dashboard</span>
            <button type="button" onClick={onClose} aria-label="Close customization"><span aria-hidden="true">×</span></button>
          </div>
          <p>Choose the widgets and density that work for you.</p>
          <div className="widget-toggle-list">
            {WIDGETS.map((widget) => (
              <label key={widget.id}>
                <span>{widget.label}</span>
                <input type="checkbox" checked={visibility[widget.id]} onChange={() => onToggle(widget.id)} />
                <i aria-hidden="true" />
              </label>
            ))}
          </div>
          <label className="customize-select">
            <span>Density</span>
            <select value={preferences.density} onChange={(event) => onPreference("density", event.target.value)}>
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </label>
          <label className="customize-select">
            <span>Default chart</span>
            <select value={preferences.chartType} onChange={(event) => onPreference("chartType", event.target.value)}>
              <option value="line">Line</option>
              <option value="area">Area</option>
              <option value="bar">Bar</option>
            </select>
          </label>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ExportMenu({ open, onChoose, menuRef }) {
  if (!open) return null;
  return (
    <div ref={menuRef} className="dashboard-export-menu" role="menu" aria-label="Export dashboard">
      <button type="button" role="menuitem" onClick={() => onChoose("csv")}><Download size={15} /> CSV data</button>
      <button type="button" role="menuitem" onClick={() => onChoose("png")}><FileImage size={15} /> PNG snapshot</button>
      <button type="button" role="menuitem" onClick={() => onChoose("pdf")}><FileText size={15} /> PDF report</button>
    </div>
  );
}

function KpiCard({ label, value, suffix = "", prefix = "", icon: Icon, change, changeLabel, help, isText = false, reduceMotion }) {
  const lowerIsGood = Number.isFinite(change) && change <= 0;
  const hasChange = Number.isFinite(change);
  return (
    <article className="kpi-card">
      <div className="kpi-topline">
        <span className="kpi-icon"><Icon size={18} /></span>
        <span
          className={`kpi-change ${hasChange ? lowerIsGood ? "positive" : "negative" : "neutral"}`}
          aria-label={hasChange ? `${lowerIsGood ? "down" : "up"} ${Math.abs(change).toFixed(1)}% ${changeLabel}` : `${label} change unavailable; ${changeLabel}`}
        >
          {hasChange
            ? lowerIsGood ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} />
            : <Clock3 size={13} />}
            {hasChange ? `${Math.abs(change).toFixed(1)}%` : "—"}
        </span>
      </div>
      <div className={`kpi-value ${isText ? "text-value" : ""}`}>
        {isText
          ? value
          : <>{prefix}<CountUp end={Number(value) || 0} decimals={typeof value === "number" && Number.isInteger(value) ? 0 : 1} duration={reduceMotion ? 0 : 0.4} preserveValue />{suffix}</>}
      </div>
      <div className="kpi-label">
        {label}
        <button type="button" aria-label={`How ${label} is calculated`} title={help}><CircleHelp size={14} /></button>
      </div>
    </article>
  );
}

function KpiStrip({ data, comparison, reduceMotion }) {
  const metrics = data.metrics;
  const latest = comparison.current[comparison.current.length - 1];
  const dayPeak = comparison.current.reduce((peak, point) => Number(point.usage) > Number(peak?.usage) ? point : peak, null);
  const priorPeak = comparison.current.reduce((peak, point) => Number(point.previous) > Number(peak?.previous) ? point : peak, null);
  const peakChange = relativeChange(Number(dayPeak?.usage), Number(priorPeak?.previous));
  const readingChange = relativeChange(Number(latest?.usage), Number(latest?.previous));
  const isMeasuredData = data.source === "dataset" || data.source === "csv_import";
  const costChange = Number(metrics.costChange);
  const dayLabel = isMeasuredData ? "versus previous day" : "versus demo comparison";
  const costLabel = isMeasuredData ? "versus previous 7 days" : "versus demo comparison";

  return (
    <div className="kpi-strip">
      <KpiCard
        label={isMeasuredData ? "Latest day usage" : "Today’s usage"}
        value={metrics.todayKwh}
        suffix=" kWh"
        icon={Zap}
        change={comparison.usage}
        changeLabel={dayLabel}
        help="Sum of the latest recorded day. Change compares the same hours on the previous day."
        reduceMotion={reduceMotion}
      />
      <KpiCard
        label={isMeasuredData ? "Cost estimate" : "Estimated cost"}
        value={metrics.todayCost}
        prefix="₹"
        icon={Activity}
        change={costChange}
        changeLabel={costLabel}
        help="Estimated from recorded usage and the configured time-of-use tariff; this is not a utility bill."
        reduceMotion={reduceMotion}
      />
      <KpiCard
        label={isMeasuredData ? "Recent peak hour" : "Peak usage hour"}
        value={metrics.peakHour}
        icon={Clock3}
        isText
        change={peakChange}
        changeLabel={dayLabel}
        help="Hour with the highest recorded demand in the latest day; badge compares peak demand with the prior day."
        reduceMotion={reduceMotion}
      />
      <KpiCard
        label="Latest reading"
        value={metrics.predictedDemand}
        suffix=" kW"
        icon={BarChart3}
        change={readingChange}
        changeLabel={dayLabel}
        help="Most recent hourly demand reading. For historical data this is observed, not forecast."
        reduceMotion={reduceMotion}
      />
      <KpiCard
        label="Carbon footprint"
        value={metrics.carbonKg}
        suffix=" kg"
        icon={Leaf}
        change={comparison.usage}
        changeLabel={dayLabel}
        help="Estimated emissions from recorded energy use using the current 0.71 kg/kWh factor."
        reduceMotion={reduceMotion}
      />
    </div>
  );
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const usage = payload.find((entry) => entry.dataKey === "usage");
  const previous = payload.find((entry) => entry.dataKey === "previous");
  return (
    <div className="chart-tooltip">
      <b>{label}</b>
      {usage && <span><i className="tooltip-dot" />Usage: {Number(usage.value).toFixed(2)} kW</span>}
      {previous && Number.isFinite(Number(previous.value)) && (
        <span><i className="tooltip-dot previous" />Previous period: {Number(previous.value).toFixed(2)} kW</span>
      )}
      {usage && previous && Number.isFinite(Number(previous.value)) && (
        <small>Difference: {Number(usage.value) - Number(previous.value) > 0 ? "+" : ""}{(Number(usage.value) - Number(previous.value)).toFixed(2)} kW</small>
      )}
    </div>
  );
}

function SegmentedControl({ value, onChange }) {
  return (
    <div className="segmented-control" role="group" aria-label="Chart display">
      {[["line", "Line", Activity], ["area", "Area", Sparkles], ["bar", "Bar", BarChart3]].map(([type, label, Icon]) => (
        <button type="button" key={type} className={value === type ? "selected" : ""} onClick={() => onChange(type)} aria-pressed={value === type}>
          <Icon size={14} /><span>{label}</span>
        </button>
      ))}
    </div>
  );
}

function ChartCard({ data, range, setRange, chartType, setChartType, onCustomize, isDemo, customDates, setCustomDates, reduceMotion }) {
  const [fullscreen, setFullscreen] = useState(false);
  const [showPrevious, setShowPrevious] = useState(true);
  const cardRef = useRef(null);
  const effectiveRange = range === "custom" ? "30d" : range;
  const chartData = useMemo(() => {
    if (range !== "custom") return data.usage;
    return data.usage.filter((point) => {
      const date = point.timestamp?.slice(0, 10);
      return date >= customDates.start && date <= customDates.end;
    });
  }, [customDates.end, customDates.start, data.usage, range]);
  const peak = chartData.reduce((highest, point) => Number(point.usage) > Number(highest?.usage) ? point : highest, null);
  const chartLabel = peak ? `Usage peaked at ${Number(peak.usage).toFixed(1)} kW at ${peak.label}` : "No usage readings in this range.";
  const Chart = { line: LineChart, area: AreaChart, bar: BarChart }[chartType];
  const tickInterval = effectiveRange === "24h" ? 2 : effectiveRange === "7d" ? 0 : Math.max(0, Math.ceil(chartData.length / 8) - 1);
  const unitLabel = effectiveRange === "24h" ? "kW" : "kWh";
  const hasPrevious = chartData.some((point) => point.previous !== null && point.previous !== undefined && Number.isFinite(Number(point.previous)));

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await cardRef.current?.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      toast.error("Fullscreen mode is not available in this browser.");
    }
  }

  return (
    <section ref={cardRef} className={`widget-card chart-card ${fullscreen ? "chart-fullscreen" : ""} ${chartType === "bar" ? "bar-chart-mode" : ""}`} aria-labelledby="usage-chart-title">
      <header className="chart-card-heading">
        <div>
          <h2 id="usage-chart-title">Energy usage</h2>
          <p>Household demand across the selected period.</p>
          <div className="chart-legend-row">
            <span><i className="legend-dot usage" />Usage</span>
            {hasPrevious && (
              <button type="button" className={showPrevious ? "" : "muted"} onClick={() => setShowPrevious((visible) => !visible)} aria-pressed={showPrevious}>
                <i className="legend-dot previous" />Previous period
              </button>
            )}
            {isDemo && <span className="chart-demo-badge">Demo data</span>}
          </div>
        </div>
        <div className="chart-controls">
          <SegmentedControl value={chartType} onChange={setChartType} />
          <label className="range-select-wrap">
            <span className="sr-only">Chart range</span>
            <select className="range-select" value={range} onChange={(event) => setRange(event.target.value)} aria-label="Chart range">
              {RANGE_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </label>
          <details className="chart-more-menu">
            <summary aria-label="More chart actions"><MoreHorizontal size={16} /><span>More</span></summary>
            <div className="chart-more-popover">
              <button type="button" onClick={(event) => { event.currentTarget.closest("details").open = false; toggleFullscreen(); }}>
                <Maximize2 size={15} /> Toggle fullscreen
              </button>
              <button type="button" onClick={(event) => { event.currentTarget.closest("details").open = false; onCustomize(); }}>
                <Settings2 size={15} /> Customize widgets
              </button>
            </div>
          </details>
        </div>
      </header>
      {range === "custom" && (
        <div className="custom-range-controls">
          <label>From <input type="date" value={customDates.start} max={customDates.end} onChange={(event) => setCustomDates((current) => ({ ...current, start: event.target.value }))} /></label>
          <label>To <input type="date" value={customDates.end} min={customDates.start} onChange={(event) => setCustomDates((current) => ({ ...current, end: event.target.value }))} /></label>
          <span>Custom dates within the latest 30 days of available data</span>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{chartLabel}</p>
      {chartData.length ? (
        <div className="usage-chart-wrap" role="img" aria-label={chartLabel} tabIndex={0}>
          <ResponsiveContainer width="100%" height="100%">
            <Chart data={chartData} accessibilityLayer margin={{ top: 20, right: 12, left: 5, bottom: 4 }}>
              <defs>
                <linearGradient id="usage-gradient" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.25} />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="4 5" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} interval={tickInterval} tick={{ fill: "var(--text-2)", fontSize: 12 }} minTickGap={12} />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickCount={4}
                width={48}
                tick={{ fill: "var(--text-3)", fontSize: 12 }}
                tickFormatter={(value) => Number(value).toFixed(1)}
                label={{ value: unitLabel, angle: -90, position: "insideLeft", fill: "var(--text-2)", fontSize: 12 }}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ stroke: "var(--accent)", strokeDasharray: "4 4" }} />
              {chartType === "line" && <Line type="monotone" dataKey="usage" name="Usage" stroke="var(--accent)" strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={!reduceMotion} animationDuration={600} />}
              {chartType === "area" && <Area type="monotone" dataKey="usage" name="Usage" stroke="var(--accent)" strokeWidth={2} fill="url(#usage-gradient)" dot={false} activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={!reduceMotion} animationDuration={600} />}
              {chartType === "bar" && <Bar dataKey="usage" name="Usage" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={!reduceMotion} animationDuration={600} />}
              {hasPrevious && showPrevious && chartType !== "bar" && <Line type="monotone" dataKey="previous" name="Previous period" stroke="var(--text-3)" strokeWidth={1.5} strokeDasharray="5 5" dot={false} activeDot={false} isAnimationActive={!reduceMotion} animationDuration={600} />}
              {hasPrevious && showPrevious && chartType === "bar" && <Bar dataKey="previous" name="Previous period" fill="var(--text-3)" fillOpacity={0.5} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={!reduceMotion} animationDuration={600} />}
              {peak && <ReferenceDot x={peak.label} y={peak.usage} r={4} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} label={{ value: `Peak ${Number(peak.usage).toFixed(1)} ${unitLabel} · ${peak.label}`, position: "top", fill: "var(--text-2)", fontSize: 12 }} />}
            </Chart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="dashboard-empty-state"><CalendarDays size={20} /><b>No readings in this date range</b><span>Choose dates within the available dataset.</span></div>
      )}
      <div className="chart-period-note">
        {hasPrevious ? "Previous-period values compare matching hours from recorded data." : "Previous-period comparison is unavailable for this range."}
      </div>
    </section>
  );
}

function quantileThresholds(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return [0.2, 0.4, 0.6, 0.8].map((quantile) => sorted[Math.floor((sorted.length - 1) * quantile)]);
}

function Heatmap({ data, summary, reduceMotion }) {
  const values = summary?.values || [];
  const thresholds = quantileThresholds(values);
  const cells = (data || []).flatMap((row, dayIndex) => row.hours.map((value, hour) => ({ value: Number(value), dayIndex, hour })));
  const peak = cells.reduce((highest, cell) => cell.value > (highest?.value ?? -Infinity) ? cell : highest, null);
  const [activeCell, setActiveCell] = useState(null);
  const [activeColumn, setActiveColumn] = useState(null);

  return (
    <section className="widget-card heatmap-card" aria-labelledby="heatmap-title">
      <div className="heatmap-heading">
        <div><h2 id="heatmap-title">Peak-hour patterns</h2><p>Average demand by hour and day of week.</p></div>
        <span className="heatmap-unit">kW</span>
      </div>
      <div className="heatmap-grid" onMouseLeave={() => { setActiveCell(null); setActiveColumn(null); }}>
        <div className="heatmap-hours" aria-hidden="true">
          <span />
          {HOUR_LABELS.map((hour) => (
            <span className={hour % 6 === 0 ? "" : "heatmap-hour-secondary"} key={hour} style={{ gridColumn: hour + 2 }}>{formatHour(hour)}</span>
          ))}
        </div>
        {(data || []).map((row, dayIndex) => (
          <div className={`heatmap-row ${activeCell === dayIndex ? "is-hovered-row" : ""}`} key={row.day}>
            <span className="heatmap-day">{row.day}</span>
            {row.hours.map((rawValue, hour) => {
              const value = Number(rawValue);
              const level = 1 + thresholds.filter((threshold) => value > threshold).length;
              const isPeak = peak?.dayIndex === dayIndex && peak?.hour === hour;
              const active = activeCell === dayIndex && activeColumn === hour;
              return (
                <button
                  type="button"
                  className={`heat-cell heat-${level} ${isPeak ? "is-peak" : ""} ${active ? "is-active" : ""} ${activeColumn === hour ? "is-hovered-column" : ""}`}
                  key={hour}
                  style={{ "--column-index": hour, "--row-index": dayIndex }}
                  title={`${row.day}, ${formatHour(hour)} · avg ${value.toFixed(2)} kW`}
                  aria-label={`${row.day}, ${formatHour(hour)} average ${value.toFixed(2)} kilowatts${isPeak ? ", weekly peak" : ""}`}
                  onFocus={() => { setActiveCell(dayIndex); setActiveColumn(hour); }}
                  onBlur={() => { setActiveCell(null); setActiveColumn(null); }}
                  onMouseEnter={() => { setActiveCell(dayIndex); setActiveColumn(hour); }}
                  onClick={() => { setActiveCell(dayIndex); setActiveColumn(hour); }}
                  disabled={!Number.isFinite(value)}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="heatmap-legend"><span>Less</span>{[1, 2, 3, 4, 5].map((level) => <i className={`heat-${level}`} key={level} />)}<span>More</span></div>
      {summary && (
        <div className="heatmap-insight">
          <span className="insight-bulb"><Zap size={16} /></span>
          <span><b>{getPeakTitle(summary.peakHour)}</b><small>Average demand peaks around {formatHour(summary.peakHour)} at {summary.peakAverage.toFixed(1)} kW.</small></span>
        </div>
      )}
      {!reduceMotion && <span className="sr-only" aria-live="polite">{activeCell !== null && activeColumn !== null ? `${DAYS[activeCell]}, ${formatHour(activeColumn)} highlighted` : ""}</span>}
    </section>
  );
}

function InsightCard({ icon: Icon, title, detail, metric, index, reduceMotion }) {
  return (
    <motion.article
      className="widget-card insight-card"
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.3, delay: reduceMotion ? 0 : index * 0.04 }}
    >
      <span className="insight-card-icon"><Icon size={17} /></span>
      <div className="insight-card-copy"><h3>{title}</h3><p>{detail}</p></div>
      <strong>{metric}</strong>
    </motion.article>
  );
}

function Insights({ summary, reduceMotion }) {
  if (!summary) return null;
  const weekendText = summary.weekendChange === null
    ? "Not enough data to compare weekends and weekdays."
    : `${summary.weekendChange >= 0 ? "Higher" : "Lower"} by ${Math.abs(summary.weekendChange).toFixed(1)}% on weekends than weekdays.`;
  return (
    <section className="insights-section" aria-labelledby="insights-title">
      <div className="insights-section-heading"><div><span className="dashboard-eyebrow"><span className="eyebrow-dot" /> PATTERNS IN YOUR DATA</span><h2 id="insights-title">Insights</h2></div></div>
      <div className="insights-grid">
        <InsightCard
          icon={Zap}
          title={getPeakTitle(summary.peakHour)}
          detail={`Demand is highest around ${formatHour(summary.peakHour)} across the week.`}
          metric={`${summary.peakAverage.toFixed(1)} kW`}
          index={0}
          reduceMotion={reduceMotion}
        />
        <InsightCard
          icon={CalendarDays}
          title="Weekend vs weekday"
          detail={weekendText}
          metric={summary.weekendChange === null ? "—" : `${summary.weekendChange > 0 ? "+" : ""}${summary.weekendChange.toFixed(1)}%`}
          index={1}
          reduceMotion={reduceMotion}
        />
        <InsightCard
          icon={ArrowRight}
          title="Biggest shift opportunity"
          detail={`Move flexible use from ${formatHour(summary.peakHour)} toward ${formatHour(summary.lowestHour)}.`}
          metric={`${summary.peakWindowDifference.toFixed(1)} kW`}
          index={2}
          reduceMotion={reduceMotion}
        />
      </div>
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div className="dashboard-skeleton" aria-label="Loading energy dashboard" aria-busy="true">
      <div className="skeleton-kpis">{Array.from({ length: 5 }, (_, index) => <div className="skeleton-block" key={index} />)}</div>
      <div className="skeleton-content"><div className="skeleton-block large" /><div className="skeleton-block medium" /></div>
    </div>
  );
}

function ErrorState({ onRetry }) {
  return (
    <div className="dashboard-error" role="alert">
      <span className="error-icon"><Zap size={20} /></span>
      <h2>We couldn&apos;t load your energy data.</h2>
      <p>Check that the API is available, then try again.</p>
      <button type="button" onClick={onRetry}><RefreshCw size={15} /> Try again</button>
    </div>
  );
}

export default function DashboardPage({ user, onLogout }) {
  const [range, setRange] = useState("24h");
  const [customizing, setCustomizing] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [visibleWidgets, setVisibleWidgets] = useState(() => readStoredJson("wattwise-visible-widgets-v2", DEFAULT_VISIBILITY));
  const [preferences, setPreferences] = useState(() => readStoredJson("wattwise-dashboard-preferences", DEFAULT_PREFERENCES));
  const [chartType, setChartType] = useState(() => readStoredJson("wattwise-dashboard-preferences", DEFAULT_PREFERENCES).chartType);
  const [customDates, setCustomDates] = useState({ start: "", end: "" });
  const pageRef = useRef(null);
  const customizeButtonRef = useRef(null);
  const customizePanelRef = useRef(null);
  const exportButtonRef = useRef(null);
  const exportMenuRef = useRef(null);
  const reduceMotion = useReducedMotion();
  const queryRange = range === "custom" ? "30d" : range;
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["dashboard", queryRange],
    queryFn: () => getDashboardData({ range: queryRange }),
  });
  const { data: dailyData } = useQuery({
    queryKey: ["dashboard", "24h"],
    queryFn: () => getDashboardData({ range: "24h" }),
  });

  useEffect(() => {
    function closeMenusOnOutsidePointer(event) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const inCustomize = customizeButtonRef.current?.contains(target) || customizePanelRef.current?.contains(target);
      const inExport = exportButtonRef.current?.contains(target) || exportMenuRef.current?.contains(target);
      if (!inCustomize) setCustomizing(false);
      if (!inExport) setExportOpen(false);
    }

    document.addEventListener("pointerdown", closeMenusOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeMenusOnOutsidePointer);
  }, []);
  const comparison = useMemo(() => getDayComparison(dailyData || data), [dailyData, data]);
  const summary = useMemo(() => summarizeHeatmap(data?.heatmap), [data?.heatmap]);

  useEffect(() => {
    const source = dailyData || data;
    const latest = (source?.lastTimestamp || source?.usage?.at(-1)?.timestamp)?.slice(0, 10);
    if (!latest || customDates.end) return;
    const end = new Date(`${latest}T00:00:00`);
    const start = new Date(end);
    start.setDate(start.getDate() - 6);
    const toDateValue = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    setCustomDates({ start: toDateValue(start), end: latest });
  }, [customDates.end, dailyData, data]);

  function toggleWidget(widgetId) {
    setVisibleWidgets((current) => {
      const next = { ...current, [widgetId]: !current[widgetId] };
      persistJson("wattwise-visible-widgets-v2", next);
      return next;
    });
  }

  function updatePreference(name, value) {
    setPreferences((current) => {
      const next = { ...current, [name]: value };
      persistJson("wattwise-dashboard-preferences", next);
      return next;
    });
    if (name === "chartType") setChartType(value);
  }

  async function exportDashboard(kind) {
    if (!data) return;
    setExportOpen(false);
    if (kind === "csv") {
      const exportData = range === "custom"
        ? data.usage.filter((point) => {
          const date = point.timestamp?.slice(0, 10);
          return date >= customDates.start && date <= customDates.end;
        })
        : data.usage;
      const rows = [["Time", "Energy usage", "Previous period", "Unit"], ...exportData.map((point) => [point.label, point.usage, point.previous ?? "", range === "24h" ? "kW" : "kWh"])];
      const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `wattwise-usage-${range}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Usage data exported.");
      return;
    }

    try {
      const html2canvas = (await import("html2canvas")).default;
      const canvas = await html2canvas(pageRef.current, { backgroundColor: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(), scale: 2, useCORS: true });
      if (kind === "png") {
        const link = document.createElement("a");
        link.download = "wattwise-dashboard.png";
        link.href = canvas.toDataURL("image/png");
        link.click();
      } else {
        const { jsPDF } = await import("jspdf");
        const pdf = new jsPDF({ orientation: canvas.width > canvas.height ? "landscape" : "portrait", unit: "px", format: [canvas.width, canvas.height] });
        pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, canvas.width, canvas.height);
        pdf.save("wattwise-dashboard.pdf");
      }
      toast.success(`${kind.toUpperCase()} dashboard export is ready.`);
    } catch (error) {
      console.error("Dashboard export failed.", error);
      toast.error("Dashboard export failed. Please try again.");
    }
  }

  const isDemo = data?.source === "demo";
  const latestTimestamp = data?.lastTimestamp || data?.usage?.at(-1)?.timestamp;
  const date = latestTimestamp
    ? new Date(latestTimestamp).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  return (
    <DashboardLayout user={user} onLogout={onLogout} activePage="Dashboard">
      <div ref={pageRef} className={`dashboard-page ${preferences.density === "compact" ? "is-compact" : ""}`}>
        <div className="dashboard-header-wrap">
          <PageHeader
            user={user}
            date={date}
            source={data?.source}
            exportOpen={exportOpen}
            exportButtonRef={exportButtonRef}
            onExport={() => setExportOpen((open) => !open)}
            onCustomize={() => setCustomizing((open) => !open)}
            customizing={customizing}
            customizeButtonRef={customizeButtonRef}
          >
            <ExportMenu open={exportOpen} onChoose={exportDashboard} menuRef={exportMenuRef} />
          </PageHeader>
          <CustomizePanel
            open={customizing}
            visibility={visibleWidgets}
            preferences={{ ...preferences, chartType }}
            onToggle={toggleWidget}
            onPreference={updatePreference}
            onClose={() => setCustomizing(false)}
            panelRef={customizePanelRef}
          />
        </div>

        {isError ? (
          <ErrorState onRetry={() => refetch()} />
        ) : isLoading || !data ? (
          <DashboardSkeleton />
        ) : (
          <motion.div className="dashboard-content" initial={reduceMotion ? false : "hidden"} animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: reduceMotion ? 0 : 0.04 } } }}>
            {visibleWidgets.kpis && (
              <motion.section className="dashboard-kpis" aria-label="Energy summary" variants={{ hidden: { opacity: 0, y: reduceMotion ? 0 : 8 }, show: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.3 } } }}>
                <KpiStrip data={data} comparison={comparison} reduceMotion={reduceMotion} />
              </motion.section>
            )}
            {(visibleWidgets.usage || visibleWidgets.heatmap) && (
              <section className={`dashboard-main-grid ${!visibleWidgets.usage || !visibleWidgets.heatmap ? "single-widget" : ""}`}>
                {visibleWidgets.usage && (
                  <motion.div className="dashboard-chart-slot" variants={{ hidden: { opacity: 0, y: reduceMotion ? 0 : 8 }, show: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.3 } } }}>
                    <ChartCard
                      data={data}
                      range={range}
                      setRange={setRange}
                      chartType={chartType}
                      setChartType={setChartType}
                      onCustomize={() => setCustomizing(true)}
                      isDemo={isDemo}
                      customDates={customDates}
                      setCustomDates={setCustomDates}
                      reduceMotion={reduceMotion}
                    />
                  </motion.div>
                )}
                {visibleWidgets.heatmap && (
                  <motion.div className="dashboard-heatmap-slot" variants={{ hidden: { opacity: 0, y: reduceMotion ? 0 : 8 }, show: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.3 } } }}>
                    <Heatmap data={data.heatmap} summary={summary} reduceMotion={reduceMotion} />
                  </motion.div>
                )}
              </section>
            )}
            {visibleWidgets.insights && <Insights summary={summary} reduceMotion={reduceMotion} />}
          </motion.div>
        )}
        <footer className="dashboard-footer">
          <span>Watt-Wise Energy Intelligence</span>
          <span>{isDemo
            ? "Demo data is illustrative and does not represent live household readings."
            : data?.source === "csv_import"
              ? "Account-imported CSV readings; cost and carbon values are estimates, not a utility bill."
              : "Historical dataset sample; cost and carbon figures are estimates."}</span>
        </footer>
      </div>
    </DashboardLayout>
  );
}
