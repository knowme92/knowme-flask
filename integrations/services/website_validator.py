"""Conservative validation for external-Agent static website drafts.

This is a defence-in-depth policy, not a JavaScript sandbox. Draft previews are
also served in an isolated frame, and production deployment remains a separate
owner-approved action.
"""

from __future__ import annotations

from html.parser import HTMLParser
import re
from urllib.parse import urlsplit


MAX_HTML_BYTES = 65_000
MAX_CSS_BYTES = 80_000
MAX_JS_BYTES = 30_000

_ALLOWED_TAGS = {
    "html", "head", "body", "title", "meta", "link",
    "main", "header", "footer", "nav", "section", "article", "aside",
    "div", "span", "p", "h1", "h2", "h3", "h4", "h5", "h6",
    "strong", "em", "b", "i", "u", "s", "small", "mark", "blockquote",
    "pre", "code", "ul", "ol", "li", "dl", "dt", "dd", "a", "img",
    "figure", "figcaption", "picture", "source", "video", "audio", "track",
    "br", "hr", "table", "caption", "thead", "tbody", "tfoot", "tr", "th", "td",
    "details", "summary", "button", "label", "input", "textarea", "select", "option",
    "progress", "meter", "svg", "g", "path", "circle", "ellipse", "line",
    "polyline", "polygon", "rect", "defs", "lineargradient", "radialgradient",
    "stop", "clippath", "mask", "text", "tspan", "use",
}
_VOID_TAGS = {"meta", "link", "img", "source", "track", "br", "hr", "input"}
_URL_ATTRS = {"href", "src", "poster", "action", "formaction", "xlink:href"}
_CSS_DANGEROUS = re.compile(
    r"(?:@import|expression\s*\(|-moz-binding|behavior\s*:|javascript\s*:|vbscript\s*:|</style|data\s*:\s*text/html)",
    re.IGNORECASE,
)
_JS_DANGEROUS = re.compile(
    r"(?:\beval\s*\(|\bnew\s+Function\s*\(|\bFunction\s*\(|\bfetch\s*\(|"
    r"\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bimportScripts\s*\(|"
    r"\bnew\s+Worker\b|\bnavigator\s*\.\s*sendBeacon\b|\bdocument\s*\.\s*cookie\b|"
    r"\blocalStorage\b|\bsessionStorage\b|\bwindow\s*\.\s*open\s*\(|"
    r"\bdocument\s*\.\s*write\s*\(|\bwindow\s*\.\s*top\b|\bwindow\s*\.\s*parent\b|"
    r"\bpostMessage\s*\()",
    re.IGNORECASE,
)


def _safe_local_url(value: str, *, allow_external_anchor: bool = False) -> bool:
    value = value.strip()
    if not value or any(ord(ch) < 0x20 for ch in value):
        return False
    if value.startswith(("#", "./", "/")):
        if value.startswith("//"):
            return False
        parsed = urlsplit(value)
        return ".." not in parsed.path.split("/")
    parsed = urlsplit(value)
    if parsed.scheme in {"mailto", "tel"} and not parsed.netloc and parsed.path:
        return True
    if allow_external_anchor and parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password:
        return True
    # Bare local asset paths are allowed; traversal and protocol-relative URLs are not.
    return not parsed.scheme and not parsed.netloc and ".." not in parsed.path.split("/") and not value.startswith("\\")


def _safe_css(value: str) -> bool:
    if len(value.encode("utf-8")) > MAX_CSS_BYTES or _CSS_DANGEROUS.search(value):
        return False
    # Only same-site URLs are allowed in CSS; this blocks third-party tracking,
    # font imports and remote image fetches from an untrusted generated draft.
    for match in re.finditer(r"url\(\s*(['\"]?)(.*?)\1\s*\)", value, re.IGNORECASE | re.DOTALL):
        if not _safe_local_url(match.group(2)):
            return False
    return True


def _safe_inline_style(value: str) -> bool:
    return _safe_css(value)


class _DraftHTMLValidator(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.errors: list[str] = []
        self.stack: list[str] = []
        self.nodes = 0

    def handle_decl(self, decl: str) -> None:
        if not decl.lower().startswith("doctype html"):
            self.errors.append("Unsupported document declaration")

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.nodes += 1
        tag = tag.lower()
        if tag not in _ALLOWED_TAGS:
            self.errors.append(f"Unsupported HTML element: {tag}")
            return
        attr_map = {str(name).lower(): (value or "") for name, value in attrs}
        for name, value in attr_map.items():
            if name.startswith("on") or name in {"srcdoc", "formaction", "nonce", "integrity", "crossorigin"}:
                self.errors.append(f"Unsafe HTML attribute: {name}")
                continue
            if name in _URL_ATTRS:
                allowed = tag == "a" and name == "href"
                if tag == "use" and name in {"href", "xlink:href"}:
                    allowed = True
                if not _safe_local_url(value, allow_external_anchor=allowed):
                    self.errors.append(f"External or unsafe URL in {name}")
            elif name == "srcset":
                candidates = [item.strip().split()[0] for item in value.split(",") if item.strip()]
                if not candidates or any(not _safe_local_url(item) for item in candidates):
                    self.errors.append("External or unsafe URL in srcset")
            elif name == "style" and not _safe_inline_style(value):
                self.errors.append("Unsafe inline CSS")
            elif name not in {
                "id", "class", "title", "role", "style", "lang", "dir", "hidden", "tabindex",
                "alt", "width", "height", "loading", "decoding", "draggable", "viewbox", "xmlns",
                "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "d", "cx", "cy",
                "r", "rx", "ry", "x", "y", "x1", "x2", "y1", "y2", "points", "transform",
                "opacity", "offset", "stop-color", "stop-opacity", "clip-path", "mask", "preserveaspectratio",
                "colspan", "rowspan", "scope", "headers", "open", "type", "name", "value", "placeholder",
                "required", "disabled", "checked", "selected", "multiple", "min", "max", "step", "for",
                "method", "autocomplete", "novalidate", "controls", "muted", "loop", "playsinline", "preload",
                "poster", "start", "reversed", "download", "target", "rel", "datetime", "cite", "kind",
                "srclang", "label", "slot", "aria-label", "aria-hidden", "aria-describedby", "aria-labelledby",
            } and not name.startswith(("aria-", "data-")):
                self.errors.append(f"Unsupported HTML attribute: {name}")
        if tag in {"script", "style", "iframe", "object", "embed", "base", "applet", "portal"}:
            self.errors.append(f"HTML element is not allowed: {tag}")
        if tag not in _VOID_TAGS:
            self.stack.append(tag)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)
        if tag.lower() not in _VOID_TAGS and self.stack and self.stack[-1] == tag.lower():
            self.stack.pop()

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in _VOID_TAGS:
            self.errors.append(f"Void HTML element must not have a closing tag: {tag}")
            return
        if tag not in self.stack:
            self.errors.append(f"Unexpected closing HTML element: {tag}")
            return
        # HTMLParser does not perform browser tree correction. Require properly
        # nested markup to avoid relying on parser repair around security checks.
        if self.stack[-1] != tag:
            self.errors.append(f"Mis-nested HTML element: {tag}")
            return
        self.stack.pop()

    def error(self, message: str) -> None:  # pragma: no cover - legacy parser hook
        self.errors.append(message)


def validate_website_files(files: object) -> dict[str, str] | None:
    """Validate and return normalized HTML/CSS/JS, or None on any policy error."""
    if not isinstance(files, dict):
        return None
    html = files.get("html")
    css = files.get("css", "")
    js = files.get("js", "")
    if not all(isinstance(value, str) for value in (html, css, js)):
        return None
    html = html.strip()
    css = css.strip()
    js = js.strip()
    if not html or len(html.encode("utf-8")) > MAX_HTML_BYTES:
        return None
    if not _safe_css(css) or len(js.encode("utf-8")) > MAX_JS_BYTES:
        return None
    if _JS_DANGEROUS.search(js):
        return None

    parser = _DraftHTMLValidator()
    try:
        parser.feed(html)
        parser.close()
    except Exception:
        return None
    if parser.errors or parser.stack or parser.nodes > 8000:
        return None

    # HTML supplied as a complete document or body fragment is both supported.
    return {"html": html, "css": css, "js": js}
