import { useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Papa from "papaparse";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  FileDown,
  FileSpreadsheet,
  Info,
  RefreshCw,
  Sparkles,
  Zap,
} from "lucide-react";
import toast from "react-hot-toast";
import { getDashboardData } from "../api/client.js";
import DashboardLayout from "../components/layout/DashboardLayout.jsx";
import { usePreferences } from "../store/usePreferences.js";

const REPORT_RANGES = [
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];

function formatValue(value, decimals = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

function ReportTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const readings = payload.filter((entry) => entry.value !== null && Number.isFinite(Number(entry.value)));
  if (!readings.length) return null;
  return (
    <div className="report-tooltip">
      <b>{label}</b>
      {readings.map((entry) => (
        <span key={entry.dataKey} style={{ color: entry.color }}>
          <i style={{ background: entry.color }} />{entry.name}: {formatValue(Number(entry.value))} kWh
        </span>
      ))}
    </div>
  );
}

function SummaryCard({ label, value, unit, note, tone, icon: Icon }) {
  return (
    <article className={`report-summary-card ${tone}`}>
      <span className="report-summary-icon"><Icon size={16} /></span>
      <span>
        <small>{label}</small>
        <b>{value}<em>{unit}</em></b>
        <i>{note}</i>
      </span>
    </article>
  );
}

async function createPdfReport(data, rangeLabel, filename) {
  const { jsPDF } = await import("jspdf");
  if (!data.usage.length) throw new Error("There are no readings to export.");
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const margin = 14;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - margin * 2;
  const rows = data.usage;
  const usageRows = rows.filter((point) => Number.isFinite(point.usage));
  if (!usageRows.length) throw new Error("There are no valid readings to export.");
  const comparisonRows = usageRows.filter((point) => Number.isFinite(point.previous));
  const totalUsage = usageRows.reduce((sum, point) => sum + point.usage, 0);
  const comparisonUsage = comparisonRows.reduce((sum, point) => sum + point.usage, 0);
  const previousTotal = comparisonRows.reduce((sum, point) => sum + point.previous, 0);
  const averageUsage = totalUsage / usageRows.length;
  const peakPoint = usageRows.reduce((peak, point) => point.usage > peak.usage ? point : peak, usageRows[0]);
  const change = previousTotal ? ((comparisonUsage - previousTotal) / previousTotal) * 100 : null;
  const safeText = (value) => String(value).replace(/₹/g, "INR ").replace(/[–—]/g, "-");
  const addTableHeading = (y) => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7);
    pdf.setTextColor(95, 110, 100);
    pdf.text("TIME", margin, y);
    pdf.text("USAGE (kWh)", margin + 62, y, { align: "right" });
    pdf.text("PREVIOUS (kWh)", margin + 112, y, { align: "right" });
    pdf.text("DIFFERENCE", pageWidth - margin, y, { align: "right" });
    pdf.setDrawColor(222, 230, 223);
    pdf.line(margin, y + 3, pageWidth - margin, y + 3);
  };

  pdf.setTextColor(51, 135, 91);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(8);
  pdf.text("WATT-WISE  |  ENERGY SUMMARY", margin, 17);
  pdf.setTextColor(35, 48, 41);
  pdf.setFontSize(19);
  pdf.text("Energy report", margin, 27);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(107, 119, 111);
  const sourceLabel = data.source === "demo"
    ? "DEMO DATA"
    : data.source === "dataset"
      ? "HISTORICAL SAMPLE"
      : data.source === "csv_import" ? "CSV IMPORT" : "API DATA";
  pdf.text(`${safeText(rangeLabel)}  |  Generated ${new Date().toLocaleDateString("en-IN")}  |  ${sourceLabel}`, margin, 34);
  pdf.setDrawColor(222, 230, 223);
  pdf.line(margin, 39, pageWidth - margin, 39);

  const summary = [
    ["ENERGY RECORDED", `${formatValue(totalUsage)} kWh`],
    ["AVERAGE READING", `${formatValue(averageUsage)} kWh`],
    ["PEAK READING", `${formatValue(peakPoint.usage)} kWh`],
    ["CHANGE VS PREVIOUS", change === null ? "—" : `${change > 0 ? "+" : ""}${formatValue(change, 1)}%`],
  ];
  const cardGap = 3;
  const cardWidth = (contentWidth - cardGap * 3) / 4;
  summary.forEach(([label, value], index) => {
    const x = margin + index * (cardWidth + cardGap);
    pdf.setDrawColor(222, 230, 223);
    pdf.setFillColor(250, 252, 250);
    pdf.roundedRect(x, 45, cardWidth, 24, 2, 2, "FD");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(5.5);
    pdf.setTextColor(107, 119, 111);
    pdf.text(label, x + 3, 52);
    pdf.setFontSize(9);
    pdf.setTextColor(35, 48, 41);
    pdf.text(value, x + 3, 62);
  });

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  pdf.setTextColor(35, 48, 41);
  pdf.text("Usage trend", margin, 80);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(7);
  pdf.setTextColor(107, 119, 111);
  pdf.text("Selected period compared with the previous period", margin, 85);

  const chartX = margin;
  const chartY = 91;
  const chartWidth = contentWidth;
  const chartHeight = 43;
  const allValues = rows.flatMap((point) => [point.usage, point.previous]).filter(Number.isFinite);
  const minValue = Math.min(0, ...allValues);
  const maxValue = Math.max(...allValues, 1);
  const plotY = (value) => chartY + chartHeight - ((value - minValue) / (maxValue - minValue)) * chartHeight;
  for (let index = 0; index <= 3; index += 1) {
    const y = chartY + (chartHeight / 3) * index;
    pdf.setDrawColor(231, 236, 232);
    pdf.line(chartX, y, chartX + chartWidth, y);
  }
  const drawSeries = (key, color, dashed) => {
    pdf.setDrawColor(...color);
    pdf.setLineWidth(dashed ? 0.35 : 0.65);
    rows.slice(1).forEach((point, index) => {
      if (dashed && index % 2 !== 0) return;
      const previousPoint = rows[index];
      const x1 = chartX + (index / Math.max(rows.length - 1, 1)) * chartWidth;
      const x2 = chartX + ((index + 1) / Math.max(rows.length - 1, 1)) * chartWidth;
      if (Number.isFinite(previousPoint[key]) && Number.isFinite(point[key])) {
        pdf.line(x1, plotY(previousPoint[key]), x2, plotY(point[key]));
      }
    });
  };
  drawSeries("previous", [160, 173, 163], true);
  drawSeries("usage", [66, 155, 108], false);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(6);
  pdf.setTextColor(107, 119, 111);
  pdf.text(safeText(rows[0].label), chartX, chartY + chartHeight + 5);
  pdf.text(safeText(rows[rows.length - 1].label), chartX + chartWidth, chartY + chartHeight + 5, { align: "right" });
  pdf.setFillColor(66, 155, 108);
  pdf.circle(margin + 3, 147, 1, "F");
  pdf.setTextColor(74, 91, 79);
  pdf.text("Selected period", margin + 6, 148);
  pdf.setDrawColor(160, 173, 163);
  pdf.line(margin + 48, 147, margin + 54, 147);
  pdf.text("Previous period", margin + 57, 148);

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  pdf.setTextColor(35, 48, 41);
  pdf.text(`Reading details (${rows.length})`, margin, 161);
  let tableY = 170;
  addTableHeading(tableY);
  tableY += 9;
  rows.forEach((row) => {
    if (tableY + 6 > pageHeight - 17) {
      pdf.addPage();
      tableY = 17;
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);
      pdf.setTextColor(35, 48, 41);
      pdf.text("Reading details (continued)", margin, tableY);
      tableY += 9;
      addTableHeading(tableY);
      tableY += 9;
    }
    const difference = Number.isFinite(row.usage) && Number.isFinite(row.previous)
      ? row.usage - row.previous
      : null;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(63, 76, 67);
    pdf.text(safeText(row.label), margin, tableY);
    pdf.text(formatValue(row.usage), margin + 62, tableY, { align: "right" });
    pdf.text(formatValue(row.previous), margin + 112, tableY, { align: "right" });
    pdf.setTextColor(difference === null || difference <= 0 ? 51 : 169, difference === null || difference <= 0 ? 135 : 105, difference === null || difference <= 0 ? 91 : 73);
    pdf.text(difference === null ? "—" : `${difference > 0 ? "+" : ""}${formatValue(difference)}`, pageWidth - margin, tableY, { align: "right" });
    pdf.setDrawColor(238, 241, 238);
    pdf.line(margin, tableY + 2.5, pageWidth - margin, tableY + 2.5);
    tableY += 6;
  });

  if (tableY + 25 > pageHeight - 14) {
    pdf.addPage();
    tableY = 18;
  } else {
    tableY += 5;
  }
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(9);
  pdf.setTextColor(35, 48, 41);
  pdf.text("Energy insight", margin, tableY + 4);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(7);
  pdf.setTextColor(74, 91, 79);
  const insight = `${safeText(data.insight.title)}. ${safeText(data.insight.description)} Potential monthly savings: ${safeText(data.insight.savings)}.`;
  pdf.text(pdf.splitTextToSize(insight, contentWidth), margin, tableY + 10);
  pdf.setFontSize(6);
  pdf.setTextColor(115, 124, 117);
  pdf.text(
    data.source === "dataset"
      ? "Historical household sample; estimated costs and emissions are not a utility bill."
      : "Totals reflect the readings returned for this period and are not a utility bill.",
    margin,
    pageHeight - 9,
  );
  pdf.save(filename);
}

function downloadCsv(rows, filename) {
  const csv = Papa.unparse({
    fields: ["Timestamp", "Energy usage (kWh)", "Previous period (kWh)"],
    data: rows.map((row) => [row.timestamp, row.usage, row.previous]),
  });
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ReportsContent({ data, range, rangeLabel, previewRef }) {
  const usageRows = data.usage.filter((point) => Number.isFinite(point.usage));
  const comparisonRows = usageRows.filter((point) => Number.isFinite(point.previous));
  const totalUsage = usageRows.reduce((sum, point) => sum + point.usage, 0);
  const comparisonUsage = comparisonRows.reduce((sum, point) => sum + point.usage, 0);
  const previousTotal = comparisonRows.reduce((sum, point) => sum + point.previous, 0);
  const averageUsage = usageRows.length ? totalUsage / usageRows.length : 0;
  const peakPoint = usageRows.length
    ? usageRows.reduce((peak, point) => point.usage > peak.usage ? point : peak, usageRows[0])
    : null;
  const change = previousTotal ? ((comparisonUsage - previousTotal) / previousTotal) * 100 : null;
  const trendIcon = change === null ? CalendarDays : change <= 0 ? ArrowDownRight : ArrowUpRight;
  const trendLabel = change === null
    ? "No previous-period readings"
    : change <= 0 ? "Lower than previous period" : "Higher than previous period";
  const rows = useMemo(() => data.usage, [data.usage]);

  return (
    <div ref={previewRef} className="report-preview">
      <div className="report-preview-heading">
        <div>
          <span className="report-kicker">WATT-WISE · ENERGY SUMMARY</span>
          <h2>{rangeLabel} report</h2>
          <p>Energy readings and period-over-period comparison.</p>
        </div>
        <span className="report-generated-at">
          <CalendarDays size={13} /> Generated {new Date().toLocaleDateString("en-IN")}
          <em className={`report-data-badge ${data.source === "demo" ? "demo" : ""}`}>
            {data.source === "demo" ? "DEMO DATA" : data.source === "dataset" ? "HISTORICAL SAMPLE" : data.source === "csv_import" ? "CSV IMPORT" : "API DATA"}
          </em>
        </span>
      </div>

      <div className="report-summary-grid">
        <SummaryCard label="Energy recorded" value={formatValue(totalUsage)} unit=" kWh" note={`${usageRows.length} reported intervals`} tone="green" icon={Zap} />
        <SummaryCard label="Average reading" value={formatValue(averageUsage)} unit=" kWh" note="Per reported interval" tone="blue" icon={CalendarDays} />
        <SummaryCard label="Peak reading" value={formatValue(peakPoint?.usage)} unit=" kWh" note={peakPoint ? `At ${peakPoint.label}` : "No recorded readings"} tone="amber" icon={ArrowUpRight} />
        <SummaryCard
          label="Change vs previous"
          value={change === null ? "—" : `${change > 0 ? "+" : ""}${formatValue(change, 1)}`}
          unit="%"
          note={trendLabel}
          tone={change === null ? "blue" : change <= 0 ? "green" : "purple"}
          icon={trendIcon}
        />
      </div>

      <section className="widget-card report-chart-card" aria-labelledby="report-chart-title">
        <div className="report-card-heading">
          <div>
            <h2 id="report-chart-title">Usage trend</h2>
            <p>{rangeLabel} of energy readings compared with the previous period.</p>
          </div>
          <span className="report-period-chip">{range.toUpperCase()}</span>
        </div>
        <div className="report-chart">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.usage} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="reportUsageFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#429b6c" stopOpacity=".22" />
                  <stop offset="100%" stopColor="#429b6c" stopOpacity=".02" />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 5" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "var(--chart-muted)", fontSize: 8 }} minTickGap={20} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: "var(--chart-muted)", fontSize: 8 }} tickFormatter={(value) => Number(value).toFixed(1)} />
              <Tooltip content={<ReportTooltip />} />
              <Legend verticalAlign="top" align="right" height={28} iconType="circle" wrapperStyle={{ fontSize: 8, color: "var(--muted)" }} />
              <Area type="monotone" dataKey="previous" name="Previous period" stroke="#a8b2aa" strokeDasharray="4 4" strokeWidth={1.5} fill="transparent" isAnimationActive={false} />
              <Area type="monotone" dataKey="usage" name="Selected period" stroke="#429b6c" strokeWidth={2.2} fill="url(#reportUsageFill)" activeDot={{ r: 4 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="report-lower-grid">
        <section className="widget-card report-table-card" aria-labelledby="report-readings-title">
          <div className="report-card-heading">
            <div>
              <h2 id="report-readings-title">Reading details</h2>
              <p>Values supplied for the selected period.</p>
            </div>
            <span className="report-row-count">{rows.length} rows</span>
          </div>
          <div className="report-table-wrap" role="region" aria-label="Energy report readings" tabIndex="0">
            <table>
              <thead><tr><th>Time</th><th>Usage (kWh)</th><th>Previous (kWh)</th><th>Difference</th></tr></thead>
              <tbody>
                {rows.map((row) => {
                  const difference = Number.isFinite(row.usage) && Number.isFinite(row.previous)
                    ? row.usage - row.previous
                    : null;
                  return (
                    <tr key={row.timestamp}>
                      <td>{row.label}</td>
                      <td>{formatValue(row.usage)}</td>
                      <td>{formatValue(row.previous)}</td>
                      <td className={difference === null ? "" : difference <= 0 ? "report-difference-down" : "report-difference-up"}>
                        {difference === null ? "—" : `${difference > 0 ? "+" : ""}${formatValue(difference)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="widget-card report-insight-card" aria-labelledby="report-insight-title">
          <span className="report-insight-icon"><Sparkles size={16} /></span>
          <span className="report-kicker">ENERGY INSIGHT</span>
          <h2 id="report-insight-title">{data.insight.title}</h2>
          <p>{data.insight.description}</p>
          <div className="report-insight-savings"><span>{data.source === "dataset" ? "Monthly savings estimate" : "Potential monthly savings"}</span><b>{data.insight.savings}</b></div>
          <p className="report-note">Reported totals sum the readings returned for this period. They are not a utility bill.</p>
        </section>
      </div>
    </div>
  );
}

function ReportsError({ onRetry }) {
  return (
    <div className="reports-error" role="alert">
      <span><Info size={18} /></span>
      <b>Report data couldn't be loaded.</b>
      <small>Check the API connection and try again.</small>
      <button type="button" onClick={onRetry}><RefreshCw size={13} /> Retry</button>
    </div>
  );
}

export default function ReportsPage({ user, onLogout }) {
  const defaultReportRange = usePreferences((state) => state.defaultReportRange);
  const [range, setRange] = useState(() => (
    REPORT_RANGES.some((option) => option.value === defaultReportRange) ? defaultReportRange : "7d"
  ));
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const previewRef = useRef(null);
  const reduceMotion = useReducedMotion();
  const rangeLabel = REPORT_RANGES.find((option) => option.value === range)?.label || "Selected period";
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["dashboard", range],
    queryFn: async () => {
      const result = await getDashboardData({ range });
      if (!Array.isArray(result?.usage)) {
        throw new Error("Usage data is missing from the report response.");
      }
      return result;
    },
  });
  const headingVariants = {
    initial: { opacity: 0, y: reduceMotion ? 0 : 10 },
    animate: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.3 } },
  };

  function exportCsv() {
    if (!data?.usage?.some((point) => Number.isFinite(point.usage))) {
      toast.error("There are no readings to export.");
      return;
    }
    try {
      downloadCsv(data.usage, `wattwise-report-${range}.csv`);
      toast.success("CSV report downloaded.");
    } catch (error) {
      toast.error(`CSV export failed: ${error.message}`);
    }
  }

  async function exportPdf() {
    if (!previewRef.current) {
      toast.error("The report preview is not ready.");
      return;
    }
    setIsExportingPdf(true);
    try {
      await createPdfReport(data, rangeLabel, `wattwise-report-${range}.pdf`);
      toast.success("PDF report downloaded.");
    } catch (error) {
      toast.error(`PDF export failed: ${error.message}`);
    } finally {
      setIsExportingPdf(false);
    }
  }

  return (
    <DashboardLayout user={user} onLogout={onLogout} activePage="Reports">
      <div className="reports-page">
        <motion.header className="reports-heading" initial="initial" animate="animate" variants={headingVariants}>
          <div>
            <div className="dashboard-eyebrow"><span className="eyebrow-dot" /> REPORTING STUDIO</div>
            <h1>Energy reports</h1>
            <p>Review usage patterns, compare with the previous period, and export a shareable summary.</p>
          </div>
          <div className="reports-actions">
            <label className="reports-range-control">
              <span className="control-label">REPORT PERIOD</span>
              <span className="select-control">
                <CalendarDays size={14} />
                <select value={range} onChange={(event) => setRange(event.target.value)} aria-label="Report period">
                  {REPORT_RANGES.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                </select>
              </span>
            </label>
            <button type="button" className="report-export-csv" onClick={exportCsv} disabled={!data?.usage?.length || isLoading}>
              <FileSpreadsheet size={14} /> Export CSV
            </button>
            <button type="button" className="report-export-pdf" onClick={exportPdf} disabled={!data?.usage?.length || isLoading || isExportingPdf}>
              {isExportingPdf ? <RefreshCw size={14} className="report-spinning" /> : <FileDown size={14} />}
              {isExportingPdf ? "Creating PDF…" : "Export PDF"}
            </button>
          </div>
        </motion.header>

        {isError ? (
          <ReportsError onRetry={() => refetch()} />
        ) : isLoading || !data ? (
          <div className="reports-loading" role="status">Preparing your energy report…</div>
        ) : !data.usage.some((point) => Number.isFinite(point.usage)) ? (
          <div className="reports-empty" role="status">
            <span><Zap size={18} /></span>
            <b>No readings for this period</b>
            <small>Choose another reporting period or check your data connection.</small>
          </div>
        ) : (
          <ReportsContent
            key={range}
            data={data}
            range={range}
            rangeLabel={rangeLabel}
            previewRef={previewRef}
          />
        )}
        {data && !isLoading && (
          <p className="reports-source-note"><Info size={13} /> {data.source === "demo"
            ? "Demo readings are generated locally for preview; connect the API to report on actual consumption."
            : data.source === "dataset"
              ? "Historical household sample data (2006–2010). Cost, carbon, and optimizer figures are illustrative estimates, not a utility bill."
              : data.source === "csv_import"
                ? "Account-imported CSV readings, not a live meter feed. Cost and carbon figures are estimates, not a utility bill."
              : "Report readings are supplied by the configured API. Totals reflect returned readings and are not a utility bill."}</p>
        )}
      </div>
    </DashboardLayout>
  );
}
