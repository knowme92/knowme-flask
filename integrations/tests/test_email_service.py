"""Email link tests: ensure the one-time URLs match the real Flask routes."""

from __future__ import annotations

from email.message import EmailMessage
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from integrations import email_service


class EmailServiceTests(unittest.TestCase):
    def setUp(self):
        self.previous_settings = email_service.settings._value
        email_service.settings._value = SimpleNamespace(
            email_enabled=True,
            smtp_host="smtp.example.test",
            smtp_port=587,
            smtp_username="",
            smtp_password="",
            email_from="no-reply@example.test",
            email_reply_to="support@example.test",
            email_use_ssl=False,
            site_url="https://knowme.example.test",
        )

    def tearDown(self):
        email_service.settings._value = self.previous_settings

    def test_project_claim_email_uses_project_verification_route(self):
        with patch.object(email_service, "_send") as send:
            email_service.send_project_claim_email("owner@example.test", "raw-token-123", 42)
        message = send.call_args.args[0]
        self.assertIsInstance(message, EmailMessage)
        self.assertEqual(message["To"], "owner@example.test")
        self.assertIn("https://knowme.example.test/integrations/verify/raw-token-123", message.get_body(preferencelist=("plain",)).get_content())
        self.assertIn("project #42", str(message["Subject"]).lower())
        self.assertIn("independent of the project's contact email", message.get_body(preferencelist=("plain",)).get_content())

    def test_login_email_uses_actual_integrations_login_route(self):
        with patch.object(email_service, "_send") as send:
            email_service.send_login_link("owner@example.test", "raw-login-token")
        message = send.call_args.args[0]
        self.assertIn("https://knowme.example.test/integrations/login/raw-login-token", message.get_body(preferencelist=("plain",)).get_content())
        self.assertIn("Continue to KNOWME", message.get_body(preferencelist=("html",)).get_content())


if __name__ == "__main__":
    unittest.main()
