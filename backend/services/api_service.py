"""Read-only data services and recommendation orchestration for the HTTP API."""

import json
import threading
from typing import Any

import numpy as np
import pandas as pd

from ml.config import (
    OFF_PEAK_HOURS,
    OUTPUTS_DIR,
    PEAK_HOURS,
    PROJECT_ROOT,
    PROCESSED_DATA_V2_PATH,
    RAW_DATA_PATH,
    TARGET_COLUMN,
    TARIFF,
    V2_OUTPUTS_DIR,
)
from backend.services.readings_service import get_readings_frame


_RECOMMENDATION_LOCK = threading.Lock()
_PERIODS = {"24h": 24, "7d": 7, "30d": 30}
_COLUMN_DESCRIPTIONS = [
    {"name": TARGET_COLUMN, "unit": "kW", "description": "Primary household demand target."},
    {"name": "Global_reactive_power", "unit": "kW", "description": "Household reactive power."},
    {"name": "Voltage", "unit": "V", "description": "Average voltage for the reporting interval."},
    {"name": "Global_intensity", "unit": "A", "description": "Average current intensity."},
    {"name": "Sub_metering_1", "unit": "Wh", "description": "Kitchen appliance sub-meter."},
    {"name": "Sub_metering_2", "unit": "Wh", "description": "Laundry-room appliance sub-meter."},
    {"name": "Sub_metering_3", "unit": "Wh", "description": "Water-heater and air-conditioning sub-meter."},
]


def _load_hourly_data() -> pd.DataFrame:
    if not PROCESSED_DATA_V2_PATH.is_file():
        raise FileNotFoundError(
            f"Processed hourly data was not found at {PROCESSED_DATA_V2_PATH}."
        )
    data = pd.read_csv(PROCESSED_DATA_V2_PATH, parse_dates=["datetime"])
    if "datetime" not in data.columns or TARGET_COLUMN not in data.columns:
        raise ValueError("Processed data is missing its datetime or energy target column.")
    data = data.dropna(subset=["datetime"]).set_index("datetime").sort_index()
    if data.empty or data[TARGET_COLUMN].notna().sum() == 0:
        raise ValueError("Processed data contains no valid energy readings.")
    return data


def _number_or_none(value: Any, decimals: int = 2) -> float | None:
    if pd.isna(value):
        return None
    return round(float(value), decimals)


def _format_hour(hour: int) -> str:
    suffix = "AM" if hour < 12 else "PM"
    return f"{hour % 12 or 12} {suffix}"


def _format_date(timestamp: pd.Timestamp) -> str:
    return f"{timestamp.strftime('%b')} {timestamp.day}"


def _tariff_for_hour(hour: int) -> float:
    if hour in PEAK_HOURS:
        return TARIFF["peak"]
    if hour in OFF_PEAK_HOURS:
        return TARIFF["off_peak"]
    return TARIFF["normal"]


def _percentage_change(current: float, previous: float) -> float:
    if abs(previous) < 1e-8:
        return 0.0
    return round((current - previous) / abs(previous) * 100, 1)


def _build_usage_rows(
    target: pd.Series,
    period: str,
) -> list[dict[str, Any]]:
    count = _PERIODS[period]
    latest = target.last_valid_index()
    if period == "24h":
        timestamps = pd.date_range(end=latest.floor("h"), periods=count, freq="h")
        selected = target.reindex(timestamps)
        previous = target.reindex(timestamps - pd.Timedelta(hours=count))
    else:
        daily = target.resample("D").sum(min_count=1)
        timestamps = pd.date_range(end=latest.normalize(), periods=count, freq="D")
        selected = daily.reindex(timestamps)
        previous = daily.reindex(timestamps - pd.Timedelta(days=count))

    rows = []
    for timestamp in timestamps:
        label = _format_hour(timestamp.hour) if period == "24h" else _format_date(timestamp)
        previous_timestamp = timestamp - (
            pd.Timedelta(hours=count) if period == "24h" else pd.Timedelta(days=count)
        )
        rows.append({
            "label": label,
            "timestamp": timestamp.isoformat(),
            "usage": _number_or_none(selected.loc[timestamp]),
            "previous": _number_or_none(previous.loc[previous_timestamp]),
        })
    return rows


def _get_appliance_shares(data: pd.DataFrame) -> list[dict[str, Any]]:
    latest = data[TARGET_COLUMN].last_valid_index()
    recent = data.loc[latest - pd.Timedelta(days=7):latest]
    meter_columns = [
        ("Kitchen", "Sub_metering_1", "#53a878"),
        ("Laundry", "Sub_metering_2", "#76b7d1"),
        ("Heating", "Sub_metering_3", "#e5aa5e"),
    ]
    measured = []
    for name, column, color in meter_columns:
        mean_value = recent[column].mean() if column in recent.columns else 0
        mean_value = 0 if pd.isna(mean_value) else float(mean_value)
        measured.append((name, max(0.0, mean_value * 60 / 1000), color))

    total_power = max(0.0, float(recent[TARGET_COLUMN].mean()))
    measured_total = sum(value for _, value, _ in measured)
    remainder = max(0.0, total_power - measured_total)
    parts = measured + [("Other", remainder, "#a18ad3")]
    denominator = sum(value for _, value, _ in parts)
    if denominator <= 1e-8:
        return [{"name": "Other", "value": 100, "color": "#a18ad3"}]

    rounded = [
        {"name": name, "value": round(value / denominator * 100), "color": color}
        for name, value, color in parts
    ]
    rounded[-1]["value"] += 100 - sum(item["value"] for item in rounded)
    return rounded


def get_consumption_data(period: str = "24h", user_id: int | None = None) -> dict[str, Any]:
    if period not in _PERIODS:
        raise ValueError("Range must be one of: 24h, 7d, or 30d.")

    data = get_readings_frame(user_id) if user_id is not None else None
    source = "csv_import" if data is not None and not data.empty else "dataset"
    if data is None or data.empty:
        data = _load_hourly_data()
    target = data[TARGET_COLUMN].astype(float)
    last_timestamp = target.last_valid_index()
    latest_day_start = last_timestamp.normalize()
    latest_day = target.loc[latest_day_start:last_timestamp]
    recent_week = target.loc[last_timestamp - pd.Timedelta(days=7):last_timestamp]
    hourly_cost = target * pd.Series(
        [_tariff_for_hour(timestamp.hour) for timestamp in target.index],
        index=target.index,
    )
    daily_usage = target.resample("D").sum(min_count=1)
    daily_cost = hourly_cost.resample("D").sum(min_count=1)
    latest_cost = daily_cost.get(latest_day_start, np.nan)

    typical_hourly = recent_week.groupby(recent_week.index.hour).mean().dropna()
    peak_hour = int(typical_hourly.idxmax()) if not typical_hourly.empty else last_timestamp.hour
    rows = _build_usage_rows(target, period)
    usage_total = float(latest_day.sum())
    weekly_total = float(daily_usage.tail(7).sum())
    previous_week_total = float(daily_usage.iloc[-14:-7].sum())

    return {
        "source": source,
        "lastTimestamp": last_timestamp.isoformat(),
        "metrics": {
            "todayKwh": round(usage_total, 1),
            "todayCost": round(float(latest_cost)) if pd.notna(latest_cost) else 0,
            "peakHour": _format_hour(peak_hour),
            "predictedDemand": round(float(target.loc[last_timestamp]), 2),
            "carbonKg": round(usage_total * 0.71, 1),
            "efficiencyScore": None,
            "weeklyChange": _percentage_change(weekly_total, previous_week_total),
            "costChange": _percentage_change(
                float(daily_cost.tail(7).sum()),
                float(daily_cost.iloc[-14:-7].sum()),
            ),
        },
        "usage": rows,
        "heatmap": _build_heatmap(target),
        "appliances": _get_appliance_shares(data),
        "insight": {
            "title": "Review your observed peak",
            "description": (
                f"Average demand was highest around {_format_hour(peak_hour)} in the latest week. "
                "The schedule optimizer can estimate whether shifting flexible loads would help."
            ),
            "savings": "—",
        },
        "generatedAt": pd.Timestamp.now().isoformat(),
    }


def _build_heatmap(target: pd.Series) -> list[dict[str, Any]]:
    averages = target.groupby([target.index.dayofweek, target.index.hour]).mean()
    hourly_averages = target.groupby(target.index.hour).mean()
    days = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
    return [
        {
            "day": day,
            "hours": [
                round(float(averages.get((day_index, hour), hourly_averages.get(hour, 0))), 2)
                for hour in range(24)
            ],
        }
        for day_index, day in enumerate(days)
    ]


def get_model_comparison() -> dict[str, Any]:
    metrics_path = OUTPUTS_DIR / "metrics.json"
    if not metrics_path.is_file():
        raise FileNotFoundError(f"Saved evaluation metrics were not found at {metrics_path}.")
    metrics = json.loads(metrics_path.read_text(encoding="utf-8"))
    names = (
        ("naive_baseline", "baseline", "Naive baseline"),
        ("random_forest", "rf", "Random Forest"),
        ("xgboost", "xgb", "XGBoost"),
        ("lstm", "lstm", "LSTM"),
    )
    models = []
    for key, model_id, name in names:
        if key not in metrics:
            raise ValueError(f"Saved evaluation metrics are missing '{key}'.")
        scores = metrics[key]
        models.append({
            "id": model_id,
            "name": name,
            "mae": float(scores["MAE"]),
            "rmse": float(scores["RMSE"]),
            "r2": float(scores["R2"]),
            "mape": float(scores["MAPE"]),
            "wape": float(scores["WAPE"]),
        })
    return {
        "models": models,
        "split": {"train": 70, "validation": 15, "test": 15, "strategy": "Chronological"},
        "source": "saved_test_metrics",
    }


def get_data_overview() -> dict[str, Any]:
    if not RAW_DATA_PATH.is_file():
        raise FileNotFoundError(f"Raw dataset was not found at {RAW_DATA_PATH}.")
    data = _load_hourly_data()
    quality_path = V2_OUTPUTS_DIR / "data_quality.json"
    if not quality_path.is_file():
        raise FileNotFoundError(f"Preprocessing quality report was not found at {quality_path}.")
    quality = json.loads(quality_path.read_text(encoding="utf-8"))
    split_data = quality["splits"]

    return {
        "source": "workspace_snapshot",
        "raw": {
            "name": RAW_DATA_PATH.name,
            "path": RAW_DATA_PATH.relative_to(PROJECT_ROOT).as_posix(),
            "bytes": RAW_DATA_PATH.stat().st_size,
            "format": "Semicolon-delimited minute readings",
            "coverageStart": data.index.min().date().isoformat(),
            "coverageEnd": data.index.max().date().isoformat(),
        },
        "processed": {
            "name": PROCESSED_DATA_V2_PATH.name,
            "path": PROCESSED_DATA_V2_PATH.relative_to(PROJECT_ROOT).as_posix(),
            "bytes": PROCESSED_DATA_V2_PATH.stat().st_size,
            "rows": int(len(data)),
            "cleanedRows": int(quality["clean_feature_rows"]),
        },
        "quality": {
            "missingHoursBeforeInterpolation": int(quality["target_missing_hours_before_interpolation"]),
            "interpolatedHours": int(quality["target_interpolated_hours"]),
            "preservedLongGapHours": int(quality["target_long_gap_hours_preserved_as_nan"]),
            "longGapCount": int(quality["target_long_gap_count"]),
            "droppedFeatureRows": int(quality["feature_rows_dropped_after_lag_and_gap_handling"]),
            "interpolationLimitHours": int(quality["interpolation_limit_hours"]),
        },
        "split": {
            "method": "Chronological 70/15/15 after feature cleaning",
            **{
                key: {
                    "rows": int(split_data[key]["rows"]),
                    "start": split_data[key]["start"][:10],
                    "end": split_data[key]["end"][:10],
                }
                for key in ("train", "validation", "test")
            },
        },
        "columns": _COLUMN_DESCRIPTIONS,
    }


def optimize_recommendations(comfort_level: str) -> dict[str, Any]:
    if comfort_level not in {"Eco", "Balanced", "Comfort"}:
        raise ValueError("Comfort level must be Eco, Balanced, or Comfort.")
    from ml.optimize_ga import optimize_schedule

    with _RECOMMENDATION_LOCK:
        result = optimize_schedule(comfort_level=comfort_level)
    return {
        **result,
        "comfort_level": comfort_level,
        "source": "model",
    }
