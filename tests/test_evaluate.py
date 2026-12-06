"""Focused tests for Watt-Wise regression evaluation metrics."""

import pytest

from ml.evaluate import calculate_metrics
from ml.features import build_features
from ml.preprocess import preprocess_hourly
from ml.config import TARGET_COLUMN
import numpy as np
import pandas as pd

from ml.optimize_ga import optimize_schedule


def test_calculate_metrics_includes_weighted_percentage_error() -> None:
    """WAPE weights each error by actual consumption rather than each row equally."""
    metrics = calculate_metrics([0.2, 0.4, 2.0], [0.3, 0.5, 1.8])

    assert metrics["MAPE"] == pytest.approx(28.3333333333)
    assert metrics["WAPE"] == pytest.approx(15.3846153846)


def test_calculate_metrics_rejects_zero_total_actual_for_wape() -> None:
    """WAPE must not report a misleading value when no energy was consumed."""
    with pytest.raises(ValueError, match="WAPE is undefined"):
        calculate_metrics([0.0, 0.0], [0.0, 0.0])


def test_features_do_not_use_values_from_the_forecast_hour() -> None:
    """Perturbing forecast-hour readings must not change that row's features."""
    index = pd.date_range("2020-01-01", periods=420, freq="h")
    values = np.arange(len(index), dtype=float)
    hourly = pd.DataFrame(
        {
            TARGET_COLUMN: values,
            "Voltage": values + 10,
            "Global_intensity": values + 20,
            "Global_reactive_power": values + 30,
            "Sub_metering_1": values + 40,
            "Sub_metering_2": values + 50,
            "Sub_metering_3": values + 60,
        },
        index=index,
    )
    expected = build_features(hourly, feature_groups=("target_lags", "other_meter_lags", "submeter_lags"))
    forecast_time = index[250] + pd.Timedelta(hours=1)
    changed = hourly.copy()
    changed.loc[forecast_time] = -9999
    actual = build_features(changed, feature_groups=("target_lags", "other_meter_lags", "submeter_lags"))

    pd.testing.assert_series_equal(
        expected.loc[forecast_time].drop(labels=[TARGET_COLUMN]),
        actual.loc[forecast_time].drop(labels=[TARGET_COLUMN]),
    )
    target_row = index[250]
    assert actual.loc[target_row, TARGET_COLUMN] != expected.loc[target_row, TARGET_COLUMN]
    assert expected.loc[target_row, TARGET_COLUMN] == hourly.loc[forecast_time, TARGET_COLUMN]
    assert expected.loc[forecast_time, "target_lag_1h"] == hourly.loc[index[250], TARGET_COLUMN]


def test_preprocessing_preserves_long_gaps_and_features_are_clean(tmp_path, monkeypatch) -> None:
    """Only a short internal hole is filled, while long gaps stay missing."""
    index = pd.date_range("2020-01-01", periods=500, freq="h")
    hourly = pd.DataFrame(
        {TARGET_COLUMN: np.arange(len(index), dtype=float)},
        index=index,
    )
    hourly.loc[index[200], TARGET_COLUMN] = np.nan
    hourly.loc[index[300:305], TARGET_COLUMN] = np.nan
    output_path = tmp_path / "hourly_v2.csv"
    quality_path = tmp_path / "data_quality.json"
    compatibility_path = tmp_path / "compatibility_hourly.csv"
    monkeypatch.setattr("ml.preprocess.PROCESSED_DATA_V2_PATH", compatibility_path)

    processed = preprocess_hourly(
        frame=hourly,
        output_path=output_path,
        quality_path=quality_path,
    )
    assert processed.loc[index[200], TARGET_COLUMN] == pytest.approx(200.0)
    assert processed.loc[index[300:305], TARGET_COLUMN].isna().all()

    clean = build_features(processed, feature_groups=("target_lags",))
    assert not clean.isna().any().any()
    assert clean.index.is_monotonic_increasing
    assert output_path.exists()
    assert quality_path.exists()
    assert not compatibility_path.exists()


def test_ga_schedule_is_valid_and_reports_savings() -> None:
    """The GA must honor each appliance window and return a convergence history."""
    result = optimize_schedule(
        appliances=[
            {"name": "Test heater", "duration": 2, "power": 1.0, "window": [0, 6]},
        ],
        population_size=20,
        generations=5,
        seed=7,
    )

    schedule = result["best_schedule"][0]
    assert schedule["start_hour"] >= schedule["window"][0]
    assert schedule["start_hour"] + schedule["duration"] <= schedule["window"][1]
    assert len(result["convergence_history"]) == 5
    assert result["baseline_cost"] >= 0
    assert result["optimized_cost"] >= 0
