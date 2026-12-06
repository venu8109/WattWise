"""Flask application factory and local development entry point."""

import os
import secrets
from datetime import timedelta

from flask import Flask, jsonify
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from sqlalchemy.exc import SQLAlchemyError
from werkzeug.exceptions import RequestEntityTooLarge

from backend.routes.api import api_blueprint
from backend.routes.auth import auth_blueprint
from backend.database import initialize_database
from backend.services.email_service import send_verification_email


def create_app(test_config: dict | None = None) -> Flask:
    app = Flask(__name__)
    app.config.update(
        JWT_SECRET_KEY=os.environ.get("WATTWISE_JWT_SECRET") or secrets.token_urlsafe(32),
        JWT_ACCESS_TOKEN_EXPIRES=timedelta(hours=12),
        MAX_CONTENT_LENGTH=10 * 1024 * 1024,
    )
    if test_config:
        app.config.update(test_config)

    origins = [
        origin.strip()
        for origin in os.environ.get(
            "WATTWISE_CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
        ).split(",")
        if origin.strip()
    ]
    CORS(app, resources={r"/api/*": {"origins": origins}})
    jwt = JWTManager(app)
    app.extensions["wattwise_email_sender"] = send_verification_email

    @jwt.unauthorized_loader
    def missing_token(_: str):
        return jsonify({"error": {"code": "authentication_required", "message": "Sign in to continue."}}), 401

    @jwt.invalid_token_loader
    def invalid_token(_: str):
        return jsonify({"error": {"code": "invalid_token", "message": "Your session is invalid. Sign in again."}}), 401

    @jwt.expired_token_loader
    def expired_token(*_: dict):
        return jsonify({"error": {"code": "expired_token", "message": "Your session expired. Sign in again."}}), 401

    @app.errorhandler(RequestEntityTooLarge)
    def upload_too_large(_: RequestEntityTooLarge):
        return jsonify({"error": {"code": "upload_too_large", "message": "CSV files must be 10 MB or smaller."}}), 413

    @app.errorhandler(SQLAlchemyError)
    def database_error(error: SQLAlchemyError):
        app.logger.exception("Database request failed: %s", error)
        return jsonify({"error": {"code": "database_unavailable", "message": "The database request could not be completed."}}), 503

    initialize_database(app)
    app.register_blueprint(api_blueprint)
    app.register_blueprint(auth_blueprint)
    return app


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    create_app().run(host="localhost", port=port, debug=False)
