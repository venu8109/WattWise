"""Evaluation helpers and plots shared by the model training scripts."""

import json
from pathlib import Path
from typing import Dict, Mapping, Sequence

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from ml.config import OUTPUTS_DIR


PREDICTIONS_PATH = OUTPUTS_DIR / "predictions.csv"
METRICS_PATH = OUTPUTS_DIR / "metrics.json"


def chronological_split(
    row_count: int,
) -> tuple[int, int]:
    """
    Return row boundaries for the chronological 70/15/15 data split.

    Args:
        row_count: Number of time-ordered observations.

    Returns:
        Pair of exclusive train and validation end indices.

    Raises:
        ValueError: If there are too few rows for non-empty time partitions.
    """
    if row_count < 3:
        raise ValueError("At least three time-ordered rows are required.")
    train_end = int(row_count * 0.70)
    validation_end = int(row_count * 0.85)
    if train_end == 0 or validation_end <= train_end or validation_end >= row_count:
        raise ValueError("Not enough rows to create 70/15/15 time partitions.")
    return train_end, validation_end


def calculate_metrics(
    actual: Sequence[float],
    predicted: Sequence[float],
) -> Dict[str, float]:
    """
    Calculate regression metrics, excluding zero actuals from MAPE.

    Args:
        actual: Actual target values.
        predicted: Model predictions in the same order as actual values.

    Returns:
        MAE, RMSE, R2, MAPE, and WAPE values.

    Raises:
        ValueError: If arrays are empty, different sizes, or non-finite.
    """
    y_true = np.asarray(actual, dtype=float).reshape(-1)
    y_pred = np.asarray(predicted, dtype=float).reshape(-1)
    if y_true.size == 0 or y_true.size != y_pred.size:
        raise ValueError("Actual and predicted values must be non-empty and aligned.")
    if not np.isfinite(y_true).all() or not np.isfinite(y_pred).all():
        raise ValueError("Actual and predicted values must all be finite.")

    nonzero = np.abs(y_true) > 1e-8
    mape = (
        float(np.mean(np.abs((y_true[nonzero] - y_pred[nonzero]) / y_true[nonzero])) * 100)
        if nonzero.any()
        else float("nan")
    )
    total_actual = float(np.sum(np.abs(y_true)))
    if total_actual <= 1e-8:
        raise ValueError("WAPE is undefined when all actual values are zero.")
    wape = float(np.sum(np.abs(y_true - y_pred)) / total_actual * 100)
    return {
        "MAE": float(mean_absolute_error(y_true, y_pred)),
        "RMSE": float(np.sqrt(mean_squared_error(y_true, y_pred))),
        "R2": float(r2_score(y_true, y_pred)) if y_true.size > 1 else float("nan"),
        "MAPE": mape,
        "WAPE": wape,
    }


def save_test_predictions(
    actual: Sequence[float],
    predicted: Mapping[str, Sequence[float]],
    index: pd.Index,
    merge_existing: bool = False,
) -> pd.DataFrame:
    """
    Persist aligned test predictions, optionally adding another model result.

    Args:
        actual: Test target values.
        predicted: Mapping from model name to test predictions.
        index: Timestamp index for the test rows.
        merge_existing: Preserve earlier models, as when adding the LSTM.

    Returns:
        The saved predictions DataFrame.
    """
    OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
    result = pd.DataFrame({"actual": np.asarray(actual, dtype=float)}, index=index)
    result.index.name = "datetime"

    if merge_existing and PREDICTIONS_PATH.exists():
        previous = pd.read_csv(PREDICTIONS_PATH, parse_dates=["datetime"], index_col="datetime")
        if not previous.index.equals(result.index):
            raise ValueError("Existing test predictions do not match the current test timestamps.")
        if not np.allclose(previous["actual"].to_numpy(), result["actual"].to_numpy()):
            raise ValueError("Existing test targets do not match the current dataset.")
        result = previous

    for model_name, values in predicted.items():
        array = np.asarray(values, dtype=float).reshape(-1)
        if array.size != len(result.index):
            raise ValueError(f"{model_name} predictions do not align with test timestamps.")
        result[model_name] = array

    result.to_csv(PREDICTIONS_PATH)
    return result


def write_metrics_and_plots(
    predictions: pd.DataFrame,
    output_dir: Path = OUTPUTS_DIR,
) -> Dict[str, Dict[str, float]]:
    """
    Write JSON metrics and test-set comparison/forecast plots.

    Args:
        predictions: DataFrame containing an actual column and prediction columns.
        output_dir: Directory receiving metrics and image files.

    Returns:
        Metrics indexed by model name.
    """
    if "actual" not in predictions.columns:
        raise ValueError("Prediction results must contain an 'actual' column.")
    model_names = [name for name in predictions.columns if name != "actual"]
    if not model_names:
        raise ValueError("No model prediction columns were found.")

    metrics = {
        name: calculate_metrics(predictions["actual"], predictions[name])
        for name in model_names
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    metrics_path = output_dir / "metrics.json"
    metrics_path.write_text(json.dumps(metrics, indent=2, allow_nan=False), encoding="utf-8")

    metric_names = ("MAE", "RMSE", "R2", "MAPE", "WAPE")
    figure, axes = plt.subplots(2, 3, figsize=(15, 8))
    for axis, metric_name in zip(axes.flat, metric_names):
        names = list(metrics)
        values = [metrics[name][metric_name] for name in names]
        axis.bar(names, values, color="#2a9d8f")
        axis.set_title(metric_name)
        axis.tick_params(axis="x", rotation=20)
        axis.grid(axis="y", alpha=0.2)
    axes.flat[-1].set_visible(False)
    figure.suptitle("Test-set model comparison")
    figure.tight_layout()
    figure.savefig(output_dir / "comparison_metrics.png", dpi=160)
    plt.close(figure)

    # Plot a bounded tail of the test set so the chart remains readable.
    sample = predictions.tail(24 * 7)
    figure, axis = plt.subplots(figsize=(13, 5))
    axis.plot(sample.index, sample["actual"], label="Actual", linewidth=1.8, color="#264653")
    for name in model_names:
        axis.plot(sample.index, sample[name], label=name, alpha=0.85, linewidth=1.2)
    axis.set_title("Actual vs. predicted household demand")
    axis.set_ylabel("Global active power (kW)")
    axis.legend()
    axis.grid(alpha=0.2)
    figure.autofmt_xdate()
    figure.tight_layout()
    figure.savefig(output_dir / "actual_vs_predicted.png", dpi=160)
    plt.close(figure)
    return metrics


def evaluate_saved_predictions(path: Path = PREDICTIONS_PATH) -> Dict[str, Dict[str, float]]:
    """
    Load saved test predictions and regenerate metrics and comparison plots.

    Args:
        path: CSV path containing actual values and model predictions.

    Returns:
        Metrics for each prediction column.

    Raises:
        FileNotFoundError: If the predictions CSV does not exist.
    """
    if not path.exists():
        raise FileNotFoundError(
            f"Test predictions not found at {path}. Train a model first."
        )
    predictions = pd.read_csv(path, parse_dates=["datetime"], index_col="datetime")
    return write_metrics_and_plots(predictions, path.parent)


if __name__ == "__main__":
    try:
        results = evaluate_saved_predictions()
        for name, scores in results.items():
            print(f"{name}: {scores}")
    except (FileNotFoundError, ValueError) as exc:
        print(f"Evaluation stopped: {exc}")
