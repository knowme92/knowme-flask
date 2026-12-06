"""Security tests for Sketchfab ZIP/glTF imports.

These run in the full KNOWME environment where Flask route dependencies exist.
"""

from __future__ import annotations

import io
import json
import tempfile
import unittest
import warnings
import zipfile
from pathlib import Path

try:
    import flask  # noqa: F401
except ImportError:  # pragma: no cover - skipped in minimal analysis environments
    flask = None


@unittest.skipIf(flask is None, "Requires the KNOWME Flask application dependencies")
class SketchfabArchiveSafetyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from integrations.routes import _safe_extract_sketchfab_archive
        cls.extract = staticmethod(_safe_extract_sketchfab_archive)

    @staticmethod
    def _minimal_glb(document: dict | None = None) -> bytes:
        payload = json.dumps(document or {"asset": {"version": "2.0"}}, separators=(",", ":")).encode("utf-8")
        payload += b" " * ((4 - len(payload) % 4) % 4)
        total_length = 12 + 8 + len(payload)
        return b"glTF" + (2).to_bytes(4, "little") + total_length.to_bytes(4, "little") + len(payload).to_bytes(4, "little") + b"JSON" + payload

    @staticmethod
    def _archive(entries: list[tuple[str, bytes]]) -> bytes:
        buffer = io.BytesIO()
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_STORED) as archive:
                for name, content in entries:
                    archive.writestr(name, content)
        return buffer.getvalue()

    def test_accepts_a_minimal_valid_glb(self):
        payload = self._archive([("scene/model.glb", self._minimal_glb())])
        with tempfile.TemporaryDirectory() as directory:
            entry, size = self.extract(payload, Path(directory))
            self.assertEqual(entry, "scene/model.glb")
            self.assertGreater(size, 0)
            self.assertTrue((Path(directory) / entry).is_file())

    def test_rejects_zip_path_traversal(self):
        payload = self._archive([("../escape.glb", self._minimal_glb())])
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, "unsafe file path"):
                self.extract(payload, Path(directory))

    def test_rejects_duplicate_paths(self):
        payload = self._archive([
            ("scene/model.glb", self._minimal_glb()),
            ("scene/model.glb", self._minimal_glb()),
        ])
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, "duplicate file paths"):
                self.extract(payload, Path(directory))

    def test_rejects_glb_with_external_resource_reference(self):
        document = {
            "asset": {"version": "2.0"},
            "buffers": [{"uri": "https://attacker.example/collect.bin", "byteLength": 4}],
        }
        payload = self._archive([("scene/model.glb", self._minimal_glb(document))])
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, "External resources"):
                self.extract(payload, Path(directory))

    def test_rejects_unsupported_compressed_gltf_extensions(self):
        document = {
            "asset": {"version": "2.0"},
            "extensionsRequired": ["KHR_draco_mesh_compression"],
        }
        payload = self._archive([("scene/model.glb", self._minimal_glb(document))])
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(ValueError, "compressed glTF feature"):
                self.extract(payload, Path(directory))


if __name__ == "__main__":
    unittest.main()
