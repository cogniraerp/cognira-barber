-- Notificaciones push (Web Push): un registro por teléfono/navegador de cada persona.
-- Solo agrega: un valor de enum y una tabla nueva.
ALTER TYPE "message_channel" ADD VALUE IF NOT EXISTS 'push';

CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "last_success_at" TIMESTAMPTZ(6),
    -- Baja lógica: la persona la apaga o el servicio de push responde que ya no existe (404/410).
    "revoked_at" TIMESTAMPTZ(6),
    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions"("user_id");
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Solo procesos internos (contexto 'system'), como auth_tokens: la API filtra por el usuario.
GRANT SELECT, INSERT, UPDATE ON push_subscriptions TO barbersaas_app;
SELECT app.enable_rls('push_subscriptions');
CREATE POLICY push_subscriptions_system ON push_subscriptions FOR ALL TO barbersaas_app
  USING (app.platform_role() = 'system') WITH CHECK (app.platform_role() = 'system');
