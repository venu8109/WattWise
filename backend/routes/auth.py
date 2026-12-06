"""Account registration and JWT authentication routes."""

import re
import secrets
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import create_access_token, get_jwt_identity, jwt_required
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from backend.database import create_session
from backend.models import User
from backend.services.email_service import (
    EmailDeliveryError,
    gmail_smtp_configured,
    send_verification_email,
)


auth_blueprint = Blueprint("auth", __name__, url_prefix="/api/auth")
_EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
_VERIFICATION_LIFETIME = timedelta(minutes=10)
_RESEND_COOLDOWN = timedelta(seconds=60)
_MAX_VERIFICATION_ATTEMPTS = 5


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _profile(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "display_name": user.display_name,
    }


def _auth_response(user: User):
    return jsonify({
        "access_token": create_access_token(
            identity=str(user.id),
            additional_claims={"email": user.email, "display_name": user.display_name},
        ),
        "user": _profile(user),
    })


def _email_sender_is_configured() -> bool:
    sender = current_app.extensions["wattwise_email_sender"]
    return sender is not send_verification_email or gmail_smtp_configured()


def _verification_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def _set_verification_code(user: User, code: str, now: datetime) -> None:
    user.verification_code_hash = generate_password_hash(code)
    user.verification_expires_at = now + _VERIFICATION_LIFETIME
    user.verification_sent_at = now
    user.verification_attempts = 0


def _deliver_verification_code(user: User, code: str):
    try:
        current_app.extensions["wattwise_email_sender"](user.email, code)
    except EmailDeliveryError as error:
        current_app.logger.error("Watt-Wise verification email delivery failed: %s", error)
        return jsonify({
            "error": {
                "code": "email_delivery_failed",
                "message": "Your account is pending verification, but the code could not be emailed. Try resending it.",
            },
        }), 503
    return None


def _verification_required_response(email: str):
    return jsonify({
        "status": "verification_required",
        "email": email,
        "message": "Enter the six-digit code sent to your email address.",
    }), 202


@auth_blueprint.post("/register")
def register():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": {"code": "invalid_request", "message": "A JSON object is required."}}), 400

    display_name = payload.get("display_name")
    email = payload.get("email")
    password = payload.get("password")
    if not all(isinstance(value, str) for value in (display_name, email, password)):
        return jsonify({"error": {"code": "invalid_request", "message": "Name, email, and password are required."}}), 400

    display_name = display_name.strip()
    email = email.strip().lower()
    if not 2 <= len(display_name) <= 80:
        return jsonify({"error": {"code": "invalid_name", "message": "Name must be between 2 and 80 characters."}}), 400
    if len(email) > 320 or not _EMAIL_PATTERN.fullmatch(email):
        return jsonify({"error": {"code": "invalid_email", "message": "Enter a valid email address."}}), 400
    if not 8 <= len(password) <= 128:
        return jsonify({"error": {"code": "invalid_password", "message": "Password must be between 8 and 128 characters."}}), 400

    with create_session() as session:
        existing = session.scalar(select(User).where(User.email == email))
        if existing and existing.email_verified:
            return jsonify({"error": {"code": "account_exists", "message": "An account with that email already exists."}}), 409
        if existing and not check_password_hash(existing.password_hash, password):
            return jsonify({"error": {"code": "account_exists", "message": "An account with that email already exists."}}), 409
        if not _email_sender_is_configured():
            return jsonify({
                "error": {
                    "code": "email_not_configured",
                    "message": "Gmail verification is not configured on the server. Ask the administrator to configure it.",
                },
            }), 503

        now = _utcnow()
        if existing:
            if existing.verification_sent_at and now - existing.verification_sent_at < _RESEND_COOLDOWN:
                return _verification_required_response(email)
            user = existing
        else:
            user = User(
                email=email,
                display_name=display_name,
                password_hash=generate_password_hash(password),
            )
            session.add(user)

        code = _verification_code()
        _set_verification_code(user, code, now)
        try:
            session.commit()
        except IntegrityError:
            session.rollback()
            return jsonify({"error": {"code": "account_exists", "message": "An account with that email already exists."}}), 409
        session.refresh(user)
        delivery_error = _deliver_verification_code(user, code)
        if delivery_error:
            user.verification_sent_at = None
            session.commit()
            return delivery_error
        return _verification_required_response(email)


@auth_blueprint.post("/login")
def login():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": {"code": "invalid_request", "message": "A JSON object is required."}}), 400

    email = payload.get("email")
    password = payload.get("password")
    if not isinstance(email, str) or not isinstance(password, str):
        return jsonify({"error": {"code": "invalid_request", "message": "Email and password are required."}}), 400

    with create_session() as session:
        user = session.scalar(select(User).where(User.email == email.strip().lower()))
        if not user or not check_password_hash(user.password_hash, password):
            return jsonify({"error": {"code": "invalid_credentials", "message": "Email or password is incorrect."}}), 401
        if not user.email_verified:
            return jsonify({
                "error": {
                    "code": "email_not_verified",
                    "message": "Verify your email address before signing in.",
                },
            }), 403
        return _auth_response(user)


@auth_blueprint.post("/verify-email")
def verify_email():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": {"code": "invalid_request", "message": "A JSON object is required."}}), 400
    email = payload.get("email")
    code = payload.get("code")
    if not isinstance(email, str) or not isinstance(code, str) or not re.fullmatch(r"\d{6}", code):
        return jsonify({"error": {"code": "invalid_request", "message": "Enter your email and six-digit code."}}), 400

    with create_session() as session:
        user = session.scalar(select(User).where(User.email == email.strip().lower()))
        if not user:
            return jsonify({"error": {"code": "invalid_verification_code", "message": "The verification code is invalid or expired."}}), 400
        if user.email_verified:
            return jsonify({"verified": True})
        if user.verification_attempts >= _MAX_VERIFICATION_ATTEMPTS:
            return jsonify({"error": {"code": "verification_attempts_exceeded", "message": "Too many incorrect codes. Request a new code."}}), 429
        if (
            not user.verification_code_hash
            or not user.verification_expires_at
            or _utcnow() >= user.verification_expires_at
        ):
            return jsonify({"error": {"code": "verification_code_expired", "message": "The verification code expired. Request a new one."}}), 410
        if not check_password_hash(user.verification_code_hash, code):
            user.verification_attempts += 1
            session.commit()
            return jsonify({"error": {"code": "invalid_verification_code", "message": "The verification code is incorrect."}}), 400

        user.email_verified = True
        user.verification_code_hash = None
        user.verification_expires_at = None
        user.verification_sent_at = None
        user.verification_attempts = 0
        session.commit()
        return jsonify({"verified": True})


@auth_blueprint.post("/resend-verification")
def resend_verification():
    payload = request.get_json(silent=True)
    email = payload.get("email") if isinstance(payload, dict) else None
    if not isinstance(email, str) or not _EMAIL_PATTERN.fullmatch(email.strip()):
        return jsonify({"error": {"code": "invalid_email", "message": "Enter a valid email address."}}), 400
    email = email.strip().lower()
    if not _email_sender_is_configured():
        return jsonify({
            "error": {
                "code": "email_not_configured",
                "message": "Gmail verification is not configured on the server. Ask the administrator to configure it.",
            },
        }), 503

    with create_session() as session:
        user = session.scalar(select(User).where(User.email == email))
        if not user or user.email_verified:
            return jsonify({"message": "If this account needs verification, a code has been sent."}), 202
        now = _utcnow()
        if user.verification_sent_at and now - user.verification_sent_at < _RESEND_COOLDOWN:
            return jsonify({"message": "If this account needs verification, a code has been sent."}), 202

        code = _verification_code()
        _set_verification_code(user, code, now)
        session.commit()
        delivery_error = _deliver_verification_code(user, code)
        if delivery_error:
            user.verification_sent_at = None
            session.commit()
            return delivery_error
        return jsonify({"message": "If this account needs verification, a code has been sent."}), 202


@auth_blueprint.get("/me")
@jwt_required()
def current_user():
    try:
        user_id = int(get_jwt_identity())
    except (TypeError, ValueError):
        return jsonify({"error": {"code": "invalid_token", "message": "Your session is invalid. Sign in again."}}), 401

    with create_session() as session:
        user = session.get(User, user_id)
        if not user:
            return jsonify({"error": {"code": "account_not_found", "message": "This account no longer exists."}}), 404
        return jsonify({"user": _profile(user)})
