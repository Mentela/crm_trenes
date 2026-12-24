-- La aplicación (crm_app) puede corregir el nombre de una línea, un ramal o una estación (ADR 0011; REQ-PLA-007;
-- T1-401). Lo usa `corregirNombre` de `src/escritura.ts`, que exige el motivo y audita el nombre
-- anterior, el nuevo y el motivo en la misma transacción. Quién puede llamarla lo decide la ruta (T1-379), no la base.
--
-- UPDATE solo de la columna `nombre`: alcanza para el `select … for update` de la función. Va con `grant` por columna
-- porque `plataforma.otorgar_a_app` otorga la tabla entera. El código de la línea, el id del ramal y de la estación, y
-- de qué línea o ramal son, no se cambian: es la identidad con la que los nombran los demás módulos.
grant update (nombre) on lineas to crm_app;
grant update (nombre) on ramales to crm_app;
grant update (nombre) on estaciones to crm_app;
