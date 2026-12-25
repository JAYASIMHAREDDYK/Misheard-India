"""Local development server. Only the public folder is accessible."""
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
from threading import Lock
from time import monotonic
from urllib.parse import unquote, urlsplit

from engine import LANGUAGES, ROOT, LIMIT, api_key, listen, validate

PUBLIC = (ROOT / "public").resolve()
requests = deque()
lock = Lock()


def allow_request():
    with lock:
        now = monotonic()
        while requests and now - requests[0] >= 60:
            requests.popleft()
        if len(requests) >= 12:
            return False
        requests.append(now)
        return True


class Handler(BaseHTTPRequestHandler):
    def send(self, status, body, mime="application/json"):
        if isinstance(body, dict):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        route = unquote(urlsplit(self.path).path)
        if route == "/api/status":
            return self.send(200, {"live": bool(api_key()), "lab": (PUBLIC / "lab/index.html").is_file()})
        if route.endswith("/"):
            route += "index.html"
        path = (PUBLIC / route.lstrip("/")).resolve()
        if not path.is_relative_to(PUBLIC) or not path.is_file():
            return self.send(404, {"error": "Not found"})
        self.send(200, path.read_bytes(), mimetypes.guess_type(path)[0] or "application/octet-stream")

    def do_POST(self):
        if self.path not in ("/api/listen", "/api/voice"):
            return self.send(404, {"error": "Not found"})
        if self.headers.get_content_type() != "audio/wav" or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin":
            return self.send(415, {"error": "Use same-origin WAV audio."})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= LIMIT:
                raise ValueError
            data = self.rfile.read(size)
            validate(data)
        except ValueError:
            return self.send(400, {"error": "Use a 0.5–12 second mono, 16 kHz PCM16 WAV."})
        language = self.headers.get("X-Clip-Language", "hi-IN")
        if language not in LANGUAGES:
            return self.send(400, {"error": "Unsupported language."})
        if not api_key():
            return self.send(503, {"error": "Live mode needs a server API key. Try the sample."})
        if not allow_request():
            return self.send(429, {"error": "Too many clips. Try again in one minute."})
        try:
            if self.path == "/api/voice":
                from speech import analyze_voice
                result = analyze_voice(data, language)
            else:
                result = listen(data, language, with_review=self.headers.get("X-Pickup-Review") == "1")
        except Exception:
            return self.send(502, {"error": "Sarvam could not process this clip. Please try again."})
        self.send(200, result)


if __name__ == "__main__":
    port = int(os.getenv("PORT", "8079"))
    print(f"Misheard India on http://127.0.0.1:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
