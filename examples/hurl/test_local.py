"""Offline Hurl contract tests. Localhost only, using Python's standard library."""
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

MCP = "/api/v1/mcp?catalog=compact"
API = "/api/v1/read/bridge.networks"
NAME = "bitpont_read_bridge_networks"
PROTOCOL = "2025-11-25"


def sample():
    return {
        "init": {"protocolVersion": PROTOCOL, "serverInfo": {"name": "bitpont"}},
        "tools": [{"name": "bitpont_callTool"}, {"name": "bitpont_getTool"}],
        "schema": {
            "name": NAME, "id": "bridge.networks", "method": "GET", "publicAccess": True,
            "scope": "discovery:read", "inputSchema": {"required": []},
            "annotations": {"readOnlyHint": True, "destructiveHint": False},
        },
        "catalog": {
            "resource": "bridge.networks", "state": "available", "pagination": None,
            "freshness": "unknown", "observedAt": None,
            "data": {"isPartial": False, "unavailableProviders": [], "chains": [
                {"id": "solana:mainnet", "name": "Solana", "nativeSymbol": "SOL", "family": "svm"},
                {"id": "evm:8453", "name": "Base", "nativeSymbol": "ETH", "family": "evm"},
            ]},
        },
    }


class Mock(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_json(self, code, data=None):
        body = b"" if data is None else json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.server.calls.append(self.path)
        self.send_json(200 if self.path == API else 404, self.server.case["catalog"])

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        method = request["method"]
        self.server.calls.append(method)
        case = self.server.case
        if self.path != MCP or "Authorization" in self.headers:
            return self.send_json(400)
        if method != "initialize" and self.headers.get("MCP-Protocol-Version") != PROTOCOL:
            return self.send_json(400)
        if method == "initialize":
            result = case["init"]
        elif method == "notifications/initialized":
            return self.send_json(202)
        elif method == "tools/list":
            result = {"tools": case["tools"]}
        elif method == "tools/call" and request["params"] == {
            "name": "bitpont_getTool", "arguments": {"name": NAME}
        }:
            result = {"structuredContent": case["schema"]}
            if case.get("error"):
                result["isError"] = True
        else:
            return self.send_json(400)
        self.send_json(200, {"jsonrpc": "2.0", "id": request["id"], "result": result})


def cases():
    yield "baseline", None
    yield "change response order", lambda x: x["catalog"]["data"]["chains"].reverse()
    yield "wrong server", lambda x: x["init"]["serverInfo"].update(name="other")
    yield "protocol drift", lambda x: x["init"].update(protocolVersion="other")
    yield "missing tool", lambda x: x["tools"].pop()
    yield "duplicate tool", lambda x: x["tools"].append(x["tools"][1])
    yield "tool error", lambda x: x.update(error=True)
    yield "wrong method", lambda x: x["schema"].update(method="POST")
    yield "private data", lambda x: x["schema"].update(publicAccess=False)
    yield "scope drift", lambda x: x["schema"].update(scope="other")
    yield "unsafe hints", lambda x: x["schema"]["annotations"].update(readOnlyHint=False)
    yield "required wallet", lambda x: x["schema"]["inputSchema"].update(required=["wallet"])
    yield "provider gap", lambda x: x["catalog"]["data"].update(unavailableProviders=["test"])
    yield "partial", lambda x: x["catalog"]["data"].update(isPartial=True)
    yield "unavailable", lambda x: x["catalog"].update(state="unavailable")
    yield "pagination", lambda x: x["catalog"].update(pagination={"next": "abc"})
    yield "missing network", lambda x: x["catalog"]["data"]["chains"].pop()
    yield "duplicate ID", lambda x: x["catalog"]["data"]["chains"].append(
        x["catalog"]["data"]["chains"][0])
    yield "chain mismatch", lambda x: x["catalog"]["data"]["chains"][0].update(family="evm")
    yield "native unit mismatch", lambda x: x["catalog"]["data"]["chains"][1].update(nativeSymbol="SOL")


def run():
    source = Path(__file__).with_name("bridge-networks.hurl").read_text(encoding="utf-8")
    with HTTPServer(("127.0.0.1", 0), Mock) as server, TemporaryDirectory() as folder:
        local = "http://127.0.0.1:" + str(server.server_port)
        replaced = source.replace("https://www.bitpont.com", local)
        commands = [s for s in replaced.splitlines() if s.startswith(("GET ", "POST "))]
        assert commands == ["POST " + local + MCP] * 4 + ["GET " + local + API]
        file = Path(folder) / "check.hurl"
        file.write_text(replaced, encoding="utf-8")
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            for index, (label, edit) in enumerate(cases()):
                server.calls = []
                server.case = sample()
                if edit:
                    edit(server.case)
                proc = subprocess.run(
                    ["hurl", "--test", "--no-proxy", "127.0.0.1", "--max-time", "3",
                     "--retry", "0", str(file)],
                    cwd=folder, capture_output=True, timeout=10, text=True,
                    env={k: v for k, v in os.environ.items() if not k.startswith("HURL_")},
                )
                assert (proc.returncode == 0) == (index < 2), (label, proc.stderr)
                expected = ["initialize", "notifications/initialized", "tools/list", "tools/call", API]
                assert server.calls == expected[:len(server.calls)] and server.calls, label
                if index < 2:
                    assert server.calls == expected
                print("PASS", label)
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
