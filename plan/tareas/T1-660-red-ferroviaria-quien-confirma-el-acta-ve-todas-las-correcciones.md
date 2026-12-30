---
id: T1-660
titulo: Red ferroviaria: quien confirma el acta ve todas las correcciones
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-651]
requisitos: []
requiere_humano: true
---

## Objetivo

Quien confirma el acta de la red es el segundo control, y tiene que ver qué se corrigió antes. `GET /red/bajas-y-correcciones` muestra las bajas y parte de las correcciones. No muestra las de una estación (tampoco su km mal cargado, [T1-651](T1-651-red-ferroviaria-prioridad-alta-corregir-por-una-ruta-el-km-mal-cargado-de-una-estacion.md)), las de pasos a nivel ni las de obras. **Va antes de la primera toma de posesión.**

## Criterio de aceptación

- El listado muestra todas las correcciones de la línea hechas hasta el registro del acta: estaciones y su km mal cargado, pasos y obras, además de las de hoy. Cada una con lo anterior, lo nuevo, los días, el motivo, quién y cuándo (un test por tipo).
- El motivo lo ven solo quienes ya ven hoy los de ese listado (test por rol).
- Sigue paginado, de lo último a lo primero, y sin repetir ni saltear filas entre páginas aunque dos tengan la misma hora (test).
- Un test falla si se agrega un tipo de corrección que el listado no muestra.
- Una corrección posterior al registro del acta no aparece como anterior (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 9.6.7
- `modulos/red-ferroviaria/src/aplicacion/bajasYCorrecciones.ts`

## Notas

- **Sensible, prioridad media, antes de la primera toma de posesión.** Al cerrarla lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Pedida por la sesión de revisión al leer la PR #656, 2026-12-30.
