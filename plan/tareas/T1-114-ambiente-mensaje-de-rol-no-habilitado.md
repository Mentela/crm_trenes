---
id: T1-114
titulo: Ambiente: las pantallas muestran el motivo de rol reservado no habilitado
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-113]
requisitos: []
requiere_humano: false
---

## Objetivo

Que `modulos/ambiente/src/web/comun.tsx` traduzca el motivo `rol-reservado-no-habilitado` que distingue T1-113, en lugar de mostrar el mensaje genérico.

## Criterio de aceptación

- Ante ese motivo, la pantalla de ambiente muestra el aviso de asignación de roles. Test de componente.

## Fuentes

- Revisión de la PR #126 (sesión de revisión); T1-113.

## Notas

- Creada por T1-104 (2026-11-30).

- Hecha (2026-11-30). Plan y resultado:
  - Plan: test de componente primero sobre la portada de campo (`Campo.test.tsx`), que monta `Pendientes`; después la rama del motivo en `textoDelEnvio` de `comun.tsx`.
  - `src/web/comun.tsx`: `textoDelEnvio` traduce `detenido: "rol-reservado-no-habilitado"` con el mismo aviso que fija el contrato de `plataforma/ui/SPEC.md` para la web («Tu usuario tiene un rol que no corresponde a tu empresa: pedí que revisen tu asignación de roles») y agrega que lo pendiente queda guardado en el teléfono. Antes ese motivo caía en «No había nada para enviar.».
  - Tests (`src/web/Campo.test.tsx`): con ese 403 el aviso aparece tras «Enviar ahora», el registro sigue «Pendiente de envío» y sin «Descartar» (falla sin el cambio); un 403 con otro código sigue siendo «Rechazado» con su motivo junto al registro y sin el aviso.
  - La tarea no tiene requisitos (`requisitos: []`): los tests no llevan REQ en el título y no cambia ningún `Estado:` en `plan/requisitos/`. No es un patrón nuevo: `docs/arquitectura.md` no cambia.
  - Verificación: `pnpm verificar` en verde (330 archivos, 3139 tests) y `pnpm --filter @crm/web e2e` en verde (140 tests, 375 y 1280 px). No se agregó un e2e del aviso: el journey solo se reproduce con la API falsa de `apps/web/e2e/`, fuera del módulo.
  - Revisión: la sesión no tenía herramienta de subagentes, así que la revisión de `revision/SKILL.md` se hizo con el rol de `revisor-codigo` sobre el diff (51 líneas, sin auth ni datos). Sin hallazgos críticos ni altos.
  - Queda fuera (otra tarea si se quiere): `mensajeDeError` de `src/web/api.ts` dice «Tu rol no permite ver la línea de base.» ante cualquier 403 de lectura, y el alta en línea de `Captura.tsx` muestra el `title`/`detail` del problema; ninguno distingue el código `rol-reservado-no-habilitado`. Con T1-109 la web muestra además su aviso global vía `alRolNoHabilitado`.
