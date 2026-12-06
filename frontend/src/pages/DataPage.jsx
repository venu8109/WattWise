import { useRef, useState } from "react";
import Papa from "papaparse";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  CalendarDays,
  Check,
  CircleAlert,
  Clock3,
  Database,
  FileText,
  HardDrive,
  Info,
  RefreshCw,
  Upload,
} from "lucide-react";
import {
  getDataOverview,
  getImportedReadingsSummary,
  importEnergyCsv,
  isMockMode,
} from "../api/client.js";
import DashboardLayout from "../components/layout/DashboardLayout.jsx";

const PREVIEW_BYTES = 256 * 1024;
const PREVIEW_ROWS = 5;

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} bytes`;
}

function formatCount(value) {
  return new Intl.NumberFormat("en-IN").format(value);
}

function DatasetCard({ title, file, icon: Icon, status, detail }) {
  return (
    <article className="widget-card dataset-file-card">
      <div className="dataset-file-icon"><Icon size={17} /></div>
      <div className="dataset-file-content">
        <div className="dataset-file-heading"><span>{title}</span><b><i />{status}</b></div>
        <h2>{file.name}</h2>
        <p>{file.path}</p>
        <div className="dataset-file-meta">
          <span><HardDrive size={12} /> {formatBytes(file.bytes)}</span>
          <span><FileText size={12} /> {file.format || `${formatCount(file.rows)} hourly rows`}</span>
        </div>
        {detail && <small className="dataset-file-detail">{detail}</small>}
      </div>
    </article>
  );
}

function QualityCard({ label, value, note, tone }) {
  return (
    <article className={`quality-stat-card ${tone}`}>
      <small>{label}</small>
      <b>{value}</b>
      <span>{note}</span>
    </article>
  );
}

function LocalFilePreview() {
  const fileInput = useRef(null);
  const queryClient = useQueryClient();
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [isReading, setIsReading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [importError, setImportError] = useState("");
  const { data: readingsSummary, isError: readingsSummaryError, refetch: refetchReadings } = useQuery({
    queryKey: ["imported-readings-summary"],
    queryFn: getImportedReadingsSummary,
    enabled: !isMockMode,
  });

  async function inspectFile(file) {
    if (!file) return;
    setError("");
    setImportError("");
    setImportResult(null);
    setPreview(null);

    if (!/\.(csv|txt)$/i.test(file.name)) {
      setError("Choose a CSV or TXT file to preview.");
      return;
    }

    setIsReading(true);
    try {
      const sample = await file.slice(0, PREVIEW_BYTES).text();
      const lastLine = Math.max(sample.lastIndexOf("\n"), sample.lastIndexOf("\r"));
      const completeRows = lastLine >= 0 ? sample.slice(0, lastLine) : sample;
      const result = Papa.parse(completeRows, {
        header: true,
        skipEmptyLines: true,
        preview: PREVIEW_ROWS,
      });
      if (result.errors.length > 0) {
        throw new Error(result.errors[0].message);
      }

      const columns = result.meta.fields?.filter(Boolean) || [];
      if (columns.length === 0 || result.data.length === 0) {
        throw new Error("No header row or sample records were found.");
      }
      setPreview({
        name: file.name,
        bytes: file.size,
        file,
        columns,
        rows: result.data.map((record) => columns.map((column) => record[column] ?? "")),
        sampleLimited: file.size > PREVIEW_BYTES,
      });
    } catch (previewError) {
      setError(`Could not preview this file: ${previewError.message}`);
    } finally {
      setIsReading(false);
    }
  }

  function clearPreview() {
    setPreview(null);
    setError("");
    setImportError("");
    setImportResult(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function importSelectedFile() {
    if (!preview?.file) return;
    setIsImporting(true);
    setImportError("");
    setImportResult(null);
    try {
      const result = await importEnergyCsv(preview.file);
      setImportResult(result);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["imported-readings-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    } catch (importFailure) {
      setImportError(importFailure.response?.data?.error?.message || "The CSV could not be imported. Please try again.");
    } finally {
      setIsImporting(false);
    }
  }

  function onDrop(event) {
    event.preventDefault();
    inspectFile(event.dataTransfer.files[0]);
  }

  return (
    <section className="widget-card local-data-preview" aria-labelledby="local-preview-heading">
      <div className="data-section-heading">
        <div>
          <span className="data-kicker">LOCAL FILE TOOL</span>
          <h2 id="local-preview-heading">Preview a data file</h2>
          <p>Inspect a small sample before preprocessing; the file stays in your browser.</p>
        </div>
        <span className="local-preview-badge"><Upload size={13} /> {isMockMode ? "PREVIEW ONLY" : "ACCOUNT IMPORT"}</span>
      </div>
      {!isMockMode && (
        <p className="readings-import-summary">
        {readingsSummaryError
          ? "Account readings could not be loaded."
          : readingsSummary?.count
          ? `${formatCount(readingsSummary.count)} account readings · CSV import`
          : "No account readings imported yet; dashboard remains on the historical sample."}
        {readingsSummaryError && (
          <button type="button" onClick={() => refetchReadings()}>Retry</button>
        )}
        </p>
      )}

      {!preview && (
        <label
          className={`data-dropzone ${isReading ? "reading" : ""}`}
          htmlFor="data-preview-file"
          onDragOver={(event) => event.preventDefault()}
          onDrop={onDrop}
        >
          <input
            ref={fileInput}
            id="data-preview-file"
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            onChange={(event) => inspectFile(event.target.files?.[0])}
          />
          <span className="data-dropzone-icon">{isReading ? <RefreshCw size={18} className="data-spinning" /> : <Upload size={18} />}</span>
          <b>{isReading ? "Reading sample…" : "Choose a CSV or TXT file"}</b>
          <small>or drag and drop here · only the first 256 KB is read</small>
        </label>
      )}

      {error && <p className="data-preview-error" role="alert"><CircleAlert size={14} />{error}</p>}

      {preview && (
        <div className="data-preview-result">
          <div className="data-preview-file-row">
            <span><FileText size={15} /><b>{preview.name}</b><small>{formatBytes(preview.bytes)}</small></span>
            <button type="button" onClick={clearPreview}>Choose another</button>
          </div>
          {!isMockMode && (
            <div className="data-import-actions">
              <button
                type="button"
                className="data-import-button"
                onClick={importSelectedFile}
                disabled={isImporting || !/\.csv$/i.test(preview.name) || preview.bytes > 10 * 1024 * 1024}
              >
                <Upload size={14} /> {isImporting ? "Importing…" : "Import readings"}
              </button>
              <small>CSV, up to 10 MB. Imported readings are private to this account.</small>
            </div>
          )}
          {preview.sampleLimited && <p className="data-preview-limit">Showing the first {formatBytes(PREVIEW_BYTES)} only; the source file was not uploaded or changed.</p>}
          <div className="data-preview-table-wrap" role="region" aria-label="Local file sample preview" tabIndex="0">
            <table>
              <thead><tr>{preview.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
              <tbody>
                {preview.rows.map((row, rowIndex) => (
                  <tr key={`${preview.name}-${rowIndex}`}>
                    {row.map((value, columnIndex) => <td key={`${columnIndex}-${value}`}>{value || "—"}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {importError && <p className="data-preview-error" role="alert"><CircleAlert size={14} />{importError}</p>}
      {importResult && (
        <p className="data-import-success" role="status">
          <Check size={14} />
          Imported {formatCount(importResult.total)} readings ({formatCount(importResult.inserted)} new, {formatCount(importResult.updated)} updated). Dashboard readings are labeled CSV import.
        </p>
      )}
      <p className="data-preview-footnote">
        <Info size={13} />
        {isMockMode
          ? "Preview mode only: the file stays in your browser and does not change dashboard data."
          : "Use timestamp and usage_kw headers, or Date, Time, and Global_active_power. Power must be in kW; times are stored in UTC."}
      </p>
    </section>
  );
}

function DataOverviewContent({ data, refetch, isFetching }) {
  return (
    <>
      <section className="data-overview-stats">
        <QualityCard label="Hourly observations" value={formatCount(data.processed.rows)} note="After resampling" tone="green" />
        <QualityCard label="Clean feature rows" value={formatCount(data.processed.cleanedRows)} note="Ready for model evaluation" tone="blue" />
        <QualityCard label="Long-gap hours kept" value={formatCount(data.quality.preservedLongGapHours)} note={`${data.quality.longGapCount} gaps preserved as missing`} tone="amber" />
        <QualityCard label="Data coverage" value="~4 years" note={`${data.raw.coverageStart} — ${data.raw.coverageEnd}`} tone="purple" />
      </section>

      <div className="data-top-actions">
        <div>
          <h2>Dataset files</h2>
          <p>Raw source and the processed hourly copy currently in the workspace.</p>
        </div>
        <button type="button" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw size={13} className={isFetching ? "data-spinning" : ""} /> Refresh summary
        </button>
      </div>

      <section className="dataset-file-grid" aria-label="Dataset files">
        <DatasetCard
          title="Raw source"
          file={data.raw}
          icon={Database}
          status="Available"
          detail="Source readings at one-minute intervals; semicolon separated."
        />
        <DatasetCard
          title="Processed"
          file={data.processed}
          icon={FileText}
          status="Ready"
          detail={`${formatCount(data.processed.cleanedRows)} feature rows retained for training and evaluation.`}
        />
      </section>

      <div className="data-detail-grid">
        <section className="widget-card data-quality-panel" aria-labelledby="data-quality-title">
          <div className="data-section-heading">
            <div>
              <span className="data-kicker">PREPROCESSING QUALITY</span>
              <h2 id="data-quality-title">Missing data handling</h2>
              <p>Only short internal gaps are interpolated; long gaps remain explicit.</p>
            </div>
            <span className="quality-rule-pill"><Clock3 size={12} /> Up to {data.quality.interpolationLimitHours} hours</span>
          </div>
          <div className="quality-flow">
            <div><small>Missing before</small><b>{formatCount(data.quality.missingHoursBeforeInterpolation)}</b><span>hourly target values</span></div>
            <ArrowRight size={15} />
            <div><small>Interpolated</small><b>{formatCount(data.quality.interpolatedHours)}</b><span>short internal gap</span></div>
            <ArrowRight size={15} />
            <div><small>Preserved missing</small><b>{formatCount(data.quality.preservedLongGapHours)}</b><span>long-gap hours</span></div>
          </div>
          <div className="quality-cleaned-note">
            <Check size={14} />
            <span><b>{formatCount(data.quality.droppedFeatureRows)} rows</b> removed when lag features and remaining gaps were handled.</span>
          </div>
        </section>

        <section className="widget-card data-split-panel" aria-labelledby="data-split-title">
          <div className="data-section-heading">
            <div>
              <span className="data-kicker">MODEL DATA SPLIT</span>
              <h2 id="data-split-title">Chronological evaluation</h2>
              <p>{data.split.method}</p>
            </div>
            <CalendarDays size={16} className="data-muted-icon" />
          </div>
          <div className="data-split-bar" aria-hidden="true">
            <i className="train-segment" /><i className="validation-segment" /><i className="test-segment" />
          </div>
          <div className="data-split-list">
            {[
              { key: "train", label: "Train", item: data.split.train },
              { key: "validation", label: "Validation", item: data.split.validation },
              { key: "test", label: "Test", item: data.split.test },
            ].map(({ key, label, item }) => (
              <div key={key}>
                <span><i className={`${key}-dot`} />{label}</span>
                <b>{formatCount(item.rows)} rows</b>
                <small>{item.start} — {item.end}</small>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="data-lower-grid">
        <section className="widget-card data-schema-panel" aria-labelledby="data-schema-title">
          <div className="data-section-heading">
            <div>
              <span className="data-kicker">PROCESSED SCHEMA</span>
              <h2 id="data-schema-title">Household power columns</h2>
              <p>Core measurements used by the forecasting pipeline.</p>
            </div>
          </div>
          <div className="data-schema-list">
            {data.columns.map((column) => (
              <div key={column.name}>
                <code>{column.name}</code><span>{column.description}</span><b>{column.unit}</b>
              </div>
            ))}
          </div>
        </section>
        <LocalFilePreview />
      </div>

      <aside className="data-source-note">
        <Info size={14} />
        <p>
          <b>{data.source === "workspace_snapshot" ? "Workspace snapshot." : "Dataset overview."}</b>{" "}
          Quality counts come from the preprocessing report at <code>outputs/v2/data_quality.json</code>. Rerun preprocessing to refresh that report; the current frontend displays its saved snapshot.
        </p>
      </aside>
    </>
  );
}

export default function DataPage({ user, onLogout }) {
  const reduceMotion = useReducedMotion();
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["data-overview"],
    queryFn: getDataOverview,
  });
  const headingVariants = {
    initial: { opacity: 0, y: reduceMotion ? 0 : 10 },
    animate: { opacity: 1, y: 0, transition: { duration: reduceMotion ? 0 : 0.3 } },
  };

  return (
    <DashboardLayout user={user} onLogout={onLogout} activePage="Data">
      <div className="data-page">
        <motion.header className="data-page-heading" initial="initial" animate="animate" variants={headingVariants}>
          <div>
            <div className="dashboard-eyebrow"><span className="eyebrow-dot" /> DATA WORKSPACE</div>
            <h1>Data</h1>
            <p>Review your dataset, preprocessing quality, and the time splits used to evaluate forecasts.</p>
          </div>
        </motion.header>
        {isError ? (
          <div className="data-overview-error" role="alert">
            <CircleAlert size={18} />
            <b>Dataset summary couldn't be loaded.</b>
            <button type="button" onClick={() => refetch()}><RefreshCw size={13} /> Retry</button>
          </div>
        ) : isLoading || !data ? (
          <div className="data-overview-loading" role="status">Loading dataset summary…</div>
        ) : (
          <DataOverviewContent data={data} refetch={refetch} isFetching={isFetching} />
        )}
      </div>
    </DashboardLayout>
  );
}
