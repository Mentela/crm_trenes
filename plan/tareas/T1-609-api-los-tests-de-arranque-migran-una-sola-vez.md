---
id: T1-609
titulo: API: los tests de arranque migran una sola vez
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-593]
requisitos: []
requiere_humano: false
---

## Objetivo

`src/arranque.test.ts` aplica todas las migraciones en 14 casos y espera en serie tres topes de tiempo. En una máquina local bajó de unos 188 a 131 segundos de promedio, con mucho ruido: en una de cinco comparaciones tardó más.

## Criterio de aceptación

- Los casos que empiezan con la base al día reciben una copia de una base migrada una vez. Los que prueban la migración siguen migrando.
- Los casos que corren a la vez tienen su base, su proceso y su cierre.
- Mismos casos: igual cantidad, títulos completos idénticos y los mismos asserts. Cada caso sigue con su propia base.
- Tres roturas a propósito en el código de producción las detectan los mismos casos antes y después.
- La nota lleva el tiempo total de la suite completa con la cantidad de procesos del CI: al menos tres vueltas alternadas, con y sin el cambio. Se integra si baja más que la diferencia entre vueltas iguales. Si no, se cierra como «no conviene».
- Los archivos que en la máquina local fallan por el entorno (`cargar.test.ts` y los de `plataforma/archivos`) se ven en verde en el CI de la PR.
- Solo cambia ese archivo de test. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Notas

- No es sensible. Prioridad media. Condiciones de la sesión de revisión, 2026-12-29.
