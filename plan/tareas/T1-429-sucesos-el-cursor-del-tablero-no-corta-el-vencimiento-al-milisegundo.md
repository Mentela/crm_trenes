---
id: T1-429
titulo: Sucesos: el cursor del tablero no corta el vencimiento al milisegundo
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-349]
requisitos: [REQ-SUC-034]
requiere_humano: true
---

## Objetivo

El cursor del tablero (`cursorDe`, `src/aplicacion/tablero.ts`) lleva el próximo vencimiento cortado al milisegundo, y la base lo guarda con microsegundos. Al pasar de página podría repetirse un suceso. Se leyó en el código y no se probó.

## Criterio de aceptación

- Primero, un test que lo reproduzca: dos sucesos con vencimientos en el mismo milisegundo y distinto microsegundo. Si no se puede dar, la tarea se cierra con esa explicación y el test.
- El vencimiento va en el cursor con microsegundos, como en el parte diario ([T1-349](T1-349-sucesos-el-cursor-del-parte-diario-respeta-el-alcance-y-no-depende-de-la-fila-actual.md)).
- Un cursor del formato anterior responde 400 `cursor-invalido`.
- `pnpm verificar` en verde.

## Fuentes

- REQ-SUC-034.

## Notas

- Prioridad baja. Pedida por la sesión de revisión en la PR #448, 2026-12-24.
- **Humana** solo porque depende de T1-349, que es humana.
