import logging
from email.message import EmailMessage
import aiosmtplib

from app.core.config import get_settings

logger = logging.getLogger("skilltest.email")


async def send_email(to_email: str, subject: str, html_body: str, text_body: str | None = None) -> bool:
    settings = get_settings()
    if not settings.SMTP_HOST or not settings.SMTP_USER or not settings.SMTP_PASS:
        logger.warning("SMTP not configured; skipping email to %s (%s)", to_email, subject)
        return False

    msg = EmailMessage()
    msg["From"] = settings.SMTP_FROM or settings.SMTP_USER
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(text_body or "Please view this email in an HTML-capable client.")
    msg.add_alternative(html_body, subtype="html")

    try:
        await aiosmtplib.send(
            msg,
            hostname=settings.SMTP_HOST,
            port=settings.SMTP_PORT,
            username=settings.SMTP_USER,
            password=settings.SMTP_PASS,
            start_tls=not settings.SMTP_SECURE,
            use_tls=settings.SMTP_SECURE,
            timeout=15,
        )
        return True
    except Exception as exc:
        logger.error("Failed to send email to %s: %s", to_email, exc)
        return False
