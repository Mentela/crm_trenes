---
id: T1-653
titulo: Base: comprobar una exportación con archivos de más de 2 GB
etapa: 1
modulo: plataforma/db
estado: lista
depende: [T1-644]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

`verificarExportacion` lee cada archivo entero en memoria. Con uno de más de 2 GB no puede, y a quien recibe el paquete le dice que el archivo falta. **Va antes de la primera exportación completa real.**

## Criterio de aceptación

Tests vistos en rojo antes, sin sumar archivos de más de 2 GB al CI.

- Lee cada archivo por trozos y calcula la misma huella que hoy.
- Distingue «falta» de «no se pudo leer», y de «la huella no coincide». Nunca da por bueno un archivo que no pudo leer.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-011; técnico 9.2.6

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- Pedida por la sesión de revisión en la PR #648, 2026-12-30.
