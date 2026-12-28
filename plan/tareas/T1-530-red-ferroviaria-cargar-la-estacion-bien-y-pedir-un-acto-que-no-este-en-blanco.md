---
id: T1-530
titulo: Red ferroviaria: cargar la estación bien y pedir un acto que no esté en blanco
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-514, T1-528]
requisitos: [REQ-RED-009, REQ-RED-012]
requiere_humano: true
---

## Objetivo

Dos ajustes que quedaron de [T1-514](T1-514-red-ferroviaria-prioridad-alta-dar-de-baja-un-elemento-mal-cargado-antes-del-acta.md):

1. Usar lo que ofrece [T1-528](T1-528-red-el-nombre-de-una-estacion-dada-de-baja-se-puede-volver-a-usar.md) para volver a cargar una estación con el nombre de una que se dio de baja.
2. Las funciones de la base que exigen un acto para la Clase de Vía exigida (`0022` y `0023`) aceptan uno en blanco. La API ya lo rechaza; falta en la base, que es la que cuida lo que no pasa por la API.

## Criterio de aceptación

- Cargar una estación con el nombre de una dada de baja, en el mismo ramal, funciona por la ruta de siempre. Repetir la carga original sigue respondiendo 409. Para volver a cargar una estación que se sacó por error, quien la carga nombra la baja que corrige, con su motivo; sin eso, 409. Antes de liberar el nombre se comprueba que la estación esté dada de baja.
- Si la estación sacada ya tenía su posición del anexo 2, la que la repone no la recupera con la misma fila (límite de T1-514). La tarea lo resuelve o deja dicho en la nota y en `SPEC.md` cómo se carga.
- Una migración nueva rechaza un acto vacío o de solo espacios donde `0022` y `0023` piden uno. Vale con datos ya cargados y no cambia ninguna fila. Las migraciones anteriores no se editan. Cuentan como blanco también el tabulador y el espacio duro, y la regla va en `cambios`, para todos, y no en cada función.
- Un test más de la baja de un segmento: partirlo, extenderlo con un acto desde una fecha posterior y volver a partirlo. Las partes responden 409, como hoy (`leerSegmento`, `src/aplicacion/bajaDeElementos.ts`). No hace falta si ya lo trajo T1-517.
- Tests por ruta atendidos con `crm_app` y de base, vistos en rojo antes; `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2, 9.2.1.1 y 9.6.7; REQ-RED-009 y REQ-RED-012.

## Notas

- Prioridad: media la estación, baja el acto en blanco. Si se sacó por error una estación que sí existe, va antes de registrar el acta, junto con T1-528.
- Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Pedida por la sesión de revisión en la PR #540, 2026-12-25.
- Precisada el 2026-12-28 (PR #542): cómo se distinguen repetir la carga y reponer una estación.
