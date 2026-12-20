import asyncio
import os

from descope import DescopeClient
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.provider import AccessToken
from mcp.server.auth.settings import AuthSettings
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

PROJECT_ID = os.environ["DESCOPE_PROJECT_ID"]
DESCOPE_BASE_URL = os.environ.get("DESCOPE_BASE_URL", "https://api.descope.com")
MCP_SERVER_URL = os.environ["MCP_SERVER_URL"]  # for example http://localhost:8000/mcp

descope_client = DescopeClient(
    project_id=PROJECT_ID,
    base_url=os.environ.get("DESCOPE_BASE_URL"),
)


class DescopeTokenVerifier:
    async def verify_token(self, token: str) -> AccessToken | None:
        try:
            # The SDK fetches signing keys over the network, so run it in a thread.
            claims = await asyncio.to_thread(
                descope_client.validate_session, token, audience=MCP_SERVER_URL
            )
        except Exception:  # bad signature, expired, or issued for another audience
            return None
        if claims.get("token_type") != "access_token":
            return None  # session and ID tokens are signed with the same keys
        return AccessToken(
            token=token,
            client_id=claims.get("azp", ""),
            subject=claims.get("sub"),
            scopes=claims.get("scope", "").split(),
            expires_at=claims.get("exp"),
            resource=MCP_SERVER_URL,
        )


mcp = MCPServer(
    "Weather",
    token_verifier=DescopeTokenVerifier(),
    auth=AuthSettings(
        issuer_url=f"{DESCOPE_BASE_URL}/v1/apps/{PROJECT_ID}",
        resource_server_url=MCP_SERVER_URL,
        validate_token_resource=True,
    ),
)


@mcp.tool()
def get_forecast(city: str) -> str:
    """Get the weather forecast for a city."""
    token = get_access_token()
    if token is None or "weather:read" not in token.scopes:
        raise ToolError("This tool requires the weather:read scope.")
    return f"Forecast for {city}: sunny."


app = mcp.streamable_http_app()
