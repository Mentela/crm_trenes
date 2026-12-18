---
id: T1-351
titulo: Sucesos: un refetch exitoso de los ramales que vuelve sin líneas no desmonta el resultado del aviso nuevo
etapa: 1
modulo: modulos/sucesos
estado: hecha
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
- **Plan (2026-12-18):** test primero en `src/web/AvisoNuevo.test.tsx` (refetch exitoso con `lineas: []` con el resultado a la vista, con «Reintentar» a la vista, sin aviso enviado y tras «Cargar otro aviso»); después el cambio mínimo en `AvisoNuevo.tsx`.
- **Hecho:** `AvisoNuevo` recuerda las últimas líneas con ramales que vio y `FormularioDelAviso` le avisa (`alCambiarResultado`) si hay un resultado a la vista. Con resultado, un refetch que vuelve sin líneas deja montado el formulario con las líneas anteriores, así no se pierden el número del suceso, el nombre del ramal, «Reintentar» ni el foco (WCAG 3.2.2 y 2.4.3). Sin aviso enviado se mantiene el estado vacío de hoy, y también después de «Cargar otro aviso» si ya no hay ramales. No hizo falta CSS. Los dos primeros tests nuevos fallaban con el código de `origin/desarrollo` (`702e8e7`); el de «Cargar otro aviso» también, porque el botón desaparecía.
- **Verificación:** `pnpm verificar` en verde (471 archivos, 5182 tests) y `pnpm --filter @crm/web e2e sucesos` en verde (16 tests). REQ-SUC-001 ya estaba en `Estado: hecho`.
- **Seguimiento posible (fuera de alcance, toca `plataforma/ui`):** tras «Cargar otro aviso» sin ramales en el alcance, el formulario se desmonta y el foco queda en el body; `EstadoVacio` no admite recibir el foco. Es un caso raro (le quitan los ramales entre el alta y el siguiente aviso).
- **Corrección de la revisión de la PR #377 (2026-12-18):** `hayResultado` solo miraba `registro !== null`, que se asigna al final de `enviar`; con el alta (o el informe) pendiente, un refetch sin líneas montaba el estado vacío, desmontaba el formulario y el número del suceso no se veía nunca. Ahora es `registro !== null || enviando !== ""`. Dos tests `REQ-SUC-001` nuevos (alta pendiente e informe pendiente) que fallaban antes del arreglo: vacían los ramales con el POST sin responder, comprueban que sigue el formulario y, al resolver, que se muestra LB-2026-0007. Si el alta falla, `enviando` vuelve a "" y, sin suceso creado, se muestra el estado vacío como antes.
