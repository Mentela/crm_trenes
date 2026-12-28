---
id: T1-563
titulo: Base: una columna reservada puede salir en parte, con una regla declarada
etapa: 1
modulo: plataforma/db
estado: lista
depende: []
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

`exportarEsquemaCompleto` deja afuera enteras las columnas marcadas `reservado` y rechaza a propósito una regla sobre ellas. [T1-509](T1-509-exportacion-el-inventario-inicial-y-el-informe-conjunto-salen-sin-los-reservados.md) necesita sacar el inventario inicial y el informe conjunto con los nombres tapados, sin quitarles la marca.

## Criterio de aceptación

- Una opción nueva, `reglasDeReservadas`, con la misma forma que `reglas`, como la describe la nota de T1-509.
- Vale solo para una columna que la migración marca `reservado`. Falla, antes de escribir nada, si la columna no existe, no está marcada, es una credencial, es parte de la clave primaria, es de una tabla reservada entera o está también en `reglas`. Un test por cada rechazo.
- Sin `incluirReservados`, la columna sale con lo que devuelve la regla, está en `columnasTratadas` y no en `excluidos.columnas`. La regla recibe esa columna además de las que hoy recibe, y ninguna otra reservada.
- Si la regla lanza, o no devuelve un texto o `null`, la exportación falla sin citar el valor.
- Con `incluirReservados` la regla no se aplica y el archivo es el de hoy.
- Una columna marcada sin regla propia sigue afuera, y `reglas` sigue fallando sobre una reservada: los asserts de `plataforma/db/src/exportacionConReglas.test.ts` no cambian. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; técnico 9.2.6; REQ-PLA-011.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 7 (Exportación completa).
- Decidida por la sesión de revisión en la PR #574, 2026-12-28, por delegación.
