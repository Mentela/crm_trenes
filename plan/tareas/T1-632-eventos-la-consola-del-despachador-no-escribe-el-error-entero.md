---
id: T1-632
titulo: Eventos: la consola del despachador no escribe el error entero
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-582]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Desde [T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md) el log del worker lleva solo un resumen de cada error. En `plataforma/eventos` quedan tres restos.

## Criterio de aceptación

- La consola de respaldo del despachador, cuando falla `alFallar`, escribe el resumen y no el error entero (test con un error que cita un nombre).
- `IntentoFallido` deja de decir que el mensaje del error quedó en el log del worker.
- Los dos avisos que el despachador manda como `Error` tienen clase propia. El worker los sigue mostrando enteros mientras los reconozca por su texto (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; Ley 25.326, arts. 4 y 9

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Pedida por la sesión de revisión en la PR #621, 2026-12-30.
