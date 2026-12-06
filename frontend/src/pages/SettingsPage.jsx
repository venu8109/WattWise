import {
  CalendarDays,
  Check,
  CircleHelp,
  Moon,
  Palette,
  RotateCcw,
  Sun,
  UserRound,
} from "lucide-react";
import toast from "react-hot-toast";
import DashboardLayout from "../components/layout/DashboardLayout.jsx";
import { usePreferences } from "../store/usePreferences.js";

const ACCENT_OPTIONS = [
  { value: "green", label: "Energy green", color: "#429b6c" },
  { value: "blue", label: "Clear blue", color: "#4686d7" },
  { value: "purple", label: "Calm purple", color: "#8a67cd" },
  { value: "amber", label: "Warm amber", color: "#f2b84b" },
];

const REPORT_PERIODS = [
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];

function SettingsSection({ icon: Icon, eyebrow, title, description, children }) {
  return (
    <section className="widget-card settings-section">
      <header className="settings-section-heading">
        <span className="settings-section-icon"><Icon size={16} /></span>
        <span>
          <small>{eyebrow}</small>
          <h2>{title}</h2>
          <p>{description}</p>
        </span>
      </header>
      {children}
    </section>
  );
}

export default function SettingsPage({ user, onLogout }) {
  const theme = usePreferences((state) => state.theme);
  const accent = usePreferences((state) => state.accent);
  const defaultReportRange = usePreferences((state) => state.defaultReportRange);
  const setTheme = usePreferences((state) => state.setTheme);
  const setAccent = usePreferences((state) => state.setAccent);
  const setDefaultReportRange = usePreferences((state) => state.setDefaultReportRange);
  const resetPreferences = usePreferences((state) => state.resetPreferences);
  const selectedPeriod = REPORT_PERIODS.some((period) => period.value === defaultReportRange) ? defaultReportRange : "7d";

  function reset() {
    resetPreferences();
    toast.success("Preferences reset to their defaults.");
  }

  return (
    <DashboardLayout user={user} onLogout={onLogout} activePage="Settings">
      <div className="settings-page">
        <header className="settings-heading">
          <div>
            <div className="dashboard-eyebrow"><span className="eyebrow-dot" /> PREFERENCES</div>
            <h1>Settings</h1>
            <p>Personalize your Watt-Wise workspace and choose how reports open.</p>
          </div>
          <button type="button" className="settings-reset-button" onClick={reset}>
            <RotateCcw size={14} /> Reset preferences
          </button>
        </header>

        <div className="settings-grid">
          <div className="settings-primary-column">
            <SettingsSection
              icon={Sun}
              eyebrow="APPEARANCE"
              title="Choose a theme"
              description="Use a light or dark workspace. Your choice is saved on this device."
            >
              <div className="settings-theme-options" role="group" aria-label="Color theme">
                {[
                  { value: "light", label: "Light", icon: Sun, description: "Bright and clear" },
                  { value: "dark", label: "Dark", icon: Moon, description: "Easy on the eyes" },
                ].map((option) => {
                  const Icon = option.icon;
                  return (
                    <button
                      type="button"
                      key={option.value}
                      className={`settings-theme-option ${theme === option.value ? "selected" : ""}`}
                      onClick={() => setTheme(option.value)}
                      aria-pressed={theme === option.value}
                    >
                      <span className={`settings-theme-preview ${option.value}`}>
                        <i /><i /><i />
                      </span>
                      <span className="settings-theme-copy">
                        <b><Icon size={13} /> {option.label}</b>
                        <small>{option.description}</small>
                      </span>
                      <span className="settings-option-check" aria-hidden="true">{theme === option.value && <Check size={12} />}</span>
                    </button>
                  );
                })}
              </div>
            </SettingsSection>

            <SettingsSection
              icon={Palette}
              eyebrow="COLOR ACCENT"
              title="Pick your workspace color"
              description="The accent is used for active navigation, charts, and highlights."
            >
              <div className="settings-accent-options" role="group" aria-label="Accent color">
                {ACCENT_OPTIONS.map((option) => (
                  <button
                    type="button"
                    key={option.value}
                    className={`settings-accent-option ${accent === option.value ? "selected" : ""}`}
                    onClick={() => setAccent(option.value)}
                    aria-label={option.label}
                    aria-pressed={accent === option.value}
                  >
                    <span className="settings-accent-swatch" style={{ "--settings-accent": option.color }}>
                      {accent === option.value && <Check size={15} />}
                    </span>
                    <span>{option.label}</span>
                  </button>
                ))}
              </div>
            </SettingsSection>

            <SettingsSection
              icon={CalendarDays}
              eyebrow="REPORTS"
              title="Default reporting period"
              description="Choose the period shown when you open Energy reports."
            >
              <label className="settings-period-field">
                <span>Open reports with</span>
                <select
                  value={selectedPeriod}
                  onChange={(event) => {
                    setDefaultReportRange(event.target.value);
                    toast.success("Default report period saved.");
                  }}
                  aria-label="Default reporting period"
                >
                  {REPORT_PERIODS.map((period) => <option value={period.value} key={period.value}>{period.label}</option>)}
                </select>
              </label>
            </SettingsSection>
          </div>

          <aside className="settings-secondary-column">
            <section className="widget-card settings-profile-card">
              <span className="settings-profile-icon"><UserRound size={17} /></span>
              <small>LOCAL PROFILE</small>
              <h2>{user}</h2>
              <p>This demo profile is stored in this browser. Sign out from the sidebar to return to the welcome screen.</p>
              <button type="button" onClick={onLogout}>Sign out</button>
            </section>

            <section className="widget-card settings-info-card">
              <span className="settings-info-icon"><CircleHelp size={16} /></span>
              <h2>Your preferences stay here</h2>
              <p>Theme, accent, and report-period choices are saved in this browser. They do not change your energy data or connect to a utility account.</p>
              <span className="settings-storage-label"><Check size={12} /> Saved locally</span>
            </section>
          </aside>
        </div>
      </div>
    </DashboardLayout>
  );
}
