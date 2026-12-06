"""CSV ingestion and retrieval for account-owned energy readings."""

import csv
import io
import math
from datetime import datetime, timezone
from typing import BinaryIO

import pandas as pd
from sqlalchemy import select

from backend.database import create_session
from backend.models import EnergyReading
from ml.config import TARGET_COLUMN


_TIMESTAMP_HEADERS = {"timestamp", "datetime", "date_time", "time_stamp"}
_DATE_HEADERS = {"date", "reading_date"}
_TIME_HEADERS = {"time", "reading_time"}
_POWER_HEADERS = {"usage_kw", "power_kw", "active_power_kw", "global_active_power"}
_MAX_IMPORT_ROWS = 50_000
_LOOKUP_BATCH_SIZE = 400


def _parse_timestamp(value: str) -> datetime:
    normalized = value.strip().replace("Z", "+00:00")
    try:
        timestamp = datetime.fromisoformat(normalized)
    except ValueError:
        timestamp = None
        for date_format in ("%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%Y/%m/%d %H:%M:%S"):
            try:
                timestamp = datetime.strptime(normalized, date_format)
                break
            except ValueError:
                continue
        if timestamp is None:
            raise ValueError(f"Unrecognized timestamp '{value}'. Use ISO timestamps or separate Date and Time columns.")

    if timestamp.tzinfo:
        timestamp = timestamp.astimezone(timezone.utc).replace(tzinfo=None)
    return timestamp


def _normalized_headers(headers: list[str | None]) -> dict[str, str]:
    mapping = {}
    for header in headers:
        if not header:
            continue
        normalized = "_".join(header.strip().lower().replace("-", " ").split())
        if normalized in mapping:
            raise ValueError(f"CSV has duplicate '{normalized}' columns.")
        mapping[normalized] = header
    return mapping


def _read_csv(file_stream: BinaryIO) -> list[tuple[datetime, float]]:
    try:
        text = file_stream.read().decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ValueError("CSV must use UTF-8 encoding.") from error
    if not text.strip():
        raise ValueError("CSV file is empty.")

    try:
        delimiter = csv.Sniffer().sniff(text[:4096], delimiters=",;\t").delimiter
    except csv.Error:
        delimiter = ","
    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
    if not reader.fieldnames:
        raise ValueError("CSV must include a header row.")
    headers = _normalized_headers(reader.fieldnames)

    timestamp_header = next((name for name in _TIMESTAMP_HEADERS if name in headers), None)
    date_header = next((name for name in _DATE_HEADERS if name in headers), None)
    time_header = next((name for name in _TIME_HEADERS if name in headers), None)
    power_header = next((name for name in _POWER_HEADERS if name in headers), None)
    if not power_header or not (timestamp_header or (date_header and time_header)):
        raise ValueError(
            "CSV needs timestamp and usage_kw columns, or separate Date and Time columns plus "
            "Global_active_power. Power values must be in kW."
        )

    readings = []
    seen_timestamps = set()
    for row_number, row in enumerate(reader, start=2):
        if not any((value or "").strip() for value in row.values()):
            continue
        if row_number > _MAX_IMPORT_ROWS + 1:
            raise ValueError(f"CSV may contain at most {_MAX_IMPORT_ROWS:,} readings.")
        try:
            if timestamp_header:
                raw_timestamp = row.get(headers[timestamp_header], "")
            else:
                raw_timestamp = (
                    f"{row.get(headers[date_header], '').strip()} "
                    f"{row.get(headers[time_header], '').strip()}"
                )
            timestamp = _parse_timestamp(raw_timestamp)
            raw_power = row.get(headers[power_header], "")
            power_kw = float(raw_power.strip())
        except (AttributeError, TypeError, ValueError) as error:
            raise ValueError(f"Invalid timestamp or power value on CSV row {row_number}.") from error

        if not math.isfinite(power_kw) or power_kw < 0 or power_kw > 1000:
            raise ValueError(f"Power on CSV row {row_number} must be a finite value between 0 and 1000 kW.")
        if timestamp in seen_timestamps:
            raise ValueError(f"CSV contains a duplicate timestamp on row {row_number}.")
        seen_timestamps.add(timestamp)
        readings.append((timestamp, power_kw))

    if not readings:
        raise ValueError("CSV contains no energy readings.")
    return readings


def import_readings(user_id: int, file_stream: BinaryIO) -> dict:
    readings = _read_csv(file_stream)
    timestamps = [timestamp for timestamp, _ in readings]
    inserted = 0
    updated = 0

    with create_session() as session:
        with session.begin():
            existing_by_timestamp = {}
            for offset in range(0, len(timestamps), _LOOKUP_BATCH_SIZE):
                batch = timestamps[offset:offset + _LOOKUP_BATCH_SIZE]
                existing = session.scalars(
                    select(EnergyReading).where(
                        EnergyReading.user_id == user_id,
                        EnergyReading.timestamp.in_(batch),
                    ),
                ).all()
                existing_by_timestamp.update({record.timestamp: record for record in existing})

            for timestamp, power_kw in readings:
                record = existing_by_timestamp.get(timestamp)
                if record:
                    record.power_kw = power_kw
                    updated += 1
                else:
                    session.add(EnergyReading(
                        user_id=user_id,
                        timestamp=timestamp,
                        power_kw=power_kw,
                    ))
                    inserted += 1

    return {
        "source": "csv_import",
        "inserted": inserted,
        "updated": updated,
        "total": len(readings),
        "firstTimestamp": min(timestamps).isoformat(),
        "lastTimestamp": max(timestamps).isoformat(),
        "unit": "kW",
    }


def get_readings_frame(user_id: int) -> pd.DataFrame | None:
    with create_session() as session:
        records = session.scalars(
            select(EnergyReading)
            .where(EnergyReading.user_id == user_id)
            .order_by(EnergyReading.timestamp),
        ).all()
        values = [(record.timestamp, record.power_kw) for record in records]

    if not values:
        return None
    series = pd.Series(
        [value for _, value in values],
        index=pd.DatetimeIndex([timestamp for timestamp, _ in values]),
        name=TARGET_COLUMN,
        dtype=float,
    )
    return series.resample("1h").mean().to_frame()


def get_readings_summary(user_id: int) -> dict:
    with create_session() as session:
        records = session.scalars(
            select(EnergyReading)
            .where(EnergyReading.user_id == user_id)
            .order_by(EnergyReading.timestamp),
        ).all()
    return {
        "source": "csv_import" if records else "none",
        "count": len(records),
        "firstTimestamp": records[0].timestamp.isoformat() if records else None,
        "lastTimestamp": records[-1].timestamp.isoformat() if records else None,
        "unit": "kW",
    }
