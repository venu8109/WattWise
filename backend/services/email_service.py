"""Gmail SMTP delivery for account-verification messages."""

import os
import smtplib
import ssl
from email.message import EmailMessage


class EmailDeliveryError(Exception):
    """Raised when a verification message cannot be delivered."""


def gmail_smtp_configured() -> bool:
    return bool(
        os.environ.get("WATTWISE_GMAIL_ADDRESS", "").strip()
        and os.environ.get("WATTWISE_GMAIL_APP_PASSWORD", "").strip()
    )


def send_verification_email(recipient: str, code: str) -> None:
    sender = os.environ.get("WATTWISE_GMAIL_ADDRESS", "").strip()
    app_password = os.environ.get("WATTWISE_GMAIL_APP_PASSWORD", "").replace(" ", "")
    if not sender or not app_password:
        raise EmailDeliveryError(
            "Set WATTWISE_GMAIL_ADDRESS and WATTWISE_GMAIL_APP_PASSWORD to enable email verification."
        )

    message = EmailMessage()
    message["Subject"] = "Your Watt-Wise verification code"
    message["From"] = sender
    message["To"] = recipient
    message.set_content(
        f"Your Watt-Wise verification code is {code}.\n\n"
        "It expires in 10 minutes. If you did not request this code, you can ignore this message."
    )

    try:
        with smtplib.SMTP_SSL(
            "smtp.gmail.com",
            465,
            context=ssl.create_default_context(),
            timeout=20,
        ) as server:
            server.login(sender, app_password)
            server.send_message(message)
    except (OSError, smtplib.SMTPException) as error:
        raise EmailDeliveryError("Gmail SMTP could not deliver the verification email.") from error
