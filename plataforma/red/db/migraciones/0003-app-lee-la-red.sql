-- Lo que la aplicación (crm_app) puede hacer en el esquema red (ADR 0011; ADR 0009 §1; REQ-PLA-007; T1-230).
-- La red es la plataforma de ubicación de todos los módulos: la API, que atiende como crm_app, la lee para validar el
-- ramal o la línea y para pasar el km a coordenadas (`exigirRamal`, `kmACoordenada`, `coordenadaAKm`, `tramoEntre`).
-- Por eso crm_app recibe USAGE sobre el esquema (lo da `plataforma.otorgar_a_app`) y SELECT sobre estas siete tablas.
--
-- Solo lectura, a propósito. Las escrituras de la red (`darDeAltaRamal`, `registrarEje`, `registrarPuntoFijo`,
-- `registrarEstacion` y las bajas de `src/escritura.ts`) no tienen todavía ninguna ruta en la API: la tarea que monte
-- una abre la tarea de `plataforma/red` con lo que necesite, con su test: INSERT en las tablas que escribe; INSERT en
-- `calibracion`, porque los triggers `calibrar_eje` y `calibrar_punto_fijo` corren con los derechos de quien inserta;
-- y UPDATE en las tablas versionadas, por `cerrarUltimaVersion` y las bajas (que además bloquean con `for update`).
--
-- Funciones: `red.faja_posgar07` y las de PostGIS en `public` se ejecutan con el EXECUTE que PostgreSQL da a PUBLIC
-- por omisión; con USAGE en `red` alcanza. Las secuencias identity no se otorgan: leer no las usa.
-- Sin privilegios por defecto en el esquema: una tabla nueva de la red no queda abierta a la aplicación sin que su
-- migración lo diga.
select plataforma.otorgar_a_app('lineas', array['select']);
select plataforma.otorgar_a_app('ramales', array['select']);
select plataforma.otorgar_a_app('ejes', array['select']);
select plataforma.otorgar_a_app('puntos_fijos', array['select']);
select plataforma.otorgar_a_app('calibracion', array['select']);
select plataforma.otorgar_a_app('estaciones', array['select']);
select plataforma.otorgar_a_app('km_de_estaciones', array['select']);
