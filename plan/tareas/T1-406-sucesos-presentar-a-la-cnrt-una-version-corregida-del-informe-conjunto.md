---
id: T1-406
titulo: Sucesos: presentar a la CNRT una versión corregida del informe conjunto
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-74]
requisitos: [REQ-SUC-012]
requiere_humano: true
---

## Objetivo

Corregir el informe conjunto lo deja sin firmar, y una presentación anterior a la última firma no cuenta. Pero el índice único `una_comunicacion_por_destino` admite una sola comunicación por suceso, tipo y destino: si se corrige después de presentado, no se puede volver a presentar y la investigación queda en curso sin salida.

## Criterio de aceptación

- Firmada la versión corregida, se puede registrar otra presentación a la CNRT, con su hora y su constancia. La anterior se conserva: nada se pisa ni se borra.
- La situación de la investigación usa la presentación posterior a la última firma. Con la versión corregida presentada, concluye.
- Presentar dos veces la misma versión da 409, también con dos pedidos a la vez. Los demás tipos de comunicación siguen admitiendo una por destino.
- El historial y la exportación muestran todas las presentaciones. `SPEC.md` y OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- PETG 8.3.6; contrato 24.3.3; REQ-SUC-012 ([plan/requisitos/SUC.md](../requisitos/SUC.md)).

## Notas

- **Sensible:** comunicaciones a la CNRT. Lo pidió la sesión de revisión en la PR #425, 2026-12-24.
