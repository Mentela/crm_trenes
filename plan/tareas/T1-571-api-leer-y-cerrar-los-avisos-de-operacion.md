---
id: T1-571
titulo: API: leer y cerrar los avisos de operación
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-570]
requisitos: []
requiere_humano: true
---

## Objetivo

Que la pantalla pueda pedir los avisos de [T1-570](T1-570-operacion-avisos-para-quien-opera-el-sistema.md) y cerrar a mano el de una máquina dada de baja.

## Criterio de aceptación

- Una ruta que lista los abiertos y los resueltos de los últimos 30 días, y otra que cierra uno a mano con su motivo. Las dos exigen el rol `administracion` y quedan auditadas, sin la máquina ni la ruta del disco.
- Cualquier otro rol recibe 403, también el concesionario sin ese rol, un subcontratista, un operador y la CNRT.
- Cerrar uno que ya está resuelto responde 409 y no cambia quién lo cerró.
- Tests por ruta, atendidos con `crm_app`. OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md); Ley 25.326, art. 9.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 8 (Identidad y permisos de la base).
- Recomendada por la sesión de revisión en la PR #580, 2026-12-28, y decidida por Lorenzo al integrar la de T1-577.
