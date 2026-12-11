-- Congregación → Configuración → «Avisos de predicación»: apagado, las salidas de predicación no generan avisos (ni en
-- Mi Panel ni push) y se oculta el botón para reenviarlos. Encendido por omisión (como hasta ahora).
ALTER TABLE congregations ADD COLUMN preaching_notifications_enabled INTEGER NOT NULL DEFAULT 1;
