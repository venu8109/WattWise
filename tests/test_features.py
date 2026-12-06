import numpy as np
import pandas as pd

from ml.config import TARGET_COLUMN
from ml.features import build_features


def test_inference_features_match_labeled_features_and_include_next_hour():
    index = pd.date_range("2025-01-01", periods=200, freq="h")
    hourly = pd.DataFrame(
        {TARGET_COLUMN: np.linspace(0.5, 2.0, len(index))},
        index=index,
    )
    groups = ("calendar", "target_lags", "rolling_stats")

    labeled = build_features(hourly, feature_groups=groups)
    inference = build_features(hourly, feature_groups=groups, include_target=False)

    assert TARGET_COLUMN not in inference.columns
    assert list(labeled.columns[:-1]) == list(inference.columns)
    pd.testing.assert_frame_equal(
        labeled.drop(columns=[TARGET_COLUMN]),
        inference.loc[labeled.index],
    )
    assert inference.index[-1] == index[-1] + pd.Timedelta(hours=1)
