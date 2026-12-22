"""Start server.py against a local signing key, so tests need no Descope project.

The Descope Python SDK reads DESCOPE_PUBLIC_KEY instead of fetching the project's
keys, so tokens signed with the matching private key validate like real ones.
"""

import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx2
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm

PROJECT_ID = "Ptestproject"
KID = "test-key"


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="session")
def signing_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture(scope="session")
def server_url(signing_key):
    port = _free_port()
    url = f"http://localhost:{port}/mcp"
    jwk = json.loads(RSAAlgorithm.to_jwk(signing_key.public_key()))
    jwk.update(kid=KID, alg="RS256", use="sig")
    env = dict(
        os.environ,
        DESCOPE_PROJECT_ID=PROJECT_ID,
        MCP_SERVER_URL=url,
        DESCOPE_PUBLIC_KEY=json.dumps(jwk),
    )
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "server:app", "--port", str(port)],
        cwd=Path(__file__).resolve().parent.parent,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    deadline = time.time() + 20
    while time.time() < deadline:
        try:
            httpx2.get(f"http://localhost:{port}/.well-known/oauth-protected-resource/mcp")
            break
        except httpx2.TransportError:
            if proc.poll() is not None:
                raise RuntimeError(proc.stdout.read().decode()) from None
            time.sleep(0.2)
    else:
        proc.kill()
        raise RuntimeError("server.py did not start")
    yield url
    proc.terminate()
    proc.wait(timeout=10)


@pytest.fixture(scope="session")
def make_token(signing_key):
    def make(aud, scope="weather:read", token_type="access_token", **claims):
        now = int(time.time())
        payload = {
            "iss": f"https://api.descope.com/v1/apps/{PROJECT_ID}",
            "sub": "U123",
            "aud": aud,
            "scope": scope,
            "azp": "test-client",
            "iat": now,
            "exp": now + 600,
            **claims,
        }
        if token_type is not None:
            payload["token_type"] = token_type
        return jwt.encode(payload, signing_key, algorithm="RS256", headers={"kid": KID})

    return make
