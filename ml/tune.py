"""Time-series cross-validation and Optuna tuning for v2 tree models."""

import argparse
import json
import platform
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Tuple

import numpy as np
import optuna
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import TimeSeriesSplit

from ml.config import MODELS_DIR, RANDOM_SEED, TARGET_COLUMN, V2_OUTPUTS_DIR
from ml.evaluate import chronological_split
from ml.features import load_processed_features


DEFAULT_TRIALS = 20
FOLDS = 5


def _suggest_parameters(trial: optuna.Trial, model_name: str) -> Dict[str, object]:
    """Define reproducible search spaces for supported tree models."""
    target_transform = trial.suggest_categorical("target_transform", ["raw", "log1p"])
    if model_name == "random_forest":
        parameters: Dict[str, object] = {
            "n_estimators": trial.suggest_int("n_estimators", 150, 500, step=50),
            "max_depth": trial.suggest_categorical("max_depth", [None, 12, 20, 32]),
            "min_samples_leaf": trial.suggest_int("min_samples_leaf", 1, 8),
            "max_features": trial.suggest_categorical(
                "max_features", ["sqrt", 0.6, 0.8, 1.0]
            ),
        }
    elif model_name == "xgboost":
        parameters = {
            "n_estimators": trial.suggest_int("n_estimators", 300, 1200, step=100),
            "learning_rate": trial.suggest_float("learning_rate", 0.01, 0.15, log=True),
            "max_depth": trial.suggest_int("max_depth", 3, 10),
            "min_child_weight": trial.suggest_float(
                "min_child_weight", 1.0, 12.0, log=True
            ),
            "subsample": trial.suggest_float("subsample", 0.6, 1.0),
            "colsample_bytree": trial.suggest_float("colsample_bytree", 0.6, 1.0),
            "reg_alpha": trial.suggest_float("reg_alpha", 1e-8, 10.0, log=True),
            "reg_lambda": trial.suggest_float("reg_lambda", 1e-3, 20.0, log=True),
            "gamma": trial.suggest_float("gamma", 1e-8, 5.0, log=True),
        }
    elif model_name == "lightgbm":
        parameters = {
            "n_estimators": trial.suggest_int("n_estimators", 300, 1200, step=100),
            "learning_rate": trial.suggest_float("learning_rate", 0.01, 0.15, log=True),
            "max_depth": trial.suggest_int("max_depth", 3, 12),
            "num_leaves": trial.suggest_int("num_leaves", 15, 63),
            "min_child_samples": trial.suggest_int("min_child_samples", 10, 80),
            "subsample": trial.suggest_float("subsample", 0.6, 1.0),
            "colsample_bytree": trial.suggest_float("colsample_bytree", 0.6, 1.0),
            "reg_alpha": trial.suggest_float("reg_alpha", 1e-8, 10.0, log=True),
            "reg_lambda": trial.suggest_float("reg_lambda", 1e-3, 20.0, log=True),
        }
    else:
        raise ValueError(f"Unknown model: {model_name}")
    parameters["target_transform"] = target_transform
    return parameters


def _make_model(
    model_name: str,
    parameters: Dict[str, object],
    seed: int,
):
    """Create one tree estimator with fixed seed and conservative threading."""
    if model_name == "random_forest":
        model_parameters = dict(parameters)
        model_parameters.pop("target_transform", None)
        return RandomForestRegressor(
            **model_parameters,
            random_state=seed,
            n_jobs=-1,
        )

    if model_name == "xgboost":
        from xgboost import XGBRegressor

        model_parameters = dict(parameters)
        model_parameters.pop("target_transform", None)
        return XGBRegressor(
            **model_parameters,
            objective="reg:squarederror",
            eval_metric="rmse",
            early_stopping_rounds=30,
            tree_method="hist",
            random_state=seed,
            n_jobs=-1,
        )

    from lightgbm import LGBMRegressor

    model_parameters = dict(parameters)
    model_parameters.pop("target_transform", None)
    return LGBMRegressor(
        **model_parameters,
        objective="regression",
        random_state=seed,
        n_jobs=-1,
        verbosity=-1,
    )


def _fit_and_predict(
    model_name: str,
    parameters: Dict[str, object],
    x_train: pd.DataFrame,
    y_train: pd.Series,
    x_score: pd.DataFrame,
    seed: int,
) -> np.ndarray:
    """Fit on an earlier time slice and predict a later slice."""
    use_log_target = parameters["target_transform"] == "log1p"
    train_target = np.log1p(y_train) if use_log_target else y_train
    model = _make_model(model_name, parameters, seed)

    if model_name in {"xgboost", "lightgbm"} and len(x_train) >= 20:
        early_stop_start = max(1, int(len(x_train) * 0.9))
        fit_x = x_train.iloc[:early_stop_start]
        fit_y = train_target.iloc[:early_stop_start]
        early_x = x_train.iloc[early_stop_start:]
        early_y = train_target.iloc[early_stop_start:]
        if model_name == "xgboost":
            model.fit(fit_x, fit_y, eval_set=[(early_x, early_y)], verbose=False)
        else:
            from lightgbm import early_stopping

            model.fit(
                fit_x,
                fit_y,
                eval_set=[(early_x, early_y)],
                callbacks=[early_stopping(30, verbose=False)],
            )
    else:
        model.fit(x_train, train_target)

    prediction = np.asarray(model.predict(x_score), dtype=float)
    if use_log_target:
        prediction = np.expm1(prediction)
    return np.maximum(prediction, 0.0)


def _trial_history(study: optuna.Study) -> list[Dict[str, object]]:
    """Convert trial results into JSON-safe summaries."""
    return [
        {
            "number": trial.number,
            "value": trial.value,
            "params": trial.params,
            "state": trial.state.name,
        }
        for trial in study.trials
    ]


def tune_models(trials: int = DEFAULT_TRIALS, data_path: Path | None = None) -> Dict[str, object]:
    """
    Tune RF, XGBoost and LightGBM on the development period only.

    Args:
        trials: Equal Optuna trial count for every model.
        data_path: Optional v2 processed hourly CSV.

    Returns:
        Best parameters and validation-CV RMSE by model.
    """
    if trials < 1:
        raise ValueError("At least one tuning trial is required.")

    data = load_processed_features(data_path)
    train_end, validation_end = chronological_split(len(data))
    development = data.iloc[:validation_end]
    x_development = development.drop(columns=[TARGET_COLUMN])
    y_development = development[TARGET_COLUMN].astype(float)
    splitter = TimeSeriesSplit(n_splits=FOLDS)
    folds: Tuple[Tuple[np.ndarray, np.ndarray], ...] = tuple(
        (train_indices, validation_indices)
        for train_indices, validation_indices in splitter.split(x_development)
    )
    if len(folds) != FOLDS:
        raise RuntimeError(f"Expected {FOLDS} time-series folds.")

    V2_OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    all_results: Dict[str, object] = {}
    for model_name in ("random_forest", "xgboost", "lightgbm"):
        sampler = optuna.samplers.TPESampler(seed=RANDOM_SEED)
        study = optuna.create_study(
            direction="minimize",
            sampler=sampler,
            study_name=f"wattwise_v2_{model_name}",
        )

        def objective(trial: optuna.Trial) -> float:
            parameters = _suggest_parameters(trial, model_name)
            fold_rmse = []
            for fold_number, (train_indices, validation_indices) in enumerate(folds):
                prediction = _fit_and_predict(
                    model_name,
                    parameters,
                    x_development.iloc[train_indices],
                    y_development.iloc[train_indices],
                    x_development.iloc[validation_indices],
                    RANDOM_SEED + fold_number,
                )
                actual = y_development.iloc[validation_indices].to_numpy(dtype=float)
                fold_rmse.append(float(np.sqrt(np.mean((actual - prediction) ** 2))))
            trial.set_user_attr("fold_rmse", fold_rmse)
            return float(np.mean(fold_rmse))

        study.optimize(objective, n_trials=trials, show_progress_bar=False)
        best_params = dict(study.best_params)
        model_result = {
            "best_cv_rmse": float(study.best_value),
            "best_params": best_params,
            "best_trial": int(study.best_trial.number),
            "folds": FOLDS,
            "trial_count": len(study.trials),
        }
        all_results[model_name] = model_result
        study_path = V2_OUTPUTS_DIR / f"optuna_{model_name}.json"
        study_path.write_text(
            json.dumps(
                {
                    "model": model_name,
                    "selection_metric": "mean five-fold expanding-window RMSE",
                    "best": model_result,
                    "trials": _trial_history(study),
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        print(
            f"{model_name}: best mean CV RMSE={study.best_value:.5f}; "
            f"parameters={best_params}"
        )

    params_path = MODELS_DIR / "best_params.json"
    params_path.write_text(json.dumps(all_results, indent=2), encoding="utf-8")
    try:
        import lightgbm
        import optuna as optuna_package
        import tensorflow as tf
        import xgboost
    except ImportError:
        lightgbm = optuna_package = tf = xgboost = None

    run_log = {
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "seed": RANDOM_SEED,
        "model_seeds": [RANDOM_SEED + fold for fold in range(FOLDS)],
        "tuning": {
            "trials_per_model": trials,
            "validation_scheme": "5-fold expanding TimeSeriesSplit",
            "selection_data": "first 85% (train plus validation)",
            "test_used_for_tuning": False,
            "target_options": ["raw", "log1p"],
        },
        "data": {
            "clean_rows": int(len(data)),
            "train_rows": int(train_end),
            "validation_rows": int(validation_end - train_end),
            "test_rows": int(len(data) - validation_end),
            "feature_columns": list(x_development.columns),
        },
        "versions": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "pandas": pd.__version__,
            "scikit_learn": sklearn.__version__,
            "optuna": optuna.__version__ if optuna_package else None,
            "xgboost": xgboost.__version__ if xgboost else None,
            "lightgbm": lightgbm.__version__ if lightgbm else None,
            "tensorflow": tf.__version__ if tf else None,
        },
        "results": all_results,
    }
    (V2_OUTPUTS_DIR / "run_log.json").write_text(
        json.dumps(run_log, indent=2), encoding="utf-8"
    )
    return all_results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--trials", type=int, default=DEFAULT_TRIALS)
    parser.add_argument("--data", type=Path, default=None)
    arguments = parser.parse_args()
    try:
        tune_models(arguments.trials, arguments.data)
    except (FileNotFoundError, ValueError, ImportError) as exc:
        raise SystemExit(f"Tuning stopped: {exc}") from exc
