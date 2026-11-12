ALTER TABLE auth_user ADD COLUMN passwordSet INTEGER NOT NULL DEFAULT 0;
UPDATE auth_user SET passwordSet = EXISTS (
  SELECT 1 FROM auth_account WHERE userId=auth_user.id AND providerId='credential' AND password IS NOT NULL
);
CREATE TRIGGER auth_password_created AFTER INSERT ON auth_account
WHEN NEW.providerId='credential' AND NEW.password IS NOT NULL
BEGIN UPDATE auth_user SET passwordSet=1 WHERE id=NEW.userId; END;
CREATE TRIGGER auth_password_updated AFTER UPDATE OF password ON auth_account
WHEN NEW.providerId='credential'
BEGIN UPDATE auth_user SET passwordSet=(NEW.password IS NOT NULL) WHERE id=NEW.userId; END;
