"""Shared paths, constants, and energy tariff configuration for Watt-Wise."""

from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]
RAW_DATA_PATH = PROJECT_ROOT / "data" / "raw" / "household_power_consumption.txt"
PROCESSED_DATA_PATH = PROJECT_ROOT / "data" / "processed" / "hourly.csv"
PROCESSED_DATA_V2_PATH = PROJECT_ROOT / "data" / "processed" / "hourly_v2.csv"
MODELS_DIR = PROJECT_ROOT / "models"
OUTPUTS_DIR = PROJECT_ROOT / "outputs"
V2_OUTPUTS_DIR = OUTPUTS_DIR / "v2"

RANDOM_SEED = 42
TARGET_COLUMN = "Global_active_power"
MAX_INTERPOLATION_GAP_HOURS = 3

# Typical Indian time-of-use tariff values in INR/kWh.
TARIFF = {
    "off_peak": 5.5,
    "normal": 7.5,
    "peak": 10.5,
}

# Peak rates apply during these hours (24-hour format).
PEAK_HOURS = {18, 19, 20, 21}
OFF_PEAK_HOURS = set(range(0, 6))

