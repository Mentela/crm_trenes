-- Lo que la aplicación (crm_app) puede hacer en el esquema eventos (ADR 0011; ADR 0003; T1-227).
-- Todo caso de uso publica su evento con `publicar` dentro de su transacción, y `publicar` solo hace un
-- `insert into eventos.outbox (id, tipo, version, ocurrido, datos, reservados)` (sin leer ni `returning`): crm_app
-- recibe USAGE sobre el esquema e INSERT solo sobre esas columnas.
-- Fuera del grant, a propósito: `despachado_en` (estado del despacho: crm_app no puede insertar un evento ya
-- despachado, que el despachador saltearía; ADR 0003), `publicado_en` (la pone la base con su default) y `seq`
-- (identity `generated always`; PostgreSQL no pide USAGE sobre su secuencia para insertar, así que no se otorga).
-- `plataforma.otorgar_a_app` otorga por tabla entera, no por columna: por eso el grant va explícito acá, con la
-- misma regla del ADR 0011 (solo DML, solo lo que la migración dice).
-- Nada sobre `recepciones`, `suscripciones` (con `secreto`, la clave HMAC) ni `entregas`, ni SELECT/UPDATE/DELETE
-- sobre el outbox: los usa el despachador del worker. Ojo: desde T0-41 el worker de producción atiende con
-- DATABASE_URL = crm_app (no hay rol propio de worker en ADR 0011), así que con solo esta migración el despachador
-- no puede leer ni marcar el outbox ni tocar esas tablas (42501): sus permisos, o un rol propio, quedan pendientes
-- en otra tarea.
-- Sin privilegios por defecto en el esquema: una tabla nueva de eventos no queda abierta a la aplicación sin que su
-- migración lo diga.
grant usage on schema eventos to crm_app;
grant insert (id, tipo, version, ocurrido, datos, reservados) on outbox to crm_app;
