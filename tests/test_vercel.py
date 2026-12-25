"""Exercise the serverless HTTP entry points without a network or API key."""
import io
import json
from email.message import Message
from unittest import TestCase
from unittest.mock import patch

from api import listen, status


def invoke(cls, method, data=b""):
    handler = object.__new__(cls)
    handler.path = "/api/" + cls.__module__.split(".")[-1]
    handler.wfile = io.BytesIO()
    handler.rfile = io.BytesIO(data)
    handler.headers = Message()
    handler.headers["Content-Length"] = str(len(data))
    handler.headers["Content-Type"] = "audio/wav"
    handler.request_version = "HTTP/1.1"
    handler.command = method
    handler.log_request = lambda *args: None
    getattr(handler, "do_" + method)()
    headers, body = handler.wfile.getvalue().split(b"\r\n\r\n")
    return int(headers.split()[1]), json.loads(body)


class DeploymentTests(TestCase):
    @patch.dict("os.environ", {}, clear=True)
    def test_status_exposes_flags_only(self):
        code, result = invoke(status.handler, "GET")
        self.assertEqual(code, 200)
        self.assertEqual(set(result), {"live", "lab"})
        self.assertFalse(result["live"])

    @patch("server.listen")
    def test_invalid_input_makes_no_billable_calls(self, analyze):
        self.assertEqual(invoke(listen.handler, "POST", b"invalid")[0], 400)
        self.assertEqual(invoke(listen.handler, "GET")[0], 405)
        analyze.assert_not_called()
