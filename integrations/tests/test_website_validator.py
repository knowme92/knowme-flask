"""Focused tests for Agent website draft policy enforcement."""

from __future__ import annotations

import unittest

from integrations.services.website_validator import validate_website_files


class WebsiteValidatorTests(unittest.TestCase):
    def test_accepts_local_static_site_and_project_3d_placeholder(self):
        result = validate_website_files({
            "html": '<main><h1>KNOWME</h1><div data-knowme-3d-asset="black-hole"></div><a href="https://example.com">Visit</a></main>',
            "css": "main { color: #fff; }",
            "js": "document.querySelector('h1').textContent = 'KNOWME Studio';",
        })
        self.assertIsNotNone(result)
        self.assertIn('data-knowme-3d-asset="black-hole"', result["html"])

    def test_rejects_inline_script_and_event_handlers(self):
        self.assertIsNone(validate_website_files({
            "html": '<img src="/static/example.png" onerror="alert(1)">',
            "css": "",
            "js": "",
        }))
        self.assertIsNone(validate_website_files({
            "html": "<main><script>alert(1)</script></main>",
            "css": "",
            "js": "",
        }))

    def test_rejects_external_resource_loading(self):
        self.assertIsNone(validate_website_files({
            "html": '<img src="https://tracker.example/pixel.png">',
            "css": "",
            "js": "",
        }))
        self.assertIsNone(validate_website_files({
            "html": "<main>hello</main>",
            "css": "body { background: url(https://tracker.example/x); }",
            "js": "",
        }))

    def test_rejects_network_and_dynamic_code_in_javascript(self):
        for code in (
            "fetch('https://tracker.example')",
            "new XMLHttpRequest()",
            "eval('alert(1)')",
            "document.cookie",
        ):
            with self.subTest(code=code):
                self.assertIsNone(validate_website_files({"html": "<main />", "css": "", "js": code}))

    def test_enforces_file_size_limits(self):
        self.assertIsNone(validate_website_files({"html": "x" * 65_001, "css": "", "js": ""}))
        self.assertIsNone(validate_website_files({"html": "<main />", "css": "x" * 80_001, "js": ""}))
        self.assertIsNone(validate_website_files({"html": "<main />", "css": "", "js": "x" * 30_001}))


if __name__ == "__main__":
    unittest.main()
