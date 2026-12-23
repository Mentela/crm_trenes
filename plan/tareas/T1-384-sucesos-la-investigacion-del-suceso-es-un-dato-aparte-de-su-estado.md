---
id: T1-384
titulo: Sucesos: un suceso normalizado con la investigación abierta pasa a «en investigación»
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-153]
requisitos: []
requiere_humano: true
---

## Objetivo

El estado `en_investigacion` está en el catálogo (`src/contratos.ts`, la restricción de `0002-suceso.sql`, `SPEC.md`), la web tiene su etiqueta y `validarCierre` lo acepta, pero ninguna ruta lo asigna. Quien mira el listado no distingue un suceso normalizado al que nadie abrió la investigación de uno que ya la tiene en curso. Lo encontró T1-375 al cargar datos de prueba (revisión de la PR #412).

## Criterio de aceptación

- Un suceso pasa a `en_investigacion` cuando se cumplen las dos cosas: está normalizado y tiene el informe de investigación abierto y sin firmar. Da igual cuál ocurre segunda: abrir la investigación de uno ya normalizado, o normalizar uno que ya la tenía abierta. Un test por cada orden.
- Abrir la investigación antes de normalizar no cambia el estado: sigue `registrado` o `informado`.
- Firmar el informe no cambia el estado. De `en_investigacion` se sale solo al cerrar, con los mismos requisitos de hoy (`validarCierre`).
- El cambio de estado va en la misma transacción que lo causa, con su auditoría y su evento, y con la fila del suceso tomada. Test con las dos acciones a la vez.
- **Nada que hoy valga para `normalizado` se pierde:** se revisa cada consulta, filtro, indicador, exportación y permiso de edición que compara el estado, y se listan en Notas. Ningún reloj ni plazo cambia por este estado.
- Los sucesos que ya cumplen las dos condiciones no se migran: cambian con la próxima acción. Se dice en `SPEC.md`.
- La web muestra el estado en el listado, el detalle y los filtros. OpenAPI y `SPEC.md` al día. `pnpm verificar` y el e2e de sucesos en verde.

## Fuentes

- REQ-SUC-008 y REQ-SUC-009 ([plan/requisitos/SUC.md](../requisitos/SUC.md)): la investigación interna se inicia por cada accidente y termina en un informe.
- El pliego no nombra los estados del suceso: son del sistema. Por eso esta tarea no lista un requisito.

## Notas

- **Sensible:** puede cambiar asserts de tests que hoy esperan `normalizado` con la investigación abierta. La PR los lista uno por uno.
- Depende de [T1-153](T1-153-sucesos-tablero-sin-datos-de-otro-alcance-y-recurrencia-en-lote.md) solo por orden: tocan el mismo módulo.
- Al terminar, [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md) suma a los datos de prueba un suceso en este estado.
