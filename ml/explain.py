"""SHAP explanations for the trained XGBoost demand model."""

import json
from pathlib import Path
from typing import Dict, Iterable, Mapping, Optional

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import shap
import joblib

from ml.config import MODELS_DIR, OUTPUTS_DIR


def _load_xgb_and_features(
    data_path: Optional[Path] = None,
) -> tuple[object, pd.DataFrame]:
    """Load the XGBoost model and a test feature frame."""
    from ml.features import load_processed_features

    model_path = MODELS_DIR / "xgb.pkl"
    if not model_path.exists():
        raise FileNotFoundError(f"XGBoost model not found at {model_path}.")
    model = joblib.load(model_path)

    features = load_processed_features(data_path)
    from ml.evaluate import chronological_split

    train_end, validation_end = chronological_split(len(features))
    test = features.iloc[validation_end:].drop(columns=["Global_active_power"])
    if test.empty:
        raise ValueError("No test rows are available for SHAP explanation.")
    return model, test


def generate_shap_outputs(
    data_path: Optional[Path] = None,
    sample_size: int = 500,
) -> Dict[str, float]:
    """Generate SHAP summary/bar plots and a global importance JSON file."""
    model, test = _load_xgb_and_features(data_path)
    sample = test.iloc[:sample_size]
    explainer = shap.TreeExplainer(model)
    shap_values = explainer.shap_values(sample)

    OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
    shap_summary_path = OUTPUTS_DIR / "shap_summary.json"
    importance = (
        pd.DataFrame({"feature": sample.columns, "importance": np.abs(shap_values).mean(axis=0)})
        .sort_values("importance", ascending=False)
    )
    result = {row.feature: float(row.importance) for row in importance.itertuples()}
    shap_summary_path.write_text(json.dumps(result, indent=2), encoding="utf-8")

    plt.figure(figsize=(12, 7))
    shap.summary_plot(shap_values, sample, show=False, plot_type="bar")
    plt.tight_layout()
    plt.savefig(OUTPUTS_DIR / "shap_summary.png", dpi=160, bbox_inches="tight")
    plt.close()

    plt.figure(figsize=(12, 7))
    shap.summary_plot(shap_values, sample, show=False)
    plt.tight_layout()
    plt.savefig(OUTPUTS_DIR / "shap_beeswarm.png", dpi=160, bbox_inches="tight")
    plt.close()
    return result


def explain_prediction(
    row: Mapping[str, float] | Iterable[float],
    model: Optional[object] = None,
) -> Dict[str, object]:
    """Return the top five SHAP contributions and a plain-English explanation."""
    if model is None:
        model_path = MODELS_DIR / "xgb.pkl"
        if not model_path.exists():
            raise FileNotFoundError(f"XGBoost model not found at {model_path}.")
        model = joblib.load(model_path)

    _, test = _load_xgb_and_features()
    if isinstance(row, Mapping):
        values = pd.DataFrame([row], columns=test.columns)
    else:
        array = np.asarray(list(row), dtype=float).reshape(1, -1)
        if array.shape[1] != len(test.columns):
            raise ValueError("Prediction row has the wrong number of features.")
        values = pd.DataFrame(array, columns=test.columns)

    explainer = shap.TreeExplainer(model)
    shap_values = np.asarray(explainer.shap_values(values)).reshape(-1)
    order = np.argsort(np.abs(shap_values))[::-1][:5]
    contributions = [
        {
            "feature": str(test.columns[index]),
            "value": float(values.iloc[0, index]),
            "shap_value": float(shap_values[index]),
        }
        for index in order
    ]
    positive = [item["feature"] for item in contributions if item["shap_value"] > 0][:3]
    negative = [item["feature"] for item in contributions if item["shap_value"] < 0][:2]
    sentence_parts = []
    if positive:
        sentence_parts.append("increased demand through " + ", ".join(positive))
    if negative:
        sentence_parts.append("reduced demand through " + ", ".join(negative))
    sentence = "The prediction " + (" and ".join(sentence_parts) if sentence_parts else "was mainly influenced by recent demand patterns") + "."
    return {"contributions": contributions, "explanation": sentence}


if __name__ == "__main__":
    try:
        global_importance = generate_shap_outputs()
        print(json.dumps(global_importance, indent=2))
    except (FileNotFoundError, ValueError) as exc:
        print(f"SHAP explanation stopped: {exc}")
