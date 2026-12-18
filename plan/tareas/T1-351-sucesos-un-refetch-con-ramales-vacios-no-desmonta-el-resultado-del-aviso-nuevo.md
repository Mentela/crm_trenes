---
id: T1-351
titulo: Sucesos: un refetch exitoso de los ramales que vuelve sin líneas no desmonta el resultado del aviso nuevo
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-332]
requisitos: [REQ-SUC-001]
requiere_humano: false
---

## Objetivo

Seguimiento de la revisión de la PR #363 (T1-341), 2026-12-17. T1-341 hizo que un refetch **fallido** de los ramales no desmonte el aviso nuevo. Queda el caso de un refetch **exitoso** que vuelve con `lineas: []` (por ejemplo, porque le quitaron los ramales al usuario mientras cargaba el aviso): `AvisoNuevo.tsx:104` (`} else if (ramales.data.lineas.length === 0) {`) monta `EstadoVacio` y desmonta el formulario o el resultado del aviso ya enviado. El usuario pierde el número del suceso que acaba de registrar.

## Criterio de aceptación

- Si el aviso ya se envió (hay resultado), un refetch que vuelve sin líneas no lo desmonta: el resultado sigue a la vista.
- Si el aviso no se envió todavía, se mantiene el comportamiento de hoy (estado vacío con el texto de «No hay ramales en tu alcance»), salvo que la revisión de UI pida conservar el borrador y avisar; si es así, se anota en Notas.
- Test `REQ-SUC-001` nuevo en `src/web/AvisoNuevo.test.tsx`, que falla con el código de hoy: enviar el aviso, hacer que el refetch de los ramales vuelva con `lineas: []` y ver que el resultado sigue montado.
- Sin cambiar asserts de tests existentes. `pnpm verificar` y el e2e de sucesos en verde.

## Fuentes

- Revisión de la PR #363 (T1-341), 2026-12-17.
- Código leído en `origin/desarrollo` (`ad341d3`): `modulos/sucesos/src/web/AvisoNuevo.tsx` y su test.

## Notas

- Creada el 2026-12-17 por [T1-348](T1-348-plan-seguimientos-de-las-pr-363-a-371.md).
- **Automática:** web del módulo y un test nuevo. Depende de T1-332 porque las dos tocan `AvisoNuevo.tsx`.
