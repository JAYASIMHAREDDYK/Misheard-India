"""Entry point for free speech tests."""
from server import Handler


class handler(Handler):
    def do_GET(self):
        self.send(405, {"error": "Send audio using POST."})
