-- Keep passwordSet accurate on credential deletion and index OAuth token expiries for cleanup.
CREATE TRIGGER IF NOT EXISTS auth_password_deleted
AFTER DELETE ON auth_account
WHEN OLD.providerId = 'credential'
BEGIN
  UPDATE auth_user SET passwordSet = 0 WHERE id = OLD.userId;
END;

CREATE INDEX IF NOT EXISTS oauth_access_token_expires_idx ON oauthAccessToken (expiresAt);
CREATE INDEX IF NOT EXISTS oauth_refresh_token_expires_idx ON oauthRefreshToken (expiresAt);
