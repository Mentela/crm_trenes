---
id: T1-475
titulo: Red ferroviaria: extender un segmento con una suba pide el acto
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-444]
requisitos: [REQ-RED-008, REQ-RED-010]
requiere_humano: true
---

## Objetivo

[T1-444](T1-444-red-ferroviaria-prioridad-alta-cargar-las-capas-de-via-que-congela-el-acta.md) pide un acto para toda suba de velocidad o de carga por eje. Queda un caso sin cubrir: extender como «mal cargado» un segmento que ya tenía una suba la lleva a km nuevos sin acto, y ese valor queda respaldado por un acto que no los nombra. Además, si una fila del anexo III se rechaza por una sola capa, el mensaje manda a cargarla por segmento, y la fila entera no se puede cargar así. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Si lo que se extiende, o lo que cambia de vía, trae una suba entre sus versiones, la corrección pide el acto. Caso visto: km 0 a 1, 30 km/h desde 2020 y 60 desde 2022 con acto; «mal cargado» con `kmHasta` 200. También de vía ascendente a única.
- Extender un segmento sin subas sigue sin pedir acto donde nunca hubo otro valor, como hoy.
- El rechazo de una fila del anexo III por una sola capa dice cómo seguir: volver a importar la fila con esa celda vacía y cargar esa capa por segmento, con su acto. Lo dicen también la SPEC y la descripción de la ruta.
- La SPEC deja de decir que toda suba pide un acto si queda algún caso afuera.
- El test «si no se puede leer da error, nunca null» de [T1-453](T1-453-red-ferroviaria-prioridad-alta-exportar-el-acta-confirmada-con-su-candado.md) hace fallar la lectura del acta y no la sentencia anterior: por ejemplo, quitándole a `crm_app` el permiso sobre `actas_de_tdp` en la base del test.
- Tests vistos en rojo, por la ruta y en el dominio. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 9.6.7; anexo IV 5.2; REQ-RED-008 y REQ-RED-010.

## Notas

- **Sensible:** subir la velocidad sin cumplir los requisitos tiene multa. Prioridad media.
- Pedida por la sesión de revisión en la PR #467, 2026-12-25.
