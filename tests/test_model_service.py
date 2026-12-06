import pytest
import pandas as pd

from backend.services.model_service import _daily_forecasts, get_model_forecast


def test_daily_forecasts_group_consecutive_24_hour_periods():
    start = pd.Timestamp("2010-11-26 22:00")
    forecasts = [
        {
            "timestamp": start + pd.Timedelta(hours=offset),
            "prediction": float(offset),
            "lower": float(offset - 1),
            "upper": float(offset + 1),
        }
        for offset in range(168)
    ]

    daily = _daily_forecasts(forecasts)

    assert len(daily) == 7
    assert daily[0]["prediction"] == 11.5
    assert daily[-1]["prediction"] == 155.5


def test_prediction_rejects_unsupported_horizon_before_loading_models():
    with pytest.raises(ValueError, match="Horizon"):
        get_model_forecast("xgb", "2d")
