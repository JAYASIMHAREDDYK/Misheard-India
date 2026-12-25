"""Vercel entry point for the shared WAV handler."""
from server import Handler


class handler(Handler):
    def do_GET(self):
        self.send(405, {"error": "Use POST to analyze a recording."})
