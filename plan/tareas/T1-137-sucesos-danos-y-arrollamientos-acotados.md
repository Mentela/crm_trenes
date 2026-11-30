---
id: T1-137
titulo: Sucesos: bien afectado en un ramal de la línea, arrollamiento sin reclasificar e historial solo con rol reservado
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-31]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar lo que encontró la revisión automática de la PR #155 (T1-31, daños de terceros y arrollamientos, ya integrada): un bien afectado se puede ubicar en un ramal que no existe o que es de otra línea, un suceso con el arrollamiento registrado se puede reclasificar y dejarlo colgado, el historial del conductor no usa el índice parcial y lo ve cualquiera que lea el suceso.

## Criterio de aceptación

- **Ramal del bien afectado (REQ-SUC-027; ubicación por ramal y km).** `registrarBienAfectado` (`src/aplicacion/danos.ts`) valida el ramal y el km contra la red con `consultasDeRed.tramo` (ADR 0009 §2) a la fecha del suceso: 422 con su código (p. ej. `ramal-invalido`, con `errores` en `ramal`) si la ubicación no está dentro de la concesión o si `tramo.linea` no es la línea del suceso. `DependenciasDelPlan` (`src/aplicacion/comun.ts`) o la dependencia que use `danos.ts` suma `consultasDeRed` (el plugin ya lo recibe). Si `tramo` no distingue un ramal inexistente de un km fuera de la concesión, se rechazan los dos (opción conservadora) y se anota en Notas. Tests en `src/http/danos.test.ts`: ramal inexistente → 422; ramal de otra línea → 422; ramal de la misma línea distinto del del suceso → 201.
- **Reclasificar con arrollamiento registrado (REQ-SUC-026; CCT LF art. 34).** `editarSuceso` (`src/aplicacion/sucesos.ts`) responde 409 con su código (p. ej. `arrollamiento-registrado`) si el suceso tiene un arrollamiento en `sucesos.arrollamientos_del_suceso` y el cambio lo dejaría de ser (`esArrollamiento`/`abreArrollamiento` de `src/dominio/danos.ts` con la clasificación nueva). La comprobación vive en `src/aplicacion/arrollamientos.ts`, junto a `exigirLegajoDelArrollamiento`, y se llama al lado de `validarReclasificacionDelExpediente`. Se eligió el 409 (conservador) en lugar de filtrar el historial y el listado por la clasificación vigente: el seguimiento del conductor ya se abrió. Test: reclasificar un arrollamiento registrado a otra categoría → 409 y el suceso no cambia; reclasificar un suceso sin arrollamiento sigue igual.
- **Índice parcial en el historial.** En `historialDe` (`src/aplicacion/arrollamientos.ts`) se suma `.where("p.rol", "=", "conductor")` al join con `sucesos.personas_del_suceso`, y también en la subconsulta del legajo propio (`yo`), para que la consulta use el índice parcial de conductores. Test que siga dando el mismo historial (y, si la base de pruebas lo permite, un `EXPLAIN` que nombre el índice).
- **Historial solo con el rol reservado (Ley 25.326).** El `historial` del arrollamiento revela el vínculo entre un legajo y otros sucesos. `arrollamientoDelSuceso`, `leerArrollamiento` y `registrarArrollamiento` lo arman solo si el usuario tiene el rol `datos_reservados` (`tieneRol` de `@crm/identidad`, T1-86); para los demás sale vacío (`historial: []`) u omitido, documentado en el OpenAPI. Test con un usuario sin el rol (concesionario y CNRT) que no ve el historial y uno con el rol que sí.

## Fuentes

- Revisión automática de la PR #155 (T1-31), 2026-11-30.
- REQ-SUC-026, REQ-SUC-027; CCT LF art. 34; Ley 25.326; ADR 0009 §2.

## Notas

- Creada por T1-128 (2026-11-30).
