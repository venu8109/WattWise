"""Train the time-based naive, Random Forest, and XGBoost demand models."""

import json
from pathlib import Path
from typing import Dict, List

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor

from ml.config import MODELS_DIR, OUTPUTS_DIR, RANDOM_SEED, TARGET_COLUMN
from ml.evaluate import (
    calculate_metrics,
    chronological_split,
    evaluate_saved_predictions,
    save_test_predictions,
)
from ml.features import load_processed_features


XGBOOST_CANDIDATES = (
    {"max_depth": 4, "learning_rate": 0.05, "min_child_weight": 3},
    {"max_depth": 6, "learning_rate": 0.04, "min_child_weight": 3},
    {"max_depth": 8, "learning_rate": 0.03, "min_child_weight": 5},
    {"max_depth": 6, "learning_rate": 0.03, "min_child_weight": 1},
)


def train_tree_models(data_path: Path | None = None) -> Dict[str, np.ndarray]:
    """
    Tune XGBoost on chronological validation data and evaluate once on the test set.

    Args:
        data_path: Optional processed hourly CSV path.

    Returns:
        Test predictions for the baseline, Random Forest, and tuned XGBoost models.
    """
    data = load_processed_features(data_path)
    if data.empty:
        raise ValueError("Feature dataset is empty; check preprocessing and source data.")

    train_end, validation_end = chronological_split(len(data))
    X = data.drop(columns=[TARGET_COLUMN])
    y = data[TARGET_COLUMN].astype(float)
    X_train, y_train = X.iloc[:train_end], y.iloc[:train_end]
    X_validation, y_validation = X.iloc[train_end:validation_end], y.iloc[train_end:validation_end]
    X_test, y_test = X.iloc[validation_end:], y.iloc[validation_end:]

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    random_forest = RandomForestRegressor(
        n_estimators=300,
        min_samples_leaf=2,
        random_state=RANDOM_SEED,
        n_jobs=-1,
    )
    random_forest.fit(X_train, y_train)
    joblib.dump(random_forest, MODELS_DIR / "rf.pkl")

    from xgboost import XGBRegressor

    tuning_results: List[Dict[str, object]] = []
    best_parameters: Dict[str, object] | None = None
    best_rounds = 0
    best_validation_rmse = float("inf")

    for candidate in XGBOOST_CANDIDATES:
        candidate_model = XGBRegressor(
            n_estimators=1200,
            learning_rate=candidate["learning_rate"],
            max_depth=candidate["max_depth"],
            min_child_weight=candidate["min_child_weight"],
            subsample=0.85,
            colsample_bytree=0.85,
            objective="reg:squarederror",
            eval_metric="rmse",
            early_stopping_rounds=30,
            tree_method="hist",
            random_state=RANDOM_SEED,
            n_jobs=-1,
        )
        candidate_model.fit(
            X_train,
            y_train,
            eval_set=[(X_validation, y_validation)],
            verbose=False,
        )
        validation_predictions = candidate_model.predict(X_validation)
        validation_metrics = calculate_metrics(y_validation, validation_predictions)
        candidate_result: Dict[str, object] = {
            "parameters": candidate,
            "best_iteration": int(candidate_model.best_iteration),
            "validation_metrics": validation_metrics,
        }
        tuning_results.append(candidate_result)
        print(
            f"XGBoost validation RMSE {validation_metrics['RMSE']:.4f} "
            f"with {candidate} at iteration {candidate_model.best_iteration}."
        )

        if validation_metrics["RMSE"] < best_validation_rmse:
            best_validation_rmse = validation_metrics["RMSE"]
            best_parameters = dict(candidate)
            best_rounds = int(candidate_model.best_iteration) + 1

    if best_parameters is None or best_rounds < 1:
        raise RuntimeError("XGBoost tuning did not produce a valid candidate.")

    # Once parameters and boosting rounds are selected, use both development
    # partitions for the final fit. The held-out test partition stays untouched.
    final_x = pd.concat([X_train, X_validation])
    final_y = pd.concat([y_train, y_validation])
    xgboost_model = XGBRegressor(
        n_estimators=best_rounds,
        subsample=0.85,
        colsample_bytree=0.85,
        objective="reg:squarederror",
        eval_metric="rmse",
        tree_method="hist",
        random_state=RANDOM_SEED,
        n_jobs=-1,
        **best_parameters,
    )
    xgboost_model.fit(final_x, final_y, verbose=False)
    joblib.dump(xgboost_model, MODELS_DIR / "xgb.pkl")
    OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
    (OUTPUTS_DIR / "xgb_tuning.json").write_text(
        json.dumps(
            {
                "selection_metric": "validation_RMSE",
                "selected_parameters": best_parameters,
                "selected_estimators": best_rounds,
                "candidates": tuning_results,
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    # A 24-row shift of the next-hour target gives yesterday's same-hour
    # consumption without using any future value from the test partition.
    baseline = y.shift(24).iloc[validation_end:].to_numpy()
    if not np.isfinite(baseline).all():
        raise ValueError("Naive baseline contains missing values in the test partition.")

    test_predictions = {
        "naive_baseline": baseline,
        "random_forest": random_forest.predict(X_test),
        "xgboost": xgboost_model.predict(X_test),
    }
    save_test_predictions(
        y_test.to_numpy(),
        test_predictions,
        y_test.index,
        merge_existing=False,
    )
    metrics = evaluate_saved_predictions()
    print(f"Trained through {data.index[train_end - 1]}.")
    print(f"Validated through {data.index[validation_end - 1]}.")
    print(f"Selected XGBoost parameters: {best_parameters}")
    print(f"Selected XGBoost estimators: {best_rounds}")
    print(f"Test rows: {len(y_test)}")
    print(f"Test metrics: {metrics}")
    return test_predictions


if __name__ == "__main__":
    try:
        train_tree_models()
    except (FileNotFoundError, ValueError, ImportError) as exc:
        print(f"Tree-model training stopped: {exc}")
