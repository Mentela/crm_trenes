---
id: T1-137
titulo: Sucesos: bien afectado en un ramal de la línea, arrollamiento sin reclasificar e historial solo con rol reservado
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-31]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar lo que encontró la revisión automática de la PR #155 (T1-31, daños de terceros y arrollamientos, ya integrada): un bien afectado se puede ubicar en un ramal de otra línea y no queda marcado si cae fuera de la concesión, un suceso con el arrollamiento registrado se puede reclasificar y dejarlo colgado, el historial del conductor no usa el índice parcial y lo ve cualquiera que lea el suceso.

## Criterio de aceptación

- **Ubicación del bien afectado (REQ-SUC-027, REQ-RED-001; ubicación por ramal y km).** `registrarBienAfectado` (`src/aplicacion/danos.ts`) ubica el ramal y el km con `consultasDeRed.tramo` (ADR 0009 §2) a la fecha del suceso, dentro de la transacción, con el mismo criterio que `ubicar` de `src/aplicacion/sucesos.ts` para el suceso: **fuera de la concesión no se rechaza**, el daño ocurrió igual y el bien queda registrado y marcado (`fuera_de_la_concesion: true`, `tramo_id` null); dentro, se guarda el `tramo_id`. La marca va en `sucesos.bienes_afectados_del_dano` (migración nueva), sale en la respuesta y en el OpenAPI (`fueraDeLaConcesion`, como en el suceso). Si `tramo` no distingue un ramal inexistente de un km fuera de la concesión, los dos se registran marcados y se anota en Notas. Lo único que se rechaza es un ramal **dentro** de la concesión cuya `tramo.linea` no es la línea del suceso: 422 con su código (p. ej. `ramal-de-otra-linea`, con `errores` en `ramal`), porque es un error de carga y no un hecho fuera de la concesión. `DependenciasDelPlan` (`src/aplicacion/comun.ts`) o la dependencia que use `danos.ts` suma `consultasDeRed` (el plugin ya lo recibe). Tests en `src/http/danos.test.ts`: ramal inexistente o km fuera de la concesión → 201 con `fueraDeLaConcesion: true`; ramal de otra línea → 422 y no se guarda nada; ramal de la misma línea distinto del del suceso → 201 con `fueraDeLaConcesion: false`.
- **Reclasificar con arrollamiento registrado (REQ-SUC-026; CCT LF art. 34).** `editarSuceso` (`src/aplicacion/sucesos.ts`) responde 409 con su código (p. ej. `arrollamiento-registrado`) si el suceso tiene un arrollamiento en `sucesos.arrollamientos_del_suceso` y el cambio lo dejaría de ser (`esArrollamiento`/`abreArrollamiento` de `src/dominio/danos.ts` con la clasificación nueva). La comprobación vive en `src/aplicacion/arrollamientos.ts`, junto a `exigirLegajoDelArrollamiento`, y se llama al lado de `validarReclasificacionDelExpediente`. Se eligió el 409 (conservador) en lugar de filtrar el historial y el listado por la clasificación vigente: el seguimiento del conductor ya se abrió. Test: reclasificar un arrollamiento registrado a otra categoría → 409 y el suceso no cambia; reclasificar un suceso sin arrollamiento sigue igual.
- **Índice parcial en el historial.** En `historialDe` (`src/aplicacion/arrollamientos.ts`) se suma `.where("p.rol", "=", "conductor")` al join con `sucesos.personas_del_suceso`, y también en la subconsulta del legajo propio (`yo`), para que la consulta use el índice parcial de conductores. Test que siga dando el mismo historial (y, si la base de pruebas lo permite, un `EXPLAIN` que nombre el índice).
- **Historial solo con el rol reservado (Ley 25.326).** El `historial` del arrollamiento revela el vínculo entre un legajo y otros sucesos. `arrollamientoDelSuceso`, `leerArrollamiento` y `registrarArrollamiento` lo arman solo si el usuario tiene el rol `datos_reservados` (`tieneRol` de `@crm/identidad`, T1-86); para los demás sale vacío (`historial: []`) u omitido, documentado en el OpenAPI. Test con un usuario sin el rol (concesionario y CNRT) que no ve el historial y uno con el rol que sí.

## Fuentes

- Revisión automática de la PR #155 (T1-31), 2026-11-30.
- REQ-SUC-026, REQ-SUC-027; CCT LF art. 34; Ley 25.326; ADR 0009 §2.

## Notas

- Creada por T1-128 (2026-11-30).
- Ajustada por T1-150 (2026-12-01): un bien afectado fuera de la concesión se registra marcado en lugar de rechazarse con 422, como los sucesos fuera de la concesión (`ubicar`, `src/aplicacion/sucesos.ts`).
- Plan e implementación (T1-137, 2026-12-15), todo en `modulos/sucesos`:
  1. Bien afectado: `registrarBienAfectado` (`src/aplicacion/danos.ts`) recibe `DependenciasDeDanos` (lo del plan más `consultasDeRed`; la ruta ya le pasaba `DependenciasDeSucesos`) y ubica el bien con `ubicarBien` a la fecha del suceso, dentro de la transacción, después de los 404/409 de siempre. Fuera de la concesión se registra marcado (`fuera_de_la_concesion`, `tramo_id` null); dentro, con su `tramo_id`; un ramal concesionado de otra línea, 422 `ramal-de-otra-linea` con `errores` en `ramal`. Migración `0021-ubicacion-del-bien-afectado.sql` (0020 la reservó T1-324) con las dos columnas y el check «tramo solo dentro»; los bienes ya cargados quedan sin marca (no se reubican). `fueraDeLaConcesion` sale en la respuesta y en el OpenAPI.
  2. `tramo` del puerto de red **no distingue** un ramal inexistente de un km fuera de la concesión (los dos devuelven `dentro: false`): los dos se registran marcados, como pide el criterio.
  3. Reclasificación: `exigirArrollamientoVigente` (`src/aplicacion/arrollamientos.ts`) responde 409 `arrollamiento-registrado` si el suceso tiene el arrollamiento registrado y la clasificación nueva deja de ser una colisión con persona (`esArrollamiento` de `dominio/derivacion.ts`, el que usa `abreArrollamiento`: el legajo ya no cambia por `exigirLegajoDelArrollamiento`). `editarSuceso` la llama justo después de `validarReclasificacionDelExpediente`, con el suceso ya bloqueado: un solo renglón en `sucesos.ts`, para no chocar con la PR #336 (T1-223), que cambia el inicio de `editarSuceso`.
  4. Historial: `consultaDelHistorial` (exportada para el test del plan) filtra `p.rol = 'conductor'` en el join y en la subconsulta `yo`; el test hace `EXPLAIN` con `enable_seqscan = off` y comprueba que nombra `personas_del_suceso_conductor_por_legajo` (sin el filtro, no la nombra: se probó quitándolo).
  5. Rol reservado: `conHistorial` arma el historial solo con `tieneRol(usuario, "datos_reservados")`; para los demás se **omite** `historial` (no `[]`, para que una pantalla no lo confunda con «sin arrollamientos anteriores»). Documentado en el OpenAPI. Los tests existentes del historial (T1-31) leían con un concesionario sin el rol: ahora leen con un usuario con el rol (y uno con el rol restringido a C14 en lugar del subcontratista, que no puede tener el rol), sin quitar ninguna aserción; el del evento comprueba que sin el rol no sale `historial` en vez de `historial: []`. El entorno de `danos.test.ts` suma la empresa concesionaria (para aceptar el rol) y un ramal concesionado de San Martín.
  6. Requisitos: REQ-SUC-026 y REQ-SUC-027 ya estaban `hecho`; REQ-RED-001 es del módulo red-ferroviaria y no se toca.
  7. Verificación: `pnpm verificar` completo en verde (459 archivos, 4938 tests). Revisión hecha por el mismo agente con los criterios de `revisor-codigo` y `revisor-seguridad` (en esta sesión no hay herramienta de subagentes): sin problemas críticos ni altos. Sin pantallas: no corresponde e2e.
- Ajuste (revisión independiente de la PR #339, 2026-12-15): las tres rutas del arrollamiento (`POST` y `GET /sucesos/:id/arrollamiento`, `GET /sucesos/arrollamientos/:id`) responden siempre con `cache-control: no-store` (hook `onRequest` en `src/http/danos.ts`, como `datosReservados.ts` y `exportacion.ts`; vale con o sin el rol, en el 201 y en los errores), y cada lectura del historial del conductor con el rol `datos_reservados` queda auditada. La reubicación de los bienes afectados ya cargados al editar la fecha o la línea del suceso queda para T1-328.
