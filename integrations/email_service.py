"""SMTP delivery for one-time KNOWME project verification and sign-in links.

Email delivery is deliberately fail-closed: no token is logged, no fallback
provider is used, and callers receive a stable exception they can handle.
"""

from __future__ import annotations

import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr
from urllib.parse import quote

from .config import settings


class EmailDeliveryUnavailable(RuntimeError):
    """Raised when the configured transactional email service cannot deliver."""


def _build_message(*, recipient: str, subject: str, text_body: str, html_body: str) -> EmailMessage:
    if not settings.email_enabled:
        raise EmailDeliveryUnavailable("KNOWME transactional email is not enabled")
    if not settings.smtp_host or not settings.email_from:
        raise EmailDeliveryUnavailable("KNOWME transactional email is not configured")

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = formataddr(("KNOWME Studio", settings.email_from))
    message["To"] = recipient
    if settings.email_reply_to:
        message["Reply-To"] = settings.email_reply_to
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")
    return message


def _send(message: EmailMessage) -> None:
    """Send over authenticated TLS without leaking provider details or tokens."""
    try:
        if settings.email_use_ssl:
            with smtplib.SMTP_SSL(
                settings.smtp_host,
                settings.smtp_port,
                timeout=15,
                context=ssl.create_default_context(),
            ) as smtp:
                smtp.ehlo()
                if settings.smtp_username:
                    smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
                smtp.ehlo()
                smtp.starttls(context=ssl.create_default_context())
                smtp.ehlo()
                if settings.smtp_username:
                    smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(message)
    except (OSError, smtplib.SMTPException, ssl.SSLError):
        # The underlying exception may contain host/account metadata. Keep the
        # public error deterministic and never log the one-time URL/token.
        raise EmailDeliveryUnavailable("KNOWME could not deliver the verification email") from None


def send_project_claim_email(recipient: str, raw_token: str, project_request_id: int) -> None:
    if not isinstance(project_request_id, int) or project_request_id < 1:
        raise ValueError("Invalid project request identifier")
    token = quote(str(raw_token), safe="")
    link = f"{settings.site_url}/integrations/verify/{token}"
    text_body = (
        "Confirm ownership of your KNOWME Studio website project.\n\n"
        f"Project request: #{project_request_id}\n"
        f"Confirm your email: {link}\n\n"
        "This one-time link expires automatically. If you did not submit this project, "
        "you can ignore this message."
    )
    html_body = f"""<!doctype html>
<html lang="en"><body style="margin:0;padding:32px;background:#0b1220;color:#eaf1fb;font-family:Arial,sans-serif">
  <main style="max-width:560px;margin:auto;padding:28px;background:#151f30;border:1px solid #30415a;border-radius:16px">
    <p style="color:#86b8ff;letter-spacing:.12em;font-size:11px;font-weight:bold">KNOWME STUDIO</p>
    <h1 style="font-size:24px">Confirm your project email</h1>
    <p>Confirm that you own the email address submitted with KNOWME project <strong>#{project_request_id}</strong>.</p>
    <p><a href="{link}" style="display:inline-block;padding:13px 20px;border-radius:9px;background:#397ee8;color:white;text-decoration:none;font-weight:bold">Confirm project email</a></p>
    <p style="color:#a9b8ca;font-size:13px">This one-time link expires automatically. If you did not submit this project, ignore this message.</p>
  </main>
</body></html>"""
    message = _build_message(
        recipient=recipient,
        subject=f"Confirm your KNOWME project #{project_request_id}",
        text_body=text_body,
        html_body=html_body,
    )
    _send(message)


def send_login_link(recipient: str, raw_token: str) -> None:
    token = quote(str(raw_token), safe="")
    link = f"{settings.site_url}/integrations/login/{token}"
    text_body = (
        "Use this one-time link to sign in to your KNOWME Studio Agent workspace.\n\n"
        f"Sign in: {link}\n\n"
        "The link expires automatically and can be used once. If you did not request it, ignore this message."
    )
    html_body = f"""<!doctype html>
<html lang="en"><body style="margin:0;padding:32px;background:#0b1220;color:#eaf1fb;font-family:Arial,sans-serif">
  <main style="max-width:560px;margin:auto;padding:28px;background:#151f30;border:1px solid #30415a;border-radius:16px">
    <p style="color:#86b8ff;letter-spacing:.12em;font-size:11px;font-weight:bold">KNOWME STUDIO</p>
    <h1 style="font-size:24px">Sign in to your Agent workspace</h1>
    <p>Use the one-time button below to continue the connection to your external AI agent.</p>
    <p><a href="{link}" style="display:inline-block;padding:13px 20px;border-radius:9px;background:#397ee8;color:white;text-decoration:none;font-weight:bold">Continue to KNOWME</a></p>
    <p style="color:#a9b8ca;font-size:13px">This link expires automatically and can be used once. If you did not request it, ignore this message.</p>
  </main>
</body></html>"""
    message = _build_message(
        recipient=recipient,
        subject="Your KNOWME Studio sign-in link",
        text_body=text_body,
        html_body=html_body,
    )
    _send(message)
