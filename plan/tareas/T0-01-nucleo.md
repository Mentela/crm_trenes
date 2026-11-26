---
id: T0-01
titulo: Núcleo: errores RFC 9457, ids y reloj
etapa: 0
modulo: plataforma/nucleo
estado: hecha
depende: []
requisitos: [REQ-PLA-001]
requiere_humano: false
---

## Objetivo

Paquete `@crm/nucleo` con el error de dominio y su conversión a problem+json, ids con prefijo y un reloj inyectable. Es el ejemplo canónico del esqueleto.

## Criterio de aceptación

- `ErrorDeDominio` lleva código, estado HTTP y detalle; `aProblema()` lo convierte a RFC 9457
- Un error desconocido se convierte en 500 genérico sin filtrar el mensaje interno
- `relojFijo()` permite tests deterministas

## Fuentes

- docs/adr/0001
- Estándar `/delta4c-dev:api`

## Notas

- Hecha a mano en la PR del plan raíz como ejemplo del patrón.
