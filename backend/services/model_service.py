"""Inference and SHAP explanations for models trained by the ML pipeline."""

import calendar
from functools import lru_cache
import json
from typing import Any

import joblib
import numpy as np
import pandas as pd

from ml.config import MODELS_DIR, OUTPUTS_DIR, TARGET_COLUMN
from ml.evaluate import chronological_split
from ml.features import build_features, load_processed_features

from backend.services.api_service import _load_hourly_data


MODEL_NAMES = {
    "rf": "random_forest",
    "xgb": "xgboost",
    "lstm": "lstm",
}
_MODEL_LABELS = {
    "rf": "Random Forest",
    "xgb": "XGBoost",
    "lstm": "LSTM",
}
_MODEL_PATHS = {
    "rf": MODELS_DIR / "rf.pkl",
    "xgb": MODELS_DIR / "xgb.pkl",
    "lstm": MODELS_DIR / "lstm.keras",
}
_HORIZON_STEPS = {"1h": 1, "6h": 6, "24h": 24, "7d": 168}
_SAMPLE_HOURS = {"morning": 8, "midday": 12, "evening": 19}
_WINDOW_SIZE = 24
_HISTORICAL_POINTS = 24


class ModelUnavailableError(RuntimeError):
    """Raised when persisted models do not match the current feature contract."""


@lru_cache(maxsize=1)
def _feature_data() -> pd.DataFrame:
    return load_processed_features()


def _feature_columns() -> list[str]:
    return [column for column in _feature_data().columns if column != TARGET_COLUMN]


@lru_cache(maxsize=3)
def _load_model(model_name: str) -> tuple[Any, dict[str, Any] | None]:
    if model_name not in MODEL_NAMES:
        raise ValueError(f"Model must be one of: {', '.join(MODEL_NAMES)}.")
    model_path = _MODEL_PATHS[model_name]
    if not model_path.is_file():
        raise ModelUnavailableError(f"Trained {model_name} model is missing at {model_path}.")

    feature_columns = _feature_columns()
    if model_name == "lstm":
        scaler_path = MODELS_DIR / "scaler.pkl"
        if not scaler_path.is_file():
            raise ModelUnavailableError(f"LSTM preprocessing scalers are missing at {scaler_path}.")
        artifacts = joblib.load(scaler_path)
        if artifacts.get("feature_columns") != feature_columns:
            raise ModelUnavailableError(
                "The saved LSTM feature schema does not match the current feature pipeline. "
                "Retrain the model before enabling inference."
            )
        import tensorflow as tf

        model = tf.keras.models.load_model(model_path)

        def run_inference(sequences: Any) -> Any:
            return model(sequences, training=False)

        return tf.function(run_inference, reduce_retracing=True), artifacts

    model = joblib.load(model_path)
    saved_columns = getattr(model, "feature_names_in_", None)
    if saved_columns is None or list(saved_columns) != feature_columns:
        raise ModelUnavailableError(
            f"The saved {model_name} feature schema does not match the current feature pipeline. "
            "Retrain the model before enabling inference."
        )
    return model, None


def _predict_rows(
    model_name: str,
    model: Any,
    artifacts: dict[str, Any] | None,
    rows: pd.DataFrame,
) -> np.ndarray:
    columns = _feature_columns()
    if model_name != "lstm":
        return np.maximum(np.asarray(model.predict(rows[columns]), dtype=float).reshape(-1), 0.0)

    feature_scaler = artifacts["feature_scaler"]
    target_scaler = artifacts["target_scaler"]
    scaled = feature_scaler.transform(_feature_data()[columns]).astype(np.float32)
    start = len(_feature_data()) - len(rows)
    sequences = np.stack([
        scaled[index - _WINDOW_SIZE + 1:index + 1]
        for index in range(start, len(_feature_data()))
    ])
    scaled_predictions = np.asarray(model(sequences), dtype=np.float32).reshape(-1, 1)
    return np.maximum(
        target_scaler.inverse_transform(scaled_predictions).reshape(-1),
        0.0,
    )


def _historical_error_band(model_name: str) -> float:
    prediction_path = OUTPUTS_DIR / "predictions.csv"
    if prediction_path.is_file():
        predictions = pd.read_csv(prediction_path)
        metric_column = MODEL_NAMES[model_name]
        if {"actual", metric_column} <= set(predictions.columns):
            errors = np.abs(
                predictions[metric_column].to_numpy(dtype=float)
                - predictions["actual"].to_numpy(dtype=float)
            )
            errors = errors[np.isfinite(errors)]
            if errors.size:
                return float(np.quantile(errors, 0.9))

    metrics_path = OUTPUTS_DIR / "metrics.json"
    if metrics_path.is_file():
        metrics = json.loads(metrics_path.read_text(encoding="utf-8"))
        score = metrics.get(MODEL_NAMES[model_name], {}).get("RMSE")
        if score is not None and np.isfinite(float(score)):
            return float(score)
    raise ModelUnavailableError(
        f"Saved test errors for {model_name} are unavailable; uncertainty cannot be estimated."
    )


def _format_timestamp(timestamp: pd.Timestamp, daily: bool = False) -> str:
    if daily:
        return f"{timestamp.strftime('%a')} {timestamp.day}"
    hour = timestamp.hour % 12 or 12
    suffix = "AM" if timestamp.hour < 12 else "PM"
    return f"{timestamp.strftime('%b')} {timestamp.day}, {hour} {suffix}"


def _band(prediction: float, error_band: float) -> tuple[float, float]:
    return max(0.0, prediction - error_band), prediction + error_band


def _forecast_one_model(
    model_name: str,
    model: Any,
    artifacts: dict[str, Any] | None,
    hourly_data: pd.DataFrame,
    steps: int,
) -> tuple[list[dict[str, Any]], np.ndarray]:
    data = hourly_data.copy()
    feature_columns = _feature_columns()
    error_band = _historical_error_band(model_name)
    feature_scaler = artifacts["feature_scaler"] if artifacts else None
    target_scaler = artifacts["target_scaler"] if artifacts else None
    scaled_window = None
    if model_name == "lstm":
        past = _feature_data()[feature_columns].tail(_WINDOW_SIZE - 1)
        scaled_window = feature_scaler.transform(past).astype(np.float32)

    forecast = []
    for _ in range(steps):
        next_timestamp = data.index[-1] + pd.Timedelta(hours=1)
        feature_rows = build_features(
            data.tail(169),
            horizon=1,
            include_target=False,
        )
        if feature_rows.empty or feature_rows.index[-1] != next_timestamp:
            raise ModelUnavailableError(
                "Recent source data does not contain enough complete hours to build forecast features."
            )
        row = feature_rows.loc[[next_timestamp], feature_columns]
        if row.isna().any(axis=None):
            raise ModelUnavailableError("Forecast features contain missing measurements.")

        if model_name == "lstm":
            scaled_row = feature_scaler.transform(row).astype(np.float32)
            sequence = np.concatenate((scaled_window, scaled_row), axis=0)[-_WINDOW_SIZE:]
            scaled_prediction = np.asarray(
                model(sequence[np.newaxis, ...]),
                dtype=np.float32,
            ).reshape(-1, 1)
            prediction = float(target_scaler.inverse_transform(scaled_prediction)[0, 0])
            scaled_window = sequence[1:]
        else:
            prediction = float(model.predict(row)[0])
        prediction = max(0.0, prediction)
        lower, upper = _band(prediction, error_band)
        forecast.append({
            "timestamp": next_timestamp,
            "prediction": prediction,
            "lower": lower,
            "upper": upper,
        })

        next_row = data.iloc[-1].copy()
        for column in data.columns:
            if column != TARGET_COLUMN:
                recent_values = data[column].dropna()
                next_row[column] = recent_values.iloc[-1] if not recent_values.empty else np.nan
        next_row[TARGET_COLUMN] = prediction
        data.loc[next_timestamp] = next_row

    return forecast, np.asarray([point["prediction"] for point in forecast], dtype=float)


def _daily_forecasts(forecasts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    daily = []
    for start in range(0, len(forecasts), 24):
        points = forecasts[start:start + 24]
        if len(points) != 24:
            continue
        daily.append({
            "timestamp": points[-1]["timestamp"],
            "prediction": float(np.mean([point["prediction"] for point in points])),
            "lower": float(np.mean([point["lower"] for point in points])),
            "upper": float(np.mean([point["upper"] for point in points])),
        })
    return daily


def _history_rows(
    models: list[str],
    model_assets: dict[str, tuple[Any, dict[str, Any] | None]],
    feature_rows: pd.DataFrame,
    actual: pd.Series,
    error_bands: dict[str, float],
    primary_model: str,
) -> list[dict[str, Any]]:
    predictions = {
        name: _predict_rows(name, *model_assets[name], feature_rows)
        for name in models
    }
    rows = []
    for offset, timestamp in enumerate(feature_rows.index):
        values = {name: float(predictions[name][offset]) for name in models}
        selected = values[primary_model]
        lower, upper = _band(selected, error_bands[primary_model])
        rows.append({
            "label": _format_timestamp(timestamp),
            "timestamp": timestamp.isoformat(),
            "actual": float(actual.loc[timestamp]),
            "predicted": selected,
            "randomForest": values.get("rf"),
            "xgboost": values.get("xgb"),
            "lstm": values.get("lstm"),
            "lower": lower,
            "upper": upper,
            "confidence": [lower, upper],
            "error": selected - float(actual.loc[timestamp]),
        })
    return rows


def get_model_forecast(
    model_name: str,
    horizon: str,
    granularity: str = "hourly",
) -> dict[str, Any]:
    if model_name not in {*MODEL_NAMES, "compare"}:
        raise ValueError("Model must be rf, xgb, lstm, or compare.")
    if horizon not in _HORIZON_STEPS:
        raise ValueError("Horizon must be 1h, 6h, 24h, or 7d.")
    if granularity not in {"hourly", "daily"}:
        raise ValueError("Granularity must be hourly or daily.")

    selected_models = list(MODEL_NAMES) if model_name == "compare" else [model_name]
    primary_model = "xgb" if model_name == "compare" else model_name
    model_assets = {name: _load_model(name) for name in selected_models}
    features = _feature_data()
    feature_columns = _feature_columns()
    metrics_path = OUTPUTS_DIR / "metrics.json"
    if not metrics_path.is_file():
        raise ModelUnavailableError(f"Saved test metrics are missing at {metrics_path}.")
    _, validation_end = chronological_split(len(features))
    test_metrics = json.loads(metrics_path.read_text(encoding="utf-8"))
    if MODEL_NAMES[primary_model] not in test_metrics:
        raise ModelUnavailableError(f"Saved test metrics are missing for {primary_model}.")
    metrics = test_metrics[MODEL_NAMES[primary_model]]

    recent_features = features.tail(_HISTORICAL_POINTS)
    actual = recent_features[TARGET_COLUMN]
    error_bands = {name: _historical_error_band(name) for name in selected_models}

    hourly_data = _load_hourly_data()
    last_observation = hourly_data[TARGET_COLUMN].last_valid_index()
    if last_observation is None:
        raise ModelUnavailableError("No complete target observation is available for forecasting.")
    hourly_data = hourly_data.loc[:last_observation]
    historical = _history_rows(
        selected_models,
        model_assets,
        recent_features[feature_columns],
        actual,
        error_bands,
        primary_model,
    )

    future_by_model = {}
    all_forecasts = {}
    steps = _HORIZON_STEPS[horizon]
    for name in selected_models:
        forecast, _ = _forecast_one_model(
            name,
            *model_assets[name],
            hourly_data,
            steps,
        )
        all_forecasts[name] = forecast
        if horizon == "7d" and granularity == "daily":
            future_by_model[name] = _daily_forecasts(forecast)
        elif horizon == "7d" and granularity == "hourly":
            future_by_model[name] = forecast[5::6]
        else:
            future_by_model[name] = forecast

    future_count = len(future_by_model[primary_model])
    future_rows = []
    for offset in range(future_count):
        point_by_model = {
            name: future_by_model[name][offset]
            for name in selected_models
        }
        selected = point_by_model[primary_model]
        future_rows.append({
            "label": _format_timestamp(
                selected["timestamp"],
                daily=horizon == "7d" and granularity == "daily",
            ),
            "timestamp": selected["timestamp"].isoformat(),
            "actual": None,
            "predicted": selected["prediction"],
            "randomForest": point_by_model.get("rf", {}).get("prediction"),
            "xgboost": point_by_model.get("xgb", {}).get("prediction"),
            "lstm": point_by_model.get("lstm", {}).get("prediction"),
            "lower": selected["lower"],
            "upper": selected["upper"],
            "confidence": [selected["lower"], selected["upper"]],
            "error": None,
        })

    predictions = [point["prediction"] for point in all_forecasts[primary_model]]
    peak_index = int(np.argmax(predictions))
    model_label = _MODEL_LABELS[primary_model]
    return {
        "model": model_name,
        "horizon": horizon,
        "granularity": granularity,
        "source": "model",
        "metrics": {
            "mae": float(metrics["MAE"]),
            "rmse": float(metrics["RMSE"]),
            "r2": float(metrics["R2"]),
            "mape": float(metrics["MAPE"]),
        },
        "metricsModel": f"{model_label} · held-out test",
        "history": historical + future_rows,
        "summary": {
            "meanDemand": float(np.mean(predictions)),
            "peakDemand": float(predictions[peak_index]),
            "peakTime": _format_timestamp(all_forecasts[primary_model][peak_index]["timestamp"]),
        },
        "generatedAt": pd.Timestamp.now().isoformat(),
        "sourceTimestamp": hourly_data.index[-1].isoformat(),
        "uncertaintyNote": (
            "Shaded range is the model's 90th-percentile absolute error on held-out "
            "one-hour test predictions; it is not calibrated for longer horizons."
        ),
    }


def _feature_label(name: str) -> str:
    labels = {
        "hour": "Time of day",
        "day_of_week": "Day of week",
        "month": "Month",
        "is_weekend": "Weekend",
        "is_france_holiday": "French public holiday",
        "is_summer_period": "Summer period",
        "same_hour_yesterday": "Same hour yesterday",
        "same_hour_last_week": "Same hour last week",
        "same_hour_7day_mean": "Seven-day same-hour average",
    }
    if name in labels:
        return labels[name]
    if name.startswith("target_lag_"):
        return "Demand " + name.removeprefix("target_lag_").replace("h", " hours ago")
    if name.startswith("target_rolling_mean_"):
        window = name.removeprefix("target_rolling_mean_").replace("h", "")
        return f"{window}-hour average demand"
    if name.startswith("sub_metering_"):
        meter, _, lag = name.partition("_lag_")
        area = {"sub_metering_1": "Kitchen", "sub_metering_2": "Laundry", "sub_metering_3": "Heating / A/C"}.get(meter, meter)
        return f"{area} meter, {lag.replace('h', ' hours ago')}" if lag else f"{area} meter"
    return name.replace("_", " ").capitalize()


def _input_label(name: str, value: float) -> str:
    if name == "hour":
        hour = int(value) % 12 or 12
        suffix = "AM" if int(value) < 12 else "PM"
        return f"{hour} {suffix}"
    if name == "month":
        return calendar.month_name[int(value)]
    if name in {"is_weekend", "is_france_holiday", "is_summer_period"}:
        return "Yes" if value >= 0.5 else "No"
    if name.startswith(("target_", "same_hour_")):
        return f"{value:.2f} kW"
    return f"{value:.2f}"


@lru_cache(maxsize=1)
def _global_xgb_importance() -> list[dict[str, Any]]:
    model, _ = _load_model("xgb")
    data = _feature_data()
    _, validation_end = chronological_split(len(data))
    test = data.iloc[validation_end:].drop(columns=[TARGET_COLUMN])
    sample_indexes = np.linspace(0, len(test) - 1, min(64, len(test)), dtype=int)
    sample = test.iloc[sample_indexes]

    import shap

    explainer = shap.TreeExplainer(model)
    values = np.asarray(explainer.shap_values(sample))
    importance = np.abs(values).mean(axis=0)
    order = np.argsort(importance)[::-1][:10]
    return [
        {
            "feature": str(sample.columns[index]),
            "label": _feature_label(str(sample.columns[index])),
            "importance": float(importance[index]),
        }
        for index in order
    ]


def get_model_explanation(sample_name: str = "evening") -> dict[str, Any]:
    if sample_name not in _SAMPLE_HOURS:
        raise ValueError("Sample must be morning, midday, or evening.")
    model, _ = _load_model("xgb")
    data = _feature_data()
    sample_hour = _SAMPLE_HOURS[sample_name]
    candidates = data.loc[data.index.hour == sample_hour]
    if candidates.empty:
        raise ModelUnavailableError(f"No complete historical example is available for {sample_name}.")
    sample = candidates.tail(1)
    feature_row = sample.drop(columns=[TARGET_COLUMN])

    import shap

    explainer = shap.TreeExplainer(model)
    shap_values = np.asarray(explainer.shap_values(feature_row)).reshape(-1)
    prediction = float(model.predict(feature_row)[0])
    baseline = float(np.asarray(explainer.expected_value).reshape(-1)[0])
    top_indexes = np.argsort(np.abs(shap_values))[::-1][:10]
    contributions = []
    for index in top_indexes:
        feature = str(feature_row.columns[index])
        value = float(feature_row.iloc[0, index])
        contributions.append({
            "feature": feature,
            "label": _feature_label(feature),
            "inputValue": _input_label(feature, value),
            "shapValue": float(shap_values[index]),
        })

    increases = [item["label"] for item in contributions if item["shapValue"] > 0][:3]
    decreases = [item["label"] for item in contributions if item["shapValue"] < 0][:2]
    explanation = "Contributions show how this historical input moves the model output from its baseline."
    if increases or decreases:
        details = []
        if increases:
            details.append("increased demand through " + ", ".join(increases))
        if decreases:
            details.append("reduced demand through " + ", ".join(decreases))
        explanation = "This historical prediction " + " and ".join(details) + "."

    display_hour = sample_hour % 12 or 12
    suffix = "AM" if sample_hour < 12 else "PM"
    period = "Morning" if sample_name == "morning" else "Midday" if sample_name == "midday" else "Evening peak"
    return {
        "sample": sample_name,
        "sampleLabel": f"{period} · {display_hour}:00 {suffix}",
        "model": "XGBoost",
        "source": "model",
        "baseline": baseline,
        "prediction": prediction,
        "contributions": contributions,
        "globalImportance": _global_xgb_importance(),
        "generatedAt": pd.Timestamp.now().isoformat(),
        "explanation": explanation,
    }
