"""Gap-aware preprocessing for the UCI household electricity dataset."""

import json
from pathlib import Path
from typing import Dict, Optional, Tuple

import pandas as pd

from ml.config import (
    MAX_INTERPOLATION_GAP_HOURS,
    PROCESSED_DATA_PATH,
    PROCESSED_DATA_V2_PATH,
    RAW_DATA_PATH,
    TARGET_COLUMN,
    V2_OUTPUTS_DIR,
)
from ml.evaluate import chronological_split


def load_raw_data(path: Optional[Path] = None) -> pd.DataFrame:
    """
    Read and numerically parse the semicolon-separated UCI source file.

    Args:
        path: Optional source file path.

    Returns:
        Sorted, datetime-indexed minute readings with missing samples intact.

    Raises:
        FileNotFoundError: If the UCI file is unavailable.
        ValueError: If the required date/time or target columns are absent.
    """
    source = Path(path) if path is not None else RAW_DATA_PATH
    if not source.exists():
        raise FileNotFoundError(
            f"Dataset not found at {source}. Place "
            "household_power_consumption.txt in data/raw/."
        )

    frame = pd.read_csv(
        source,
        sep=";",
        low_memory=False,
        na_values=["?", ""],
    )
    if "Date" not in frame.columns or "Time" not in frame.columns:
        raise ValueError("Raw dataset must contain Date and Time columns.")

    frame["datetime"] = pd.to_datetime(
        frame["Date"].astype(str).str.strip()
        + " "
        + frame["Time"].astype(str).str.strip(),
        format="%d/%m/%Y %H:%M:%S",
        errors="coerce",
    )
    frame = frame.dropna(subset=["datetime"]).set_index("datetime")
    frame = frame.drop(columns=["Date", "Time"], errors="ignore")
    for column in frame.columns:
        frame[column] = pd.to_numeric(frame[column], errors="coerce")
    return frame[~frame.index.duplicated(keep="last")].sort_index()


def _short_gap_mask(series: pd.Series, maximum_gap: int) -> pd.Series:
    """Return only NaN locations belonging to short, interior gaps."""
    missing = series.isna()
    groups = missing.ne(missing.shift(fill_value=False)).cumsum()
    run_lengths = missing.groupby(groups).transform("sum")
    return missing & (run_lengths <= maximum_gap)


def _gap_lengths(series: pd.Series) -> list[int]:
    """Return consecutive missing-run lengths for a time series."""
    missing = series.isna()
    groups = missing.ne(missing.shift(fill_value=False)).cumsum()
    lengths = missing[missing].groupby(groups[missing]).size()
    return [int(value) for value in lengths.tolist()]


def _build_quality_report(
    hourly_before_fill: pd.DataFrame,
    hourly_after_fill: pd.DataFrame,
    cleaned: pd.DataFrame,
) -> Dict[str, object]:
    """Summarize target gaps and clean chronological split sizes."""
    original_target = hourly_before_fill[TARGET_COLUMN]
    filled_target = hourly_after_fill[TARGET_COLUMN]
    target_interpolated = int((original_target.isna() & filled_target.notna()).sum())
    remaining_gap_lengths = _gap_lengths(filled_target)
    train_end, validation_end = chronological_split(len(cleaned))
    splits = {
        "train": cleaned.iloc[:train_end],
        "validation": cleaned.iloc[train_end:validation_end],
        "test": cleaned.iloc[validation_end:],
    }

    return {
        "raw_hourly_rows": int(len(hourly_before_fill)),
        "interpolation_limit_hours": MAX_INTERPOLATION_GAP_HOURS,
        "target_missing_hours_before_interpolation": int(original_target.isna().sum()),
        "target_interpolated_hours": target_interpolated,
        "target_long_gap_count": int(len(remaining_gap_lengths)),
        "target_long_gap_lengths_hours": remaining_gap_lengths,
        "target_long_gap_hours_preserved_as_nan": int(filled_target.isna().sum()),
        "feature_rows_dropped_after_lag_and_gap_handling": int(
            len(hourly_after_fill) - len(cleaned)
        ),
        "clean_feature_rows": int(len(cleaned)),
        "split_method": "chronological 70/15/15 after feature cleaning",
        "splits": {
            name: {
                "rows": int(len(split)),
                "start": split.index.min().isoformat(),
                "end": split.index.max().isoformat(),
            }
            for name, split in splits.items()
        },
    }


def preprocess_hourly(
    frame: Optional[pd.DataFrame] = None,
    source_path: Optional[Path] = None,
    output_path: Optional[Path] = None,
    quality_path: Optional[Path] = None,
) -> pd.DataFrame:
    """
    Resample readings hourly, fill only short internal gaps, and save v2 data.

    Args:
        frame: Optional minute-frequency, datetime-indexed source data.
        source_path: Optional UCI text file path when frame is omitted.
        output_path: Optional hourly CSV destination.
        quality_path: Optional data-quality JSON destination.

    Returns:
        Hourly data, retaining long gaps as NaN.

    Raises:
        ValueError: If the required target or valid time index is unavailable.
    """
    raw = frame if frame is not None else load_raw_data(source_path)
    if not isinstance(raw.index, pd.DatetimeIndex):
        raise ValueError("Raw data must have a DatetimeIndex.")
    if TARGET_COLUMN not in raw.columns:
        raise ValueError(f"Required target column '{TARGET_COLUMN}' is missing.")
    if raw.empty:
        raise ValueError("Raw dataset contains no timestamped readings.")

    # Resampling first exposes full hours with no readings as explicit NaNs.
    hourly_before_fill = raw.sort_index().resample("h").mean(numeric_only=True)
    hourly_after_fill = hourly_before_fill.copy()
    for column in hourly_before_fill.columns:
        allowed_gaps = _short_gap_mask(
            hourly_before_fill[column],
            MAX_INTERPOLATION_GAP_HOURS,
        )
        interpolated = hourly_before_fill[column].interpolate(
            method="time",
            limit=MAX_INTERPOLATION_GAP_HOURS,
            limit_area="inside",
        )
        hourly_after_fill[column] = hourly_before_fill[column].where(
            ~allowed_gaps,
            interpolated,
        )

    from ml.features import build_features

    cleaned = build_features(hourly_after_fill, horizon=1)
    report = _build_quality_report(hourly_before_fill, hourly_after_fill, cleaned)

    destination = Path(output_path) if output_path is not None else PROCESSED_DATA_PATH
    destination.parent.mkdir(parents=True, exist_ok=True)
    hourly_after_fill.to_csv(destination)

    # Keep the v2 compatibility copy for the standard output, not custom destinations.
    if destination == PROCESSED_DATA_PATH:
        PROCESSED_DATA_V2_PATH.parent.mkdir(parents=True, exist_ok=True)
        hourly_after_fill.to_csv(PROCESSED_DATA_V2_PATH)

    report_path = Path(quality_path) if quality_path is not None else V2_OUTPUTS_DIR / "data_quality.json"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(f"Hourly shape with preserved gaps: {hourly_after_fill.shape}")
    print(f"Hourly date range: {hourly_after_fill.index.min()} to {hourly_after_fill.index.max()}")
    print(f"Missing counts after hourly resampling: {hourly_after_fill.isna().sum().to_dict()}")
    print(f"Interpolated target hours: {report['target_interpolated_hours']}")
    print(f"Long target gaps: {report['target_long_gap_lengths_hours']}")
    print(f"Feature rows retained: {len(cleaned)}")
    for split_name, split in report["splits"].items():
        print(
            f"{split_name.title()}: {split['rows']} rows, "
            f"{split['start']} to {split['end']}"
        )
    return hourly_after_fill


if __name__ == "__main__":
    try:
        preprocess_hourly()
    except (FileNotFoundError, ValueError, ImportError) as exc:
        print(f"Preprocessing stopped: {exc}")
