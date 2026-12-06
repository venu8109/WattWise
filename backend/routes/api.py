"""HTTP routes for the Watt-Wise frontend API."""

from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from sqlalchemy.exc import SQLAlchemyError

from backend.services.model_service import (
    ModelUnavailableError,
    get_model_explanation,
    get_model_forecast,
)
from backend.services.readings_service import get_readings_summary, import_readings
from backend.services.api_service import (
    get_consumption_data,
    get_data_overview,
    get_model_comparison,
    optimize_recommendations,
)


api_blueprint = Blueprint("api", __name__, url_prefix="/api")


@api_blueprint.get("/health")
def health():
    return jsonify({"status": "ok"})


@api_blueprint.post("/predict")
@jwt_required()
def prediction():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": {"code": "invalid_request", "message": "A JSON object is required."}}), 400
    model_name = payload.get("model", "xgb")
    horizon = payload.get("horizon", "24h")
    granularity = payload.get("granularity", "hourly")
    if not all(isinstance(value, str) for value in (model_name, horizon, granularity)):
        return jsonify({
            "error": {
                "code": "invalid_request",
                "message": "model, horizon, and granularity must be strings.",
            },
        }), 400
    try:
        return jsonify(get_model_forecast(
            model_name,
            horizon,
            granularity,
        ))
    except ValueError as error:
        return jsonify({"error": {"code": "invalid_request", "message": str(error)}}), 400
    except (ModelUnavailableError, FileNotFoundError, ImportError) as error:
        current_app.logger.error("Prediction unavailable: %s", error)
        return jsonify({"error": {"code": "model_unavailable", "message": str(error)}}), 503


@api_blueprint.post("/explain")
@jwt_required()
def explanation():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": {"code": "invalid_request", "message": "A JSON object is required."}}), 400
    model_name = payload.get("model", "xgb")
    sample_name = payload.get("sample", "evening")
    if not isinstance(model_name, str) or not isinstance(sample_name, str):
        return jsonify({
            "error": {
                "code": "invalid_request",
                "message": "model and sample must be strings.",
            },
        }), 400
    if model_name != "xgb":
        return jsonify({
            "error": {
                "code": "invalid_request",
                "message": "SHAP explanations are currently available for XGBoost only.",
            },
        }), 400
    try:
        return jsonify(get_model_explanation(sample_name))
    except ValueError as error:
        return jsonify({"error": {"code": "invalid_request", "message": str(error)}}), 400
    except (ModelUnavailableError, FileNotFoundError, ImportError) as error:
        current_app.logger.error("Explanation unavailable: %s", error)
        return jsonify({"error": {"code": "model_unavailable", "message": str(error)}}), 503


@api_blueprint.get("/consumption")
@jwt_required()
def consumption():
    try:
        user_id = int(get_jwt_identity())
        return jsonify(get_consumption_data(request.args.get("range", "24h"), user_id=user_id))
    except ValueError as error:
        return jsonify({"error": {"code": "invalid_range", "message": str(error)}}), 400
    except FileNotFoundError as error:
        current_app.logger.error("Consumption data unavailable: %s", error)
        return jsonify({"error": {"code": "data_unavailable", "message": str(error)}}), 503


@api_blueprint.get("/data/overview")
@jwt_required()
def data_overview():
    try:
        return jsonify(get_data_overview())
    except (FileNotFoundError, ValueError, KeyError) as error:
        current_app.logger.error("Dataset overview unavailable: %s", error)
        return jsonify({"error": {"code": "overview_unavailable", "message": str(error)}}), 503


@api_blueprint.get("/models/compare")
@jwt_required()
def model_comparison():
    try:
        return jsonify(get_model_comparison())
    except (FileNotFoundError, ValueError, KeyError) as error:
        current_app.logger.error("Model comparison unavailable: %s", error)
        return jsonify({"error": {"code": "metrics_unavailable", "message": str(error)}}), 503


@api_blueprint.post("/recommendations/optimize")
@jwt_required()
def recommendations():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({
            "error": {
                "code": "invalid_request",
                "message": "A JSON object is required.",
            },
        }), 400
    comfort_level = payload.get("comfort_level", "Balanced")
    if not isinstance(comfort_level, str):
        return jsonify({
            "error": {
                "code": "invalid_request",
                "message": "comfort_level must be a string.",
            },
        }), 400
    try:
        return jsonify(optimize_recommendations(comfort_level))
    except ValueError as error:
        return jsonify({"error": {"code": "invalid_request", "message": str(error)}}), 400


@api_blueprint.post("/readings/import")
@jwt_required()
def readings_import():
    uploaded_file = request.files.get("file")
    if not uploaded_file or not uploaded_file.filename:
        return jsonify({"error": {"code": "missing_file", "message": "Choose a CSV file to import."}}), 400
    if not uploaded_file.filename.lower().endswith(".csv"):
        return jsonify({"error": {"code": "invalid_file_type", "message": "Only CSV files can be imported."}}), 400
    try:
        user_id = int(get_jwt_identity())
        result = import_readings(user_id, uploaded_file.stream)
        return jsonify(result)
    except ValueError as error:
        return jsonify({"error": {"code": "invalid_csv", "message": str(error)}}), 400
    except SQLAlchemyError as error:
        current_app.logger.exception("Could not save imported readings: %s", error)
        return jsonify({"error": {"code": "database_unavailable", "message": "Readings could not be saved. Try again later."}}), 503


@api_blueprint.get("/readings/summary")
@jwt_required()
def readings_summary():
    try:
        user_id = int(get_jwt_identity())
        return jsonify(get_readings_summary(user_id))
    except SQLAlchemyError as error:
        current_app.logger.exception("Could not read imported readings: %s", error)
        return jsonify({"error": {"code": "database_unavailable", "message": "Imported readings could not be loaded."}}), 503
