-- Lo que la aplicación (crm_app) puede hacer en el esquema informes (ADR 0011; T1-231). La API emite informes con su
-- conexión (por ejemplo, el estado de situación de modulos/sucesos): `crearInformes` busca por clave y por id
-- (SELECT), registra con `insert … on conflict do nothing returning *` (INSERT, y SELECT para el returning).
-- Solo eso: un informe emitido es inalterable (triggers emitidos_inalterables y emitidos_sin_truncate de
-- 0001-informes.sql; arquitectura, «Inalterabilidad»), así que ni UPDATE ni DELETE, y sin privilegios por defecto:
-- una tabla nueva de informes no queda abierta a la aplicación sin que su migración lo diga.
-- `otorgar_a_app` también otorga USAGE sobre el esquema.
select plataforma.otorgar_a_app('emitidos', array['select', 'insert']);
