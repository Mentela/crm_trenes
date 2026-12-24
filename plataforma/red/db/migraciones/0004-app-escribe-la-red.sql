-- Lo que la aplicación (crm_app) puede escribir en el esquema red (ADR 0011; ADR 0009 §1; REQ-PLA-007; T1-378).
-- Suma a la lectura de la 0003 solo lo que usan las funciones de `src/escritura.ts` que montan las rutas de
-- `modulos/red-ferroviaria`: la carga inicial y la corrección de atributos (T1-379) y los cambios de extensión
-- (T1-382). Quién puede llamarlas (rol, alcance, acto del Concedente, confirmación) lo deciden esas rutas, no la base.
--
-- INSERT en las siete tablas: `darDeAltaLinea`, `darDeAltaRamal`, `registrarEje`, `registrarPuntoFijo`,
-- `registrarEstacion` y `cambiarKmDeEstacion`. En `calibracion` nadie inserta a mano: lo hacen los triggers
-- `calibrar_eje` y `calibrar_punto_fijo`, que corren con los derechos de quien inserta el eje o el punto fijo.
-- Las secuencias identity (`generated always`) no necesitan permiso propio.
select plataforma.otorgar_a_app('lineas', array['insert']);
select plataforma.otorgar_a_app('ramales', array['insert']);
select plataforma.otorgar_a_app('ejes', array['insert']);
select plataforma.otorgar_a_app('puntos_fijos', array['insert']);
select plataforma.otorgar_a_app('calibracion', array['insert']);
select plataforma.otorgar_a_app('estaciones', array['insert']);
select plataforma.otorgar_a_app('km_de_estaciones', array['insert']);

-- UPDATE solo de la baja (`vigente_hasta`) en las tres tablas por versiones: es la única columna que cambian
-- `cerrarUltimaVersion` y `darDeBaja`, y alcanza para su `select … for update`, que pide UPDATE en alguna columna. Va
-- con `grant` por columna porque `otorgar_a_app` otorga la tabla entera, y así pisar el km, el eje o el inicio de una
-- versión falla por permiso y no solo por el trigger `pisar` de la 0002. Una baja ya puesta no se mueve (trigger `baja`).
grant update (vigente_hasta) on ejes to crm_app;
grant update (vigente_hasta) on puntos_fijos to crm_app;
grant update (vigente_hasta) on km_de_estaciones to crm_app;

-- No se otorga: DELETE ni TRUNCATE en ninguna tabla (la historia de la red no se borra); UPDATE en `lineas`,
-- `ramales`, `estaciones` ni `calibracion` (ninguna función de `src/escritura.ts` los cambia: corregir el nombre de una
-- línea, un ramal o una estación pide antes su función y su permiso); ni privilegios por defecto en el esquema.
