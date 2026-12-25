"""Expose capability flags only, never provider credentials."""
from http.server import BaseHTTPRequestHandler
import json
import os
from pathlib import Path


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({
            "live": bool(os.getenv("SARVAM_API_KEY")),
            "lab": (Path(__file__).resolve().parents[1] / "public/lab/index.html").is_file(),
        }).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
