-- Lo que la aplicación (crm_app) puede hacer en el esquema eventos (ADR 0011; ADR 0003; T1-227).
-- Todo caso de uso publica su evento con `publicar` dentro de su transacción, y `publicar` solo hace un
-- `insert into eventos.outbox` (sin leer ni `returning`): crm_app recibe solo INSERT sobre el outbox, más USAGE
-- sobre el esquema, que `otorgar_a_app` agrega. La columna `seq` es identity: PostgreSQL no pide USAGE sobre su
-- secuencia para insertar, así que no se otorga.
-- Nada sobre `recepciones`, `suscripciones` (con `secreto`, la clave HMAC) ni `entregas`, ni SELECT/UPDATE/DELETE
-- sobre el outbox: los usa el despachador del worker, que hoy corre con la credencial dueña (T0-41).
-- Sin privilegios por defecto en el esquema: una tabla nueva de eventos no queda abierta a la aplicación sin que su
-- migración lo diga.
select plataforma.otorgar_a_app('outbox', array['insert']);
