-- Lo que la aplicación (crm_app) puede escribir en el esquema red (ADR 0011; ADR 0009 §1; REQ-PLA-007; T1-378).
-- Suma a la lectura de la 0003 solo lo que usan las funciones de `src/escritura.ts` que montan las rutas de
-- `modulos/red-ferroviaria`: la carga inicial y la corrección de atributos (T1-379) y los cambios de extensión
-- (T1-382). Quién puede llamarlas (rol, alcance, acto del Concedente, confirmación) lo deciden esas rutas, no la base.
--
-- INSERT en `lineas`, `ramales` y `estaciones` (`darDeAltaLinea`, `darDeAltaRamal`, `registrarEstacion`). Las
-- secuencias identity (`generated always`) no necesitan permiso propio.
select plataforma.otorgar_a_app('lineas', array['insert']);
select plataforma.otorgar_a_app('ramales', array['insert']);
select plataforma.otorgar_a_app('estaciones', array['insert']);

-- En las tres tablas por versiones, INSERT por columna y sin `vigente_hasta`: una versión nace abierta. Si no, la
-- aplicación podría agregar una ya cerrada en el pasado y reescribir la historia (dónde caía una estación años atrás).
-- Va con `grant` por columna porque `otorgar_a_app` otorga la tabla entera.
grant insert (ramal, eje, vigente_desde) on ejes to crm_app;
grant insert (ramal, km, ubicacion, vigente_desde) on puntos_fijos to crm_app;
grant insert (estacion, ramal, km, vigente_desde) on km_de_estaciones to crm_app;

-- UPDATE solo de la baja (`vigente_hasta`) en esas tres tablas: es la única columna que cambian `cerrarUltimaVersion` y
-- `darDeBaja`, y alcanza para su `select … for update`, que pide UPDATE en alguna columna. Así pisar el km, el eje o el
-- inicio de una versión falla por permiso y no solo por el trigger `pisar` de la 0002. Una baja ya puesta no se mueve
-- (trigger `baja`).
grant update (vigente_hasta) on ejes to crm_app;
grant update (vigente_hasta) on puntos_fijos to crm_app;
grant update (vigente_hasta) on km_de_estaciones to crm_app;

-- `calibracion` la escriben solo los triggers `calibrar_eje` y `calibrar_punto_fijo`: corren con los derechos de su
-- dueño, así crm_app no necesita INSERT y no puede poner una fracción a mano. `pg_temp` va al final para que una tabla
-- temporal no reemplace a ninguna. Sin EXECUTE de PUBLIC, nadie los puede colgar de una tabla propia; dispararlos no
-- lo pide.
alter function calibrar_eje() security definer set search_path = pg_catalog, red, public, pg_temp;
alter function calibrar_punto_fijo() security definer set search_path = pg_catalog, red, public, pg_temp;
revoke execute on function calibrar_eje() from public;
revoke execute on function calibrar_punto_fijo() from public;

-- No se otorga: nada en `calibracion` además de leerla; DELETE ni TRUNCATE en ninguna tabla (la historia de la red no
-- se borra); UPDATE en `lineas`, `ramales` ni `estaciones` (ninguna función de `src/escritura.ts` los cambia: corregir
-- el nombre de una línea, un ramal o una estación pide antes su función y su permiso); ni privilegios por defecto.
