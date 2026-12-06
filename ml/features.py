"""Leakage-safe feature engineering for Watt-Wise hourly forecasting."""

from pathlib import Path
from typing import Dict, Iterable, Optional

import numpy as np
import pandas as pd

from ml.config import (
    PROCESSED_DATA_V2_PATH,
    RAW_DATA_PATH,
    TARGET_COLUMN,
)


FEATURE_GROUP_NAMES = (
    "calendar",
    "holidays",
    "target_lags",
    "rolling_stats",
    "submeter_lags",
    "differences",
    "seasonal",
    "other_meter_lags",
    "weather",
)


def _read_optional_weather(hourly_index: pd.DatetimeIndex) -> Optional[pd.DataFrame]:
    """
    Read and align optional Paris temperature observations.

    The value at a forecast timestamp is shifted before use, so observed
    weather from the hour being predicted cannot leak into the features.
    """
    weather_path = RAW_DATA_PATH.parent / "weather_paris.csv"
    if not weather_path.exists():
        return None

    weather = pd.read_csv(weather_path)
    if "datetime" in weather.columns:
        weather["datetime"] = pd.to_datetime(weather["datetime"], errors="coerce")
        weather = weather.set_index("datetime")
    elif not isinstance(weather.index, pd.DatetimeIndex):
        first_column = weather.columns[0]
        weather[first_column] = pd.to_datetime(weather[first_column], errors="coerce")
        weather = weather.set_index(first_column)

    temperature_columns = [
        column for column in weather.columns if column.lower() in {"temperature", "temp"}
    ]
    if not temperature_columns:
        raise ValueError(
            "weather_paris.csv must include a 'temperature' or 'temp' column."
        )

    temperature = pd.to_numeric(weather[temperature_columns[0]], errors="coerce")
    aligned = temperature.reindex(hourly_index)
    return pd.DataFrame({"weather_temperature_lag_1h": aligned.shift(1)})


def build_features(
    hourly: pd.DataFrame,
    feature_groups: Optional[Iterable[str]] = None,
    horizon: int = 1,
    include_target: bool = True,
) -> pd.DataFrame:
    """
    Build direct-horizon features using only measurements before the target hour.

    Args:
        hourly: Full hourly measurement frame, including NaNs at long gaps.
        feature_groups: Optional names from FEATURE_GROUP_NAMES to include.
        horizon: Number of hours ahead for the target; must be positive.
        include_target: Whether to add the future target and require it to be present.

    Returns:
        Feature columns and the target, aligned to the target timestamp. Rows
        with a missing target or selected feature are dropped after engineering.

    Raises:
        ValueError: If the index, target, horizon, or selected groups are invalid.
    """
    if not isinstance(hourly.index, pd.DatetimeIndex):
        raise ValueError("Hourly data must use a DatetimeIndex.")
    if TARGET_COLUMN not in hourly.columns:
        raise ValueError(f"Required target column '{TARGET_COLUMN}' is missing.")
    if horizon < 1:
        raise ValueError("Forecast horizon must be at least one hour.")

    selected_groups = set(feature_groups or FEATURE_GROUP_NAMES)
    unknown_groups = selected_groups.difference(FEATURE_GROUP_NAMES)
    if unknown_groups:
        raise ValueError(f"Unknown feature groups: {sorted(unknown_groups)}")

    index = hourly.index
    forecast_index = index + pd.Timedelta(hours=horizon)
    observed_target = hourly[TARGET_COLUMN]
    grouped: Dict[str, pd.DataFrame] = {}

    if "calendar" in selected_groups:
        hour = forecast_index.hour
        day = forecast_index.dayofweek
        month = forecast_index.month
        grouped["calendar"] = pd.DataFrame(
            {
                "hour": hour,
                "day_of_week": day,
                "month": month,
                "is_weekend": (day >= 5).astype(int),
                "hour_sin": np.sin(2 * np.pi * hour / 24),
                "hour_cos": np.cos(2 * np.pi * hour / 24),
                "day_of_week_sin": np.sin(2 * np.pi * day / 7),
                "day_of_week_cos": np.cos(2 * np.pi * day / 7),
                "month_sin": np.sin(2 * np.pi * (month - 1) / 12),
                "month_cos": np.cos(2 * np.pi * (month - 1) / 12),
            },
            index=index,
        )

    if "holidays" in selected_groups:
        try:
            import holidays
        except ImportError as exc:
            raise ImportError(
                "The 'holidays' package is required for French holiday features. "
                "Install requirements.txt."
            ) from exc

        years = range(int(index.year.min()), int(index.year.max()) + 1)
        france_holidays = holidays.country_holidays("FR", years=years)
        grouped["holidays"] = pd.DataFrame(
            {
                "is_france_holiday": [
                    int(timestamp.date() in france_holidays)
                    for timestamp in forecast_index
                ],
                "is_summer_period": forecast_index.month.isin([7, 8]).astype(int),
            },
            index=index,
        )

    if "target_lags" in selected_groups:
        grouped["target_lags"] = pd.DataFrame(
            {
                f"target_lag_{lag}h": observed_target.shift(lag - 1)
                for lag in (1, 2, 3, 6, 12, 24, 48, 168)
            },
            index=index,
        )

    if "rolling_stats" in selected_groups:
        prior_target = observed_target
        rolling = {
            f"target_rolling_mean_{window}h": prior_target.rolling(
                window=window, min_periods=window
            ).mean()
            for window in (3, 6, 24, 168)
        }
        rolling["target_rolling_std_24h"] = prior_target.rolling(
            window=24, min_periods=24
        ).std()
        rolling["target_rolling_min_24h"] = prior_target.rolling(
            window=24, min_periods=24
        ).min()
        rolling["target_rolling_max_24h"] = prior_target.rolling(
            window=24, min_periods=24
        ).max()
        grouped["rolling_stats"] = pd.DataFrame(rolling, index=index)

    if "submeter_lags" in selected_groups:
        submeter_features: Dict[str, pd.Series] = {}
        for column in ("Sub_metering_1", "Sub_metering_2", "Sub_metering_3"):
            if column not in hourly.columns:
                continue
            readings = hourly[column]
            prior_readings = readings
            for lag in (1, 24):
                submeter_features[f"{column.lower()}_lag_{lag}h"] = readings.shift(lag - 1)
            submeter_features[f"{column.lower()}_rolling_mean_24h"] = (
                prior_readings.rolling(window=24, min_periods=24).mean()
            )
        grouped["submeter_lags"] = pd.DataFrame(submeter_features, index=index)

    if "differences" in selected_groups:
        lag_1 = observed_target
        lag_24 = observed_target.shift(23)
        lag_168 = observed_target.shift(167)
        grouped["differences"] = pd.DataFrame(
            {
                "target_lag_1_minus_24": lag_1 - lag_24,
                "target_lag_24_minus_168": lag_24 - lag_168,
            },
            index=index,
        )

    if "seasonal" in selected_groups:
        seasonal_features = {
            "same_hour_yesterday": observed_target.shift(23),
            "same_hour_last_week": observed_target.shift(167),
        }
        # Average the seven previous observations at this same hour of day.
        seasonal_features["same_hour_7day_mean"] = pd.concat(
            [
                observed_target.shift(24 * day_number - 1)
                for day_number in range(1, 8)
            ],
            axis=1,
        ).mean(axis=1, skipna=False)
        grouped["seasonal"] = pd.DataFrame(seasonal_features, index=index)

    if "other_meter_lags" in selected_groups:
        other_meter_features: Dict[str, pd.Series] = {}
        for column in ("Voltage", "Global_intensity", "Global_reactive_power"):
            if column not in hourly.columns:
                continue
            for lag in (1, 24):
                other_meter_features[f"{column.lower()}_lag_{lag}h"] = hourly[column].shift(
                    lag - 1
                )
        grouped["other_meter_lags"] = pd.DataFrame(other_meter_features, index=index)

    if "weather" in selected_groups:
        weather = _read_optional_weather(index)
        if weather is not None:
            grouped["weather"] = weather

    feature_frame = pd.concat(list(grouped.values()), axis=1)
    feature_frame.index = forecast_index
    if include_target:
        feature_frame[TARGET_COLUMN] = observed_target.shift(-horizon)
    feature_frame = feature_frame.dropna()
    return feature_frame


def load_processed_features(
    path: Optional[Path] = None,
    feature_groups: Optional[Iterable[str]] = None,
    horizon: int = 1,
) -> pd.DataFrame:
    """
    Load the gap-preserving hourly CSV and build the selected feature groups.

    Args:
        path: Optional hourly CSV path; defaults to the v2 processed data.
        feature_groups: Optional feature-group selection.
        horizon: Direct forecast horizon in hours.

    Returns:
        Clean feature and target rows in chronological order.
    """
    source = Path(path) if path is not None else PROCESSED_DATA_V2_PATH
    if not source.exists():
        raise FileNotFoundError(
            f"Processed data not found at {source}. Run ml.preprocess first."
        )

    hourly = pd.read_csv(source, parse_dates=["datetime"], index_col="datetime")
    return build_features(hourly, feature_groups=feature_groups, horizon=horizon)
