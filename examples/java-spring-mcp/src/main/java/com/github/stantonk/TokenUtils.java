package com.github.stantonk;

import com.descope.exception.DescopeException;
import io.modelcontextprotocol.server.McpSyncServerExchange;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Utility class for handling token extraction and validation.
 */
public class TokenUtils {
    private static final Logger log = LoggerFactory.getLogger(TokenUtils.class);
    private static final AuthenticationService authService = new AuthenticationService();

    // Request attributes set by App.McpServlet and copied into the MCP transport context
    public static final String AUTH_TOKEN_ATTRIBUTE = "descope.authToken";
    public static final String USER_ID_ATTRIBUTE = "descope.userId";

    /**
     * Validate token and get user ID with required scopes
     * 
     * @param exchange The MCP exchange carrying the authenticated request's transport context
     * @param requiredScopes The scopes required for the operation
     * @return TokenValidationResult containing both the inbound token and user ID
     * @throws RuntimeException if token validation fails
     */
    public static TokenValidationResult validateTokenAndGetUser(McpSyncServerExchange exchange, String[] requiredScopes) {
        try {
            String authToken = (String) exchange.transportContext().get(AUTH_TOKEN_ATTRIBUTE);
            String userId = (String) exchange.transportContext().get(USER_ID_ATTRIBUTE);
            
            if (authToken == null || userId == null) {
                throw new RuntimeException("No authentication info found. User must be authenticated first.");
            }

            // Validate scopes if required
            if (requiredScopes != null && requiredScopes.length > 0) {
                authService.validateTokenWithScopes(authToken, requiredScopes);
                log.debug("User {} has required scopes: {}", userId, requiredScopes);
            }
            
            log.debug("Token validated successfully for user: {} with scopes: {}", userId, requiredScopes);
            return new TokenValidationResult(authToken, userId);
            
        } catch (DescopeException e) {
            log.error("Token validation failed", e);
            throw new RuntimeException("Authentication failed: " + e.getMessage());
        } catch (Exception e) {
            log.error("Unexpected error during token validation", e);
            throw new RuntimeException("Authentication failed: " + e.getMessage());
        }
    }

    /**
     * Result class containing both the inbound token and user ID
     */
    public static class TokenValidationResult {
        private final String inboundToken;
        private final String userId;

        public TokenValidationResult(String inboundToken, String userId) {
            this.inboundToken = inboundToken;
            this.userId = userId;
        }

        public String getInboundToken() {
            return inboundToken;
        }

        public String getUserId() {
            return userId;
        }
    }
}
