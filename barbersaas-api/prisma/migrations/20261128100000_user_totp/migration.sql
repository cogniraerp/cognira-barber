-- Verificación en dos pasos (TOTP, apps como Google Authenticator) por usuario.
-- El secreto va cifrado (AES-256-GCM, CryptoService); los códigos de respaldo, como hash SHA-256.
ALTER TABLE users
  ADD COLUMN totp_secret_enc      bytea,
  ADD COLUMN totp_key_version     integer,
  ADD COLUMN totp_enabled_at      timestamptz(6),
  ADD COLUMN totp_recovery_hashes text[] NOT NULL DEFAULT '{}',
  -- Último paso de 30 s aceptado: el mismo código no se puede reutilizar.
  ADD COLUMN totp_last_step       bigint,
  -- Intentos fallidos seguidos y bloqueo temporal (anti fuerza bruta por cuenta, no solo por IP).
  ADD COLUMN totp_failed_count    integer NOT NULL DEFAULT 0,
  ADD COLUMN totp_locked_until    timestamptz(6);
