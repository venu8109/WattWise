from io import BytesIO
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine, inspect, select

from backend.app import create_app
from backend.database import create_session
from backend.models import User
from backend.services import api_service
from backend.services.email_service import EmailDeliveryError


@pytest.fixture
def app(tmp_path):
    database_path = tmp_path / "test.sqlite3"
    app = create_app({
        "TESTING": True,
        "DATABASE_URL": f"sqlite:///{database_path.as_posix()}",
        "JWT_SECRET_KEY": "wattwise-test-secret-0123456789-abcdefgh",
    })
    email_messages = []
    app.extensions["wattwise_test_email_messages"] = email_messages
    app.extensions["wattwise_email_sender"] = lambda recipient, code: email_messages.append((recipient, code))
    yield app
    app.extensions["wattwise_engine"].dispose()


def _register_verified_user(client, app, email, password, display_name="Test User"):
    registration = client.post(
        "/api/auth/register",
        json={"display_name": display_name, "email": email, "password": password},
    )
    assert registration.status_code == 202
    code = app.extensions["wattwise_test_email_messages"][-1][1]
    verification = client.post("/api/auth/verify-email", json={"email": email, "code": code})
    assert verification.status_code == 200
    login = client.post("/api/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200
    return login.get_json()


@pytest.fixture
def client(app):
    client = app.test_client()
    session = _register_verified_user(client, app, "test@example.com", "test-password-123")
    client.environ_base["HTTP_AUTHORIZATION"] = f"Bearer {session['access_token']}"
    return client


def test_health_endpoint(client):
    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.get_json() == {"status": "ok"}


def test_protected_endpoint_requires_authentication(app):
    response = app.test_client().get("/api/consumption")

    assert response.status_code == 401
    assert response.get_json()["error"]["code"] == "authentication_required"


def test_vite_development_origin_is_allowed(tmp_path, monkeypatch):
    monkeypatch.delenv("WATTWISE_CORS_ORIGINS", raising=False)
    app = create_app({
        "TESTING": True,
        "DATABASE_URL": f"sqlite:///{(tmp_path / 'cors.sqlite3').as_posix()}",
        "JWT_SECRET_KEY": "wattwise-test-secret-0123456789-abcdefgh",
    })
    try:
        response = app.test_client().options(
            "/api/auth/login",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
    finally:
        app.extensions["wattwise_engine"].dispose()

    assert response.headers["Access-Control-Allow-Origin"] == "http://localhost:5173"


def test_registration_login_and_current_user(app):
    client = app.test_client()
    registration = client.post(
        "/api/auth/register",
        json={"display_name": "Ada Lovelace", "email": "ADA@example.com", "password": "correct-horse-42"},
    )
    login_before_verification = client.post(
        "/api/auth/login",
        json={"email": "ada@example.com", "password": "correct-horse-42"},
    )

    assert registration.status_code == 202
    assert registration.get_json()["status"] == "verification_required"
    assert login_before_verification.status_code == 403
    assert login_before_verification.get_json()["error"]["code"] == "email_not_verified"
    code = app.extensions["wattwise_test_email_messages"][-1][1]
    verification = client.post(
        "/api/auth/verify-email",
        json={"email": "ada@example.com", "code": code},
    )
    assert verification.status_code == 200
    token = client.post(
        "/api/auth/login",
        json={"email": "ada@example.com", "password": "correct-horse-42"},
    ).get_json()["access_token"]
    profile = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    login = client.post(
        "/api/auth/login",
        json={"email": "ada@example.com", "password": "correct-horse-42"},
    )
    bad_login = client.post(
        "/api/auth/login",
        json={"email": "ada@example.com", "password": "wrong-password"},
    )

    assert profile.status_code == 200
    assert profile.get_json()["user"]["display_name"] == "Ada Lovelace"
    assert login.status_code == 200
    assert bad_login.status_code == 401
    assert bad_login.get_json()["error"]["code"] == "invalid_credentials"


def test_email_verification_rejects_bad_and_expired_codes(app):
    client = app.test_client()
    registration = client.post(
        "/api/auth/register",
        json={"display_name": "Ada Lovelace", "email": "ada@example.com", "password": "correct-horse-42"},
    )
    assert registration.status_code == 202
    code = app.extensions["wattwise_test_email_messages"][-1][1]

    invalid = client.post("/api/auth/verify-email", json={"email": "ada@example.com", "code": "000000"})
    assert invalid.status_code == 400
    assert invalid.get_json()["error"]["code"] == "invalid_verification_code"

    with app.app_context():
        with create_session() as session:
            user = session.scalar(select(User).where(User.email == "ada@example.com"))
            user.verification_expires_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=1)
            session.commit()

    expired = client.post("/api/auth/verify-email", json={"email": "ada@example.com", "code": code})
    assert expired.status_code == 410
    assert expired.get_json()["error"]["code"] == "verification_code_expired"


def test_resending_verification_respects_cooldown(app):
    client = app.test_client()
    client.post(
        "/api/auth/register",
        json={"display_name": "Ada Lovelace", "email": "ada@example.com", "password": "correct-horse-42"},
    )
    assert len(app.extensions["wattwise_test_email_messages"]) == 1

    cooldown_response = client.post("/api/auth/resend-verification", json={"email": "ada@example.com"})
    assert cooldown_response.status_code == 202
    assert len(app.extensions["wattwise_test_email_messages"]) == 1

    with app.app_context():
        with create_session() as session:
            user = session.scalar(select(User).where(User.email == "ada@example.com"))
            user.verification_sent_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=2)
            session.commit()

    resent = client.post("/api/auth/resend-verification", json={"email": "ada@example.com"})
    assert resent.status_code == 202
    assert len(app.extensions["wattwise_test_email_messages"]) == 2


def test_failed_email_delivery_can_be_retried_immediately(app):
    def fail_delivery(_recipient, _code):
        raise EmailDeliveryError("temporary SMTP failure")

    app.extensions["wattwise_email_sender"] = fail_delivery
    client = app.test_client()
    registration = client.post(
        "/api/auth/register",
        json={"display_name": "Ada Lovelace", "email": "ada@example.com", "password": "correct-horse-42"},
    )
    assert registration.status_code == 503
    assert registration.get_json()["error"]["code"] == "email_delivery_failed"

    app.extensions["wattwise_email_sender"] = (
        lambda recipient, code: app.extensions["wattwise_test_email_messages"].append((recipient, code))
    )
    retry = client.post("/api/auth/resend-verification", json={"email": "ada@example.com"})

    assert retry.status_code == 202
    assert len(app.extensions["wattwise_test_email_messages"]) == 1


def test_database_adds_verification_fields_to_existing_users_table(tmp_path):
    database_path = tmp_path / "legacy.sqlite3"
    engine = create_engine(f"sqlite:///{database_path.as_posix()}")
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "CREATE TABLE users ("
            "id INTEGER PRIMARY KEY, email VARCHAR(320) NOT NULL UNIQUE, "
            "display_name VARCHAR(80) NOT NULL, password_hash VARCHAR(255) NOT NULL, "
            "created_at DATETIME NOT NULL)"
        )
    engine.dispose()

    app = create_app({
        "TESTING": True,
        "DATABASE_URL": f"sqlite:///{database_path.as_posix()}",
        "JWT_SECRET_KEY": "wattwise-test-secret-0123456789-abcdefgh",
    })
    try:
        columns = {column["name"] for column in inspect(app.extensions["wattwise_engine"]).get_columns("users")}
    finally:
        app.extensions["wattwise_engine"].dispose()

    assert {
        "email_verified",
        "verification_code_hash",
        "verification_expires_at",
        "verification_sent_at",
        "verification_attempts",
    }.issubset(columns)


def test_registration_rejects_duplicate_email_case_insensitively(client):
    response = client.post(
        "/api/auth/register",
        json={"display_name": "Another User", "email": "TEST@example.com", "password": "password-123"},
    )

    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "account_exists"


def test_csv_import_is_account_scoped_and_drives_consumption(app, client):
    response = client.post(
        "/api/readings/import",
        data={
            "file": (
                BytesIO(
                    b"timestamp,usage_kw\n"
                    b"2024-01-02T10:00:00,1.25\n"
                    b"2024-01-02T11:00:00,1.75\n"
                ),
                "readings.csv",
            )
        },
        content_type="multipart/form-data",
    )

    assert response.status_code == 200
    assert response.get_json()["source"] == "csv_import"
    assert response.get_json()["inserted"] == 2
    consumption = client.get("/api/consumption?range=24h")
    assert consumption.status_code == 200
    assert consumption.get_json()["source"] == "csv_import"
    assert consumption.get_json()["metrics"]["todayKwh"] == 3.0

    updated = client.post(
        "/api/readings/import",
        data={"file": (BytesIO(b"timestamp,usage_kw\n2024-01-02T10:00:00,2.25\n"), "update.csv")},
        content_type="multipart/form-data",
    )
    assert updated.status_code == 200
    assert updated.get_json()["inserted"] == 0
    assert updated.get_json()["updated"] == 1

    second_client = app.test_client()
    second_account = _register_verified_user(
        second_client,
        app,
        "second@example.com",
        "second-password-12",
        "Second User",
    )
    summary = second_client.get(
        "/api/readings/summary",
        headers={"Authorization": f"Bearer {second_account['access_token']}"},
    )

    assert summary.status_code == 200
    assert summary.get_json()["count"] == 0
    assert summary.get_json()["source"] == "none"


def test_csv_import_supports_household_dataset_headers(client):
    response = client.post(
        "/api/readings/import",
        data={
            "file": (
                BytesIO(b"Date;Time;Global_active_power\n16/12/2006;17:24:00;4.216\n"),
                "readings.csv",
            )
        },
        content_type="multipart/form-data",
    )

    assert response.status_code == 200
    assert response.get_json()["total"] == 1


@pytest.mark.parametrize(
    ("csv_content", "error_code"),
    [
        ("timestamp,usage_kw\n2024-01-02T10:00:00,-1\n", "invalid_csv"),
        ("timestamp,usage_kw\nnot-a-time,1.2\n", "invalid_csv"),
        ("date,time,usage_kw\n2024-01-02,10:00,1\n2024-01-02,10:00,2\n", "invalid_csv"),
    ],
)
def test_csv_import_rejects_invalid_readings(client, csv_content, error_code):
    response = client.post(
        "/api/readings/import",
        data={"file": (BytesIO(csv_content.encode()), "readings.csv")},
        content_type="multipart/form-data",
    )

    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == error_code


def test_csv_import_requires_a_file(client):
    response = client.post("/api/readings/import", data={}, content_type="multipart/form-data")

    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "missing_file"


@pytest.mark.parametrize(("period", "expected_rows"), [("24h", 24), ("7d", 7), ("30d", 30)])
def test_consumption_endpoint_returns_dataset_readings(client, period, expected_rows):
    response = client.get("/api/consumption", query_string={"range": period})
    payload = response.get_json()

    assert response.status_code == 200
    assert payload["source"] == "dataset"
    assert len(payload["usage"]) == expected_rows
    assert {"todayKwh", "todayCost", "peakHour", "predictedDemand"} <= payload["metrics"].keys()
    assert len(payload["heatmap"]) == 7
    assert sum(item["value"] for item in payload["appliances"]) == 100
    assert any(item["name"] != "Other" and item["value"] > 0 for item in payload["appliances"])


def test_consumption_endpoint_rejects_unknown_period(client):
    response = client.get("/api/consumption", query_string={"range": "2d"})

    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "invalid_range"


def test_consumption_endpoint_reports_missing_data(client, monkeypatch, tmp_path):
    monkeypatch.setattr(api_service, "PROCESSED_DATA_V2_PATH", tmp_path / "missing.csv")

    response = client.get("/api/consumption")

    assert response.status_code == 503
    assert response.get_json()["error"]["code"] == "data_unavailable"


def test_data_overview_returns_workspace_relative_paths(client):
    response = client.get("/api/data/overview")
    payload = response.get_json()

    assert response.status_code == 200
    assert payload["source"] == "workspace_snapshot"
    assert payload["raw"]["path"].startswith("data/")
    assert payload["processed"]["path"].startswith("data/")


def test_model_comparison_returns_saved_metrics(client):
    response = client.get("/api/models/compare")
    payload = response.get_json()

    assert response.status_code == 200
    assert payload["source"] == "saved_test_metrics"
    assert {model["id"] for model in payload["models"]} == {"baseline", "rf", "xgb", "lstm"}


@pytest.mark.parametrize("endpoint", ["/api/predict", "/api/explain"])
def test_model_endpoints_reject_non_object_payloads(client, endpoint):
    response = client.post(endpoint, json=[])

    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "invalid_request"


def test_prediction_endpoint_validates_inputs(client):
    response = client.post(
        "/api/predict",
        json={"model": [], "horizon": "2d", "granularity": "hourly"},
    )

    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "invalid_request"


def test_prediction_endpoint_returns_model_response(client, monkeypatch):
    expected = {"source": "model", "history": [], "summary": {"meanDemand": 1.2}}
    monkeypatch.setattr(
        "backend.routes.api.get_model_forecast",
        lambda model, horizon, granularity: expected,
    )

    response = client.post(
        "/api/predict",
        json={"model": "xgb", "horizon": "24h", "granularity": "hourly"},
    )

    assert response.status_code == 200
    assert response.get_json() == expected


def test_explanation_endpoint_rejects_unsupported_model(client):
    response = client.post("/api/explain", json={"model": "rf"})

    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "invalid_request"


def test_explanation_endpoint_returns_shap_response(client, monkeypatch):
    expected = {"source": "model", "contributions": [], "globalImportance": []}
    monkeypatch.setattr(
        "backend.routes.api.get_model_explanation",
        lambda sample: {**expected, "sample": sample},
    )

    response = client.post("/api/explain", json={"sample": "morning"})

    assert response.status_code == 200
    assert response.get_json() == {**expected, "sample": "morning"}


@pytest.mark.parametrize("body", [None, [], {"comfort_level": 1}])
def test_recommendations_reject_invalid_request(client, body):
    response = client.post("/api/recommendations/optimize", json=body)

    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "invalid_request"


def test_recommendations_returns_optimizer_result(client, monkeypatch):
    expected = {"best_schedule": [], "baseline_cost": 10, "optimized_cost": 8}
    monkeypatch.setattr(
        "backend.routes.api.optimize_recommendations",
        lambda comfort_level: {**expected, "comfort_level": comfort_level},
    )

    response = client.post(
        "/api/recommendations/optimize",
        json={"comfort_level": "Eco"},
    )

    assert response.status_code == 200
    assert response.get_json() == {**expected, "comfort_level": "Eco"}
