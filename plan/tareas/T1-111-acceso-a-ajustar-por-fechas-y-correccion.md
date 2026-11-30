---
id: T1-111
titulo: Acceso: «a ajustar» por fechas, corrección de fecha sin borrar un silencio con convenios y convenio con modelo vigente
etapa: 1
modulo: modulos/acceso
estado: lista
depende: [T1-96]
requisitos: []
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión posterior de la PR #125 (T1-96). Tocan el silencio positivo, que tiene efecto legal (pliego técnico 5.4.2.3), así que la integra una persona.

## Criterio de aceptación

- Un convenio queda «a ajustar» según las **fechas**: el que se firmó con un modelo cuenta solo si después de esa firma se aprobó o quedó utilizable un modelo posterior. Ya no se compara el `numero` de versión, como hoy en `aplicacion/convenios.ts` (`va.numero < mv.numero`) y en `dominio/versiones.ts` (`necesitaAjuste`). Test REQ-ACC-005 con dos casos:
  - A: se aprueba v3 y después v2 queda utilizable por silencio. Un convenio firmado con v2 **no** queda a ajustar contra v3.
  - B: v3 queda utilizable, se firma un convenio con v3 y después se aprueba v2. El convenio **sí** queda a ajustar.
- `presentarVersion` o `reemplazar` con `correccion` no deja reemplazada hacia atrás una versión cuyo silencio venció y que ya tiene convenios firmados. Responde 409, y lee los convenios dentro de la transacción. La versión correctora solo puede corregir la fecha: mismo título, misma referencia y mismos cambios. Test REQ-ACC-003.
- `registrarConvenio` exige que la versión del modelo haya estado vigente a la fecha de firma (aprobada o utilizable por silencio). Rechaza un borrador, una versión observada o una rechazada.

## Fuentes

- Revisión posterior de la PR #125 (sesión de revisión, 2026-11-30).
- Pliego técnico 5.4.2.3; [plan/requisitos/ACC.md](../requisitos/ACC.md).

## Notas

- REQ-ACC-003 y REQ-ACC-005 ya están `hecho` (T1-96): esta tarea agrega tests que los nombran en el título, pero no cambia su estado.

- Creada por T1-104 (2026-11-30).
