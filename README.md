# Watt-Wise

Watt-Wise is a local energy-analytics application with a Vite/React frontend, Flask API, and trained forecasting models. The interface supports mock preview mode as well as account-backed API mode.

## Features and data boundaries

- Registration sends a six-digit email-verification code; only verified email/password accounts can sign in and receive a 12-hour JWT. API endpoints other than `/api/health`, registration, email verification/resend, and login require a bearer token.
- Users can import CSV power readings. Readings are scoped to the signed-in account; re-importing the same timestamp updates that account's reading.
- The dashboard uses an account's CSV readings when available. Otherwise it clearly identifies the included 2006–2010 household dataset as historical.
- CSV imports are not live meter readings. Forecasting and explainability continue to use the project's saved models and historical training data; imports are not model inputs.
- Cost and carbon values are estimates, not utility-bill values. Password reset and provider-specific/live meter integration are not implemented.

## Requirements

- Python 3.10 or later
- Node.js and npm
- MySQL 8 for the selected persistent database, or SQLite for local development and tests

The backend creates the required tables on startup. It includes a small additive startup migration for the email-verification fields; it does not currently include a general versioned schema-migration system.

## Local setup

### Backend

From the project root in PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

By default, the backend uses SQLite at `instance/wattwise.sqlite3`. To use MySQL, first create a database and a restricted application user, then set the connection URL and a stable, secret JWT signing key in the local shell:

```powershell
$env:WATTWISE_DATABASE_URL = "mysql+pymysql://wattwise_user:YOUR_URL_ENCODED_PASSWORD@localhost:3306/wattwise?charset=utf8mb4"
$env:WATTWISE_JWT_SECRET = "replace-with-a-private-random-secret-of-at-least-32-characters"
```

Do not commit real credentials or share them in issue reports. URL-encode special characters in the database password. Keep the same JWT secret across backend restarts so existing sessions remain valid.

For account registration in API mode, configure Gmail SMTP with a Google App Password. The Gmail account must have 2-Step Verification enabled; create an App Password in the Google Account security settings. Set both values in the same PowerShell session before starting the API:

```powershell
$env:WATTWISE_GMAIL_ADDRESS = "your-verification-sender@gmail.com"
$env:WATTWISE_GMAIL_APP_PASSWORD = "your-google-app-password"
```

Keep the App Password private and out of source control. Registration returns a verification-required response and emails a six-digit code that expires after 10 minutes. A code can be resent after the 60-second cooldown. Existing accounts created before this change are migrated as unverified and must complete email verification before signing in. Gmail delivery cannot be tested until valid local credentials are configured.

Start the API:

```powershell
python -m backend.app
```

The API listens on `http://localhost:5000` by default. `PORT` changes the port; `WATTWISE_CORS_ORIGINS` accepts a comma-separated list of allowed frontend origins.

### Frontend

Install dependencies once:

```powershell
Set-Location frontend
npm install
```

Create `frontend/.env.local` from `.env.example` if needed. For the authenticated API mode, set:

```dotenv
VITE_USE_MOCK=false
VITE_API_BASE_URL=http://localhost:5000
VITE_USE_MODEL_DEMOS=true
```

Then run the development server:

```powershell
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`). Keep `VITE_USE_MOCK=true` for a local UI preview without backend accounts; mock-mode signup skips email delivery. Do not overwrite an existing `.env.local` without preserving its settings.

## CSV import format

In API mode, sign in and open **Data → Preview a data file**. Choose a `.csv` file and select **Import readings** after its sample loads.

- Maximum file size: 10 MB; maximum 50,000 readings.
- Required measurement: power in **kW**. Accepted power headers include `usage_kw`, `power_kw`, `active_power_kw`, and `Global_active_power`.
- Time may use a `timestamp`/`datetime` column, or separate `Date` and `Time` columns. The household dataset's semicolon-delimited `Date;Time;Global_active_power` format is supported.
- UTF-8 CSV is required. Duplicate timestamps within one file and negative/non-finite readings are rejected.
- Timezone-aware timestamps are converted to UTC. Timezone-naive timestamps are treated as UTC.
- Values are stored per account and resampled to hourly average power for the dashboard. The dashboard's energy estimates sum those hourly values; only overlapping previous periods are compared.

Imports replace readings at matching timestamps for the current account only. The original file is not retained.

## Verification

Run backend tests from the project root:

```powershell
python -m pytest -q
```

Build the frontend:

```powershell
Set-Location frontend
npm run build
```

Backend API tests use isolated SQLite databases. A successful test run does not verify connectivity to a locally configured MySQL server.
