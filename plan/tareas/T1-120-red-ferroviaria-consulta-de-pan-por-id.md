---
id: T1-120
titulo: Red ferroviaria: consulta de un paso a nivel por id en el contrato para otros módulos
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-41]
requisitos: []
requiere_humano: false
---

## Objetivo

Sumar a `ConsultasDeRed` (`src/contratos.ts`) una consulta que, dado el id de un paso a nivel, devuelva si existe, si está vigente a una fecha, y su línea, ramal y km. Sucesos la usa en T1-118 para validar el cruce antes de publicar el cierre.

## Criterio de aceptación

- `pasoANivel(conexion, { id, fecha })` devuelve `{ id, linea, ramal, km, vigente }`, o `null` si no existe.
- Tests: un PaN vigente, uno dado de baja antes de la fecha y un id inexistente.
- La consulta respeta el ADR 0009: solo lectura y sin exponer tablas.

## Fuentes

- Revisión de la #139 (sesión de revisión); [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md).

## Notas

- Creada por T1-119 (2026-11-30).
- Plan (T1-120, 2026-12-01): 1) tests de integración en `src/consultasDePasosANivel.test.ts` contra la base efímera (PaN vigente, PaN dado de baja antes de la fecha, id inexistente o sin forma de id, fecha inválida); 2) tipos `ConsultaDePasoANivel` y `PasoANivelPorId` y el método opcional `pasoANivel` en `ConsultasDeRed` (`src/contratos.ts`); 3) la lectura `pasoANivelPorId` en `src/aplicacion/pasosANivel.ts` y su cableado en `crearConsultasDeRed()` (`src/consultas.ts`); 4) documentarlo en `SPEC.md`.
- Hecho: `pasoANivel(conexion, { id, fecha })` devuelve `{ id, linea, ramal, km, vigente }` congelado, o `null` si el PaN no existe (también si el id no tiene forma de id). `vigente` es verdadero si una versión de los atributos cubre la fecha y el PaN no tiene su baja para entonces: el día de la baja ya no rige, y antes de que el listado lo cargara tampoco. Un PaN dado de baja sigue existiendo (contrato 24.3.3), con `vigente: false`. Una fecha inválida se rechaza con `ubicacion-invalida`. Solo lectura con la conexión del consumidor (también su transacción) y sin columnas de la base (ADR 0009 §2). Es opcional en la interfaz, como los demás métodos agregados, para no romper las implementaciones en memoria de los consumidores.
- Requisitos: la tarea no declara requisitos; los tests citan REQ-RED-013 y REQ-RED-014, que ya estaban `hecho`.
- Verificación: `pnpm verificar` en verde (376 archivos, 3606 tests; límites y trazabilidad ok). Sin pantallas: no corresponde e2e. La sesión no tenía herramienta de subagentes: la revisión se hizo con los criterios de `revisor-codigo` y `revisor-seguridad`, sin hallazgos (SQL parametrizado, solo lectura, nada de otras tablas en la respuesta).
