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


def _email_language(language: str) -> str:
    value = str(language or "en").strip().lower()
    return value if value in {"en", "hy", "ru"} else "en"


def send_project_claim_email(recipient: str, raw_token: str, project_request_id: int, *, language: str = "en") -> None:
    if not isinstance(project_request_id, int) or project_request_id < 1:
        raise ValueError("Invalid project request identifier")
    token = quote(str(raw_token), safe="")
    link = f"{settings.site_url}/integrations/verify/{token}"
    language = _email_language(language)
    copy = {
        "en": {
            "subject": f"Confirm your KNOWME Agent email for project #{project_request_id}",
            "text": ("Confirm the email address you want to use for your KNOWME Agent account.\n\n"
                     f"Linked project: #{project_request_id}\nConfirm your Agent email: {link}\n\n"
                     "This address is independent of the project's contact email. This one-time link expires automatically. If you did not request this connection, ignore this message."),
            "title": "Confirm your Agent account email",
            "lead": f"Confirm that this is the email address you want to use for your KNOWME Agent account linked to project #{project_request_id}.",
            "button": "Confirm Agent email",
            "note": "This does not change the project's contact email. The one-time link expires automatically. If you did not request this connection, ignore this message.",
        },
        "hy": {
            "subject": f"Հաստատեք KNOWME Agent հաշվի էլ․ փոստը · նախագիծ №{project_request_id}",
            "text": ("Հաստատեք այն էլ․ փոստի հասցեն, որն ուզում եք օգտագործել KNOWME Agent հաշվի համար։\n\n"
                     f"Կապված նախագիծ՝ №{project_request_id}\nՀաստատել Agent հասցեն՝ {link}\n\n"
                     "Այս հասցեն անկախ է նախագծի կապի էլ․ փոստից։ Մեկանգամյա հղումն ավտոմատ կժամկետանցվի։ Եթե կապը դուք չեք նախաձեռնել, անտեսեք նամակը։"),
            "title": "Հաստատեք Agent հաշվի էլ․ փոստը",
            "lead": f"Հաստատեք, որ սա այն հասցեն է, որն ուզում եք օգտագործել KNOWME №{project_request_id} նախագծի Agent հաշվի համար։",
            "button": "Հաստատել Agent հասցեն",
            "note": "Սա չի փոխում նախագծի կապի էլ․ փոստը։ Մեկանգամյա հղումն ավտոմատ կժամկետանցվի։ Եթե կապը դուք չեք նախաձեռնել, անտեսեք նամակը։",
        },
        "ru": {
            "subject": f"Подтвердите почту Agent KNOWME для проекта №{project_request_id}",
            "text": ("Подтвердите адрес почты, который вы хотите использовать для аккаунта Agent KNOWME.\n\n"
                     f"Связанный проект: №{project_request_id}\nПодтвердить почту Agent: {link}\n\n"
                     "Этот адрес не зависит от контактной почты проекта. Одноразовая ссылка автоматически станет недействительной. Если вы не запрашивали подключение, проигнорируйте письмо."),
            "title": "Подтвердите почту аккаунта Agent",
            "lead": f"Подтвердите, что хотите использовать этот адрес для аккаунта Agent, связанного с проектом KNOWME №{project_request_id}.",
            "button": "Подтвердить почту Agent",
            "note": "Контактная почта проекта не изменится. Одноразовая ссылка автоматически станет недействительной. Если вы не запрашивали подключение, проигнорируйте письмо.",
        },
    }[language]
    html_body = f"""<!doctype html>
<html lang="{language}"><body style="margin:0;padding:32px;background:#0b1220;color:#eaf1fb;font-family:Arial,sans-serif">
  <main style="max-width:560px;margin:auto;padding:28px;background:#151f30;border:1px solid #30415a;border-radius:16px">
    <p style="color:#86b8ff;letter-spacing:.12em;font-size:11px;font-weight:bold">KNOWME STUDIO</p>
    <h1 style="font-size:24px">{copy['title']}</h1>
    <p>{copy['lead']}</p>
    <p><a href="{link}" style="display:inline-block;padding:13px 20px;border-radius:9px;background:#397ee8;color:white;text-decoration:none;font-weight:bold">{copy['button']}</a></p>
    <p style="color:#a9b8ca;font-size:13px">{copy['note']}</p>
  </main>
</body></html>"""
    message = _build_message(
        recipient=recipient,
        subject=copy["subject"],
        text_body=copy["text"],
        html_body=html_body,
    )
    _send(message)


def send_login_link(recipient: str, raw_token: str, *, language: str = "en") -> None:
    token = quote(str(raw_token), safe="")
    link = f"{settings.site_url}/integrations/login/{token}"
    language = _email_language(language)
    copy = {
        "en": {
            "subject": "Your KNOWME Studio sign-in link",
            "text": ("Use this one-time link to sign in to your KNOWME Studio Agent workspace.\n\n"
                     f"Sign in: {link}\n\nThe link expires automatically and can be used once. If you did not request it, ignore this message."),
            "title": "Sign in to your Agent workspace",
            "lead": "Use the one-time button below to continue the connection to your external AI agent.",
            "button": "Continue to KNOWME",
            "note": "This link expires automatically and can be used once. If you did not request it, ignore this message.",
        },
        "hy": {
            "subject": "KNOWME Studio-ի մուտքի հղումը",
            "text": ("Օգտագործեք այս մեկանգամյա հղումը՝ KNOWME Studio Agent միջավայր մուտք գործելու համար։\n\n"
                     f"Մուտք գործել՝ {link}\n\nՀղման ժամկետը ավտոմատ կլրանա, և այն կարող է օգտագործվել մեկ անգամ։ Եթե դուք չեք խնդրել այն, անտեսեք նամակը։"),
            "title": "Մուտք գործեք Agent միջավայր",
            "lead": "Սեղմեք ստորև գտնվող մեկանգամյա կոճակը՝ արտաքին AI գործակալի հետ կապը շարունակելու համար։",
            "button": "Շարունակել դեպի KNOWME",
            "note": "Հղման ժամկետը ավտոմատ կլրանա, և այն կարող է օգտագործվել մեկ անգամ։ Եթե դուք չեք խնդրել այն, անտեսեք նամակը։",
        },
        "ru": {
            "subject": "Ссылка для входа в KNOWME Studio",
            "text": ("Используйте эту одноразовую ссылку для входа в рабочую среду Agent KNOWME Studio.\n\n"
                     f"Войти: {link}\n\nСсылка автоматически станет недействительной и может быть использована один раз. Если вы её не запрашивали, проигнорируйте письмо."),
            "title": "Вход в рабочую среду Agent",
            "lead": "Нажмите одноразовую кнопку ниже, чтобы продолжить подключение внешнего ИИ-агента.",
            "button": "Продолжить в KNOWME",
            "note": "Ссылка автоматически станет недействительной и может быть использована один раз. Если вы её не запрашивали, проигнорируйте письмо.",
        },
    }[language]
    html_body = f"""<!doctype html>
<html lang="{language}"><body style="margin:0;padding:32px;background:#0b1220;color:#eaf1fb;font-family:Arial,sans-serif">
  <main style="max-width:560px;margin:auto;padding:28px;background:#151f30;border:1px solid #30415a;border-radius:16px">
    <p style="color:#86b8ff;letter-spacing:.12em;font-size:11px;font-weight:bold">KNOWME STUDIO</p>
    <h1 style="font-size:24px">{copy['title']}</h1>
    <p>{copy['lead']}</p>
    <p><a href="{link}" style="display:inline-block;padding:13px 20px;border-radius:9px;background:#397ee8;color:white;text-decoration:none;font-weight:bold">{copy['button']}</a></p>
    <p style="color:#a9b8ca;font-size:13px">{copy['note']}</p>
  </main>
</body></html>"""
    message = _build_message(
        recipient=recipient,
        subject=copy["subject"],
        text_body=copy["text"],
        html_body=html_body,
    )
    _send(message)
