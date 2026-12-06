"""Train a 24-hour-window LSTM for next-hour household demand forecasting.

For Google Colab, upload or clone this project, install requirements.txt, put
hourly.csv in data/processed/, enable a GPU runtime, and run:
    !python -m ml.train_lstm
TensorFlow automatically uses a visible GPU and falls back to CPU otherwise.
"""

from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.preprocessing import StandardScaler

from ml.config import MODELS_DIR, RANDOM_SEED, TARGET_COLUMN
from ml.evaluate import (
    chronological_split,
    evaluate_saved_predictions,
    save_test_predictions,
)
from ml.features import load_processed_features


WINDOW_SIZE = 24
BATCH_SIZE = 256


def _make_window_sequence(
    features: np.ndarray,
    target: np.ndarray,
    start_index: int,
    end_index: int,
    window_size: int,
    batch_size: int,
    keras: Any,
) -> Any:
    """
    Create a memory-efficient Keras sequence of sliding input windows.

    Args:
        features: Scaled rows of model input features.
        target: Scaled target values aligned to feature rows.
        start_index: Inclusive target-row index for this partition.
        end_index: Exclusive target-row index for this partition.
        window_size: Number of consecutive hourly feature rows per sample.
        batch_size: Number of windows assembled per batch.
        keras: TensorFlow Keras module, passed in to keep imports lazy.

    Returns:
        A Keras Sequence yielding batches without materializing every window.
    """
    class WindowSequence(keras.utils.Sequence):
        """Assemble windows on demand to keep the 4-year dataset practical."""

        def __len__(self) -> int:
            return int(np.ceil((end_index - start_index) / batch_size))

        def __getitem__(self, batch_index: int) -> tuple[np.ndarray, np.ndarray]:
            first = start_index + batch_index * batch_size
            last = min(first + batch_size, end_index)
            target_indices = np.arange(first, last)
            x_batch = np.stack(
                [
                    features[index - window_size + 1 : index + 1]
                    for index in target_indices
                ]
            ).astype(np.float32, copy=False)
            y_batch = target[target_indices].astype(np.float32, copy=False)
            return x_batch, y_batch

        def on_epoch_end(self) -> None:
            """Keep chronological ordering, as each sample is a forecast step."""

    return WindowSequence()


def train_lstm(data_path: Path | None = None) -> np.ndarray:
    """
    Fit and save the LSTM using a strictly time-ordered 70/15/15 split.

    Args:
        data_path: Optional processed hourly CSV path.

    Returns:
        Test-set predictions in kW.
    """
    import tensorflow as tf

    tf.keras.utils.set_random_seed(RANDOM_SEED)
    data = load_processed_features(data_path)
    if len(data) <= WINDOW_SIZE + 3:
        raise ValueError("Not enough feature rows to create LSTM input windows.")

    train_end, validation_end = chronological_split(len(data))
    X = data.drop(columns=[TARGET_COLUMN]).astype(float)
    y = data[TARGET_COLUMN].astype(float).to_numpy().reshape(-1, 1)

    # Fit scalers only on the training partition to prevent future data leakage.
    feature_scaler = StandardScaler().fit(X.iloc[:train_end])
    target_scaler = StandardScaler().fit(y[:train_end])
    scaled_features = feature_scaler.transform(X).astype(np.float32)
    scaled_target = target_scaler.transform(y).astype(np.float32).reshape(-1)

    train_sequence = _make_window_sequence(
        scaled_features,
        scaled_target,
        WINDOW_SIZE - 1,
        train_end,
        WINDOW_SIZE,
        BATCH_SIZE,
        tf.keras,
    )
    validation_sequence = _make_window_sequence(
        scaled_features,
        scaled_target,
        train_end,
        validation_end,
        WINDOW_SIZE,
        BATCH_SIZE,
        tf.keras,
    )
    test_sequence = _make_window_sequence(
        scaled_features,
        scaled_target,
        validation_end,
        len(data),
        WINDOW_SIZE,
        BATCH_SIZE,
        tf.keras,
    )

    model = tf.keras.Sequential(
        [
            tf.keras.layers.Input(shape=(WINDOW_SIZE, X.shape[1])),
            tf.keras.layers.LSTM(64, return_sequences=True),
            tf.keras.layers.Dropout(0.2),
            tf.keras.layers.LSTM(32),
            tf.keras.layers.Dense(16, activation="relu"),
            tf.keras.layers.Dense(1),
        ]
    )
    model.compile(optimizer="adam", loss="mse", metrics=["mae"])

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    callbacks = [
        tf.keras.callbacks.EarlyStopping(
            monitor="val_loss",
            patience=8,
            restore_best_weights=True,
        ),
        tf.keras.callbacks.ModelCheckpoint(
            filepath=MODELS_DIR / "lstm.keras",
            monitor="val_loss",
            save_best_only=True,
        ),
    ]
    model.fit(
        train_sequence,
        validation_data=validation_sequence,
        epochs=60,
        callbacks=callbacks,
        verbose=1,
    )

    actual_test = y[validation_end:].reshape(-1)
    scaled_predictions = model.predict(test_sequence, verbose=0).reshape(-1, 1)
    predictions = target_scaler.inverse_transform(scaled_predictions).reshape(-1)
    joblib.dump(
        {
            "feature_scaler": feature_scaler,
            "target_scaler": target_scaler,
            "feature_columns": list(X.columns),
            "window_size": WINDOW_SIZE,
        },
        MODELS_DIR / "scaler.pkl",
    )
    save_test_predictions(
        actual_test,
        {"lstm": predictions},
        data.index[validation_end:],
        merge_existing=True,
    )
    metrics = evaluate_saved_predictions()
    print(f"Test rows: {len(actual_test)}")
    print(f"Test metrics: {metrics['lstm']}")
    return predictions


if __name__ == "__main__":
    try:
        train_lstm()
    except (FileNotFoundError, ValueError, ImportError) as exc:
        print(f"LSTM training stopped: {exc}")
