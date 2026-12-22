import asyncio

import httpx2
import pytest
from conftest import PROJECT_ID
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

INITIALIZE = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": "tests", "version": "1"},
    },
}


def initialize(url, token=None):
    headers = {"Accept": "application/json, text/event-stream"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return httpx2.post(url, headers=headers, json=INITIALIZE)


def call_forecast(url, token):
    async def run():
        async with (
            httpx2.AsyncClient(headers={"Authorization": f"Bearer {token}"}) as http,
            streamable_http_client(url, http_client=http) as streams,
            ClientSession(streams[0], streams[1]) as session,
        ):
            await session.initialize()
            return await session.call_tool("get_forecast", {"city": "Paris"})

    return asyncio.run(run())


def test_request_without_token_points_to_metadata(server_url):
    response = initialize(server_url)
    assert response.status_code == 401
    assert "resource_metadata=" in response.headers["www-authenticate"]


def test_metadata_names_server_and_descope_issuer(server_url):
    origin = server_url.removesuffix("/mcp")
    metadata = httpx2.get(f"{origin}/.well-known/oauth-protected-resource/mcp").json()
    assert metadata["resource"] == server_url
    assert metadata["authorization_servers"] == [f"https://api.descope.com/v1/apps/{PROJECT_ID}"]


@pytest.mark.parametrize(
    ("case", "token_args"),
    [
        ("audience is only the project ID", {"aud": PROJECT_ID}),
        ("audience is another resource", {"aud": "https://other.example.com/mcp"}),
        ("session token without token_type", {"token_type": None, "drn": "DS"}),
        ("expired token", {"exp": 1}),
    ],
)
def test_rejects_tokens_not_issued_for_this_server(server_url, make_token, case, token_args):
    token_args.setdefault("aud", server_url)
    assert initialize(server_url, make_token(**token_args)).status_code == 401, case


def test_rejects_malformed_token(server_url):
    assert initialize(server_url, "not.a.jwt").status_code == 401


def test_accepts_access_token_for_this_server(server_url, make_token):
    assert initialize(server_url, make_token(aud=server_url)).status_code == 200


def test_tool_runs_with_required_scope(server_url, make_token):
    result = call_forecast(server_url, make_token(aud=server_url, scope="weather:read"))
    assert not result.is_error
    assert result.content[0].text == "Forecast for Paris: sunny."


def test_tool_fails_without_required_scope(server_url, make_token):
    result = call_forecast(server_url, make_token(aud=server_url, scope="openid"))
    assert result.is_error
    assert "weather:read" in result.content[0].text
