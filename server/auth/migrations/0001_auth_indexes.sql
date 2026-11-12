CREATE INDEX auth_session_expiry_idx ON auth_session(expiresAt);
CREATE INDEX auth_verification_expiry_idx ON auth_verification(expiresAt);
CREATE INDEX auth_rate_limit_time_idx ON auth_rate_limit(lastRequest);
CREATE UNIQUE INDEX auth_account_provider_idx ON auth_account(providerId, accountId);
