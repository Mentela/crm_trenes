---
id: T1-384
titulo: Sucesos: la investigación del suceso es un dato aparte de su estado
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-74, T1-153]
requisitos: [REQ-SUC-009, REQ-SUC-012]
requiere_humano: true
---

## Objetivo

El catálogo tiene el estado `en_investigacion`, pero ninguna ruta lo asigna. Quien mira el listado no sabe si la investigación se abrió, sigue en curso o concluyó. La operación (registrado, informado, normalizado, cerrado) y la investigación avanzan cada una por su lado: la investigación se inicia de inmediato, antes de normalizar (contrato 7.6.4.1). Por eso no puede ser un estado más. Decidido por la sesión de revisión, 2026-12-23 ([plan/decisiones.md](../decisiones.md)).

## Criterio de aceptación

- Cada suceso muestra `investigacion`: `sin_abrir`, `en_curso` o `concluida`. Es un dato aparte del `estado` y no lo cambia.
- Lo deduce una función pura de `src/dominio/` a partir de lo que ya está guardado. No se guarda una columna nueva que pueda contradecir a los informes.
- **En curso** desde que se abre el informe de investigación interna, esté o no normalizado el suceso. Un test con cada caso.
- **Concluida**, un test por cada caso, también el inmediatamente anterior a concluir:
  - con operador: cuando el informe conjunto está firmado por las dos partes **y** presentado a la AC (REQ-SUC-012; PETG 8.3.6). Con el informe interno firmado y el conjunto pendiente, sigue en curso;
  - sin operador: cuando se firma el informe interno (REQ-SUC-009; contrato 7.6.4.3; PETG 8.3.4).
- `en_investigacion` deja de ofrecerse como estado en la web, los filtros y OpenAPI. Se conserva en `src/contratos.ts` y en la restricción de la base, para no romper a quien ya lo lee. Un test comprueba que ninguna ruta lo asigna.
- No cambia ningún plazo, reloj ni requisito de cierre.
- El listado, el detalle y el filtro muestran el dato con texto, no solo con color. El listado lo trae sin una consulta por suceso.
- Un usuario de otra empresa no se entera por este dato de una investigación que no puede ver.
- OpenAPI y `SPEC.md` al día. `pnpm verificar` y el e2e de sucesos en verde.

## Fuentes

- Contrato 7.6.4.1 a 7.6.4.3; PETG 8.3.1 a 8.3.6.
- REQ-SUC-009 y REQ-SUC-012 ([plan/requisitos/SUC.md](../requisitos/SUC.md)).
- El pliego no nombra los estados del suceso ni los de la investigación: los nombres son del sistema.

## Notas

- **Sensible:** la CNRT lee este dato, y dice si una investigación obligatoria concluyó.
- Reemplaza la versión anterior de esta tarea, que hacía pasar el suceso al estado `en_investigacion`.
- Depende de [T1-153](T1-153-sucesos-tablero-sin-datos-de-otro-alcance-y-recurrencia-en-lote.md) solo por orden: tocan el mismo módulo. De T1-74 usa el informe conjunto.
- Al terminar, [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md) suma a los datos de prueba un suceso en cada situación.
