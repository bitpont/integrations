"""Offline Hurl contract tests. Localhost only, using Python's standard library."""
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

MCP = "/api/v1/mcp"
API = "/api/v1/read/bridge.networks"
NAME = "bitpont_read_bridge_networks"
PROTOCOL = "2025-11-25"


def sample():
    return {
        "init": {"protocolVersion": PROTOCOL, "serverInfo": {"name": "bitpont"}},
        "tools": [{"name": "bitpont_callTool"}, {"name": "bitpont_getToolSchema"}],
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
            "name": "bitpont_getToolSchema", "arguments": {"name": NAME}
        }:
            result = {"structuredContent": case["schema"]}
            if case.get("error"):
                result["isError"] = True
        else:
            return self.send_json(400)
        self.send_json(200, {"jsonrpc": "2.0", "id": request["id"], "result": result})


def cases():
    tool = "$.result.tools[?(@.name == 'bitpont_getToolSchema')].name"
    schema = "$.result.structuredContent"
    base = "$.data.chains[?(@.id == 'evm:8453')]"
    solana = "$.data.chains[?(@.id == 'solana:mainnet')]"
    fields = (".id", ".name", ".family", ".nativeSymbol")
    base_fields = tuple(base + key for key in fields)
    solana_fields = tuple(solana + key for key in fields)

    def conflicting_duplicate(x):
        chains = x["catalog"]["data"]["chains"]
        chains[0]["quoteAvailable"] = True
        chains.append(dict(chains[0], nativeSymbol="OTHER", quoteAvailable=False))

    # Each mutation names the exact JSONPath assertions it should fail.
    yield "baseline", (), None
    yield "change response order", (), lambda x: x["catalog"]["data"]["chains"].reverse()
    yield ("wrong server", ("$.result.serverInfo.name",),
           lambda x: x["init"]["serverInfo"].update(name="other"))
    yield ("protocol drift", ("$.result.protocolVersion",),
           lambda x: x["init"].update(protocolVersion="other"))
    yield "missing tool", (tool,), lambda x: x["tools"].pop()
    yield "duplicate tool", (tool,), lambda x: x["tools"].append(x["tools"][1])
    yield "tool error", ("$.result.isError",), lambda x: x.update(error=True)
    yield "wrong method", (schema + ".method",), lambda x: x["schema"].update(method="POST")
    yield ("private data", (schema + ".publicAccess",),
           lambda x: x["schema"].update(publicAccess=False))
    yield "scope drift", (schema + ".scope",), lambda x: x["schema"].update(scope="other")
    yield ("unsafe hints", (schema + ".annotations.readOnlyHint",),
           lambda x: x["schema"]["annotations"].update(readOnlyHint=False))
    yield ("required wallet", (schema + ".inputSchema.required",),
           lambda x: x["schema"]["inputSchema"].update(required=["wallet"]))
    yield ("provider gap", ("$.data.unavailableProviders",),
           lambda x: x["catalog"]["data"].update(unavailableProviders=["test"]))
    yield "partial", ("$.data.isPartial",), lambda x: x["catalog"]["data"].update(isPartial=True)
    yield "unavailable", ("$.state",), lambda x: x["catalog"].update(state="unavailable")
    yield "pagination", ("$.pagination",), lambda x: x["catalog"].update(pagination={"next": "abc"})
    yield "missing network", base_fields, lambda x: x["catalog"]["data"]["chains"].pop()
    yield "duplicate ID", solana_fields, lambda x: x["catalog"]["data"]["chains"].append(
        x["catalog"]["data"]["chains"][0])
    yield "conflicting duplicate ID", solana_fields, conflicting_duplicate
    yield ("chain mismatch", (solana + ".family",),
           lambda x: x["catalog"]["data"]["chains"][0].update(family="evm"))
    yield ("native unit mismatch", (base + ".nativeSymbol",),
           lambda x: x["catalog"]["data"]["chains"][1].update(nativeSymbol="SOL"))


def check_result(proc, label, expected_paths, lines):
    expected_code = 4 if expected_paths else 0
    assert proc.returncode == expected_code, (label, proc.returncode, proc.stderr)
    report = json.loads(proc.stdout)
    assert report["success"] is (not expected_paths), (label, proc.stderr)
    failed_paths = []
    for entry in report["entries"]:
        for check in entry["asserts"]:
            if check["success"]:
                continue
            # A filter error also exits with 4. Require the actual predicate to fail.
            assert check["message"].startswith("Assert failure"), (label, check)
            line = lines[check["line"] - 1]
            assert line.startswith('jsonpath "'), (label, line)
            failed_paths.append(line.split('"', 2)[1])
    assert sorted(failed_paths) == sorted(expected_paths), (label, failed_paths, expected_paths)


def run():
    if not __debug__:
        raise SystemExit("These tests require assertions. Disable -O and unset PYTHONOPTIMIZE.")
    source = Path(__file__).with_name("bridge-networks.hurl").read_text(encoding="utf-8")
    with HTTPServer(("127.0.0.1", 0), Mock) as server, TemporaryDirectory() as folder:
        local = "http://127.0.0.1:" + str(server.server_port)
        replaced = source.replace("https://www.bitpont.com", local)
        lines = replaced.splitlines()
        commands = [s for s in lines if s.startswith(("GET ", "POST "))]
        assert commands == ["POST " + local + MCP] * 4 + ["GET " + local + API]
        file = Path(folder) / "check.hurl"
        file.write_text(replaced, encoding="utf-8")
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            for label, expected_paths, edit in cases():
                server.calls = []
                server.case = sample()
                if edit:
                    edit(server.case)
                proc = subprocess.run(
                    ["hurl", "--test", "--json", "--no-proxy", "127.0.0.1", "--max-time", "3",
                     "--retry", "0", str(file)],
                    cwd=folder, capture_output=True, timeout=10, text=True,
                    env={k: v for k, v in os.environ.items() if not k.startswith("HURL_")},
                )
                check_result(proc, label, expected_paths, lines)
                expected = ["initialize", "notifications/initialized", "tools/list", "tools/call", API]
                assert server.calls == expected[:len(server.calls)] and server.calls, label
                if not expected_paths:
                    assert server.calls == expected
                print("PASS", label)
        finally:
            server.shutdown()


if __name__ == "__main__":
    run()
