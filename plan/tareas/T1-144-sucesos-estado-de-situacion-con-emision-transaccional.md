---
id: T1-144
titulo: Sucesos: el estado de situación se emite, audita y publica en una sola transacción
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-141]
requisitos: []
requiere_humano: false
---

## Objetivo

Fijar del lado del consumidor el contrato de la emisión transaccional de `@crm/informes` y pasar `emitirEstadoDeSituacion` (`src/aplicacion/tablero.ts`, T1-34) a usarlo, para que no quede un estado de situación emitido sin auditar ni publicar (hallazgo de la revisión de la PR #158). Hoy `emitir` (`plataforma/informes/src/informes.ts`) inserta en `informes.emitidos` con su propia conexión y el módulo audita después, en otra transacción. El cambio en `plataforma/informes` es de T1-143 (humana), que depende de esta y cumple el contrato que fija acá; esta tarea no toca `plataforma/`.

## Criterio de aceptación

- **Contrato (fijado por el consumidor, ADR 0012 §1).** Un tipo en el módulo (p. ej. `EmisionTransaccional` en `src/aplicacion/informes.ts`) describe lo que sucesos espera de `emitir`: la entrada de hoy más `alRegistrar?: (trx, informe) => Promise<void>`. `emitir` sube el PDF antes y fuera de la transacción, y después, solo si el informe es nuevo, inserta en `informes.emitidos` y llama a `alRegistrar` con la misma `trx`; si `alRegistrar` falla, no queda fila y el error se propaga. Una emisión repetida devuelve `nuevo: false` y no llama a `alRegistrar`. El resultado trae `registradoEnTransaccion: true` cuando lo cumplió. El contrato queda escrito en `modulos/sucesos/SPEC.md` (o el documento del módulo) para que T1-143 lo copie.
- **Adaptador mientras no esté T1-143.** Una función del módulo (p. ej. `emitirConRegistro(informes, entrada, alRegistrar)`) pasa `alRegistrar` a `emitir`; si el resultado no trae `registradoEnTransaccion: true` (la versión actual de `@crm/informes`), corre `alRegistrar` en una transacción propia después, solo si `nuevo` (el comportamiento de hoy, sin pérdida). Así la tarea se integra antes que T1-143 y, cuando T1-143 esté, el camino atómico se activa sin cambiar sucesos.
- `emitirEstadoDeSituacion` audita la emisión y publica su evento (outbox) dentro de `alRegistrar`, juntos.
- Tests del módulo con un doble de `Informes` que cumple el contrato sobre la base real (inserta en una tabla de prueba o simula la fila dentro de la `trx`): si la auditoría o la publicación fallan, no queda informe registrado ni auditoría; emitir dos veces el mismo corte deja una sola auditoría y un solo evento. Y con el `@crm/informes` real (sin el contrato): sigue auditando una vez por emisión nueva, como hoy.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #158 (T1-34), 2026-11-30; revisión de la PR #162.
- REQ-SUC-034; [ADR 0012](../../docs/adr/0012-contrato-de-eventos-y-designaciones.md) §1 (contrato fijado por el consumidor, aplicado por analogía como en T1-113 y T1-112).

## Notas

- Creada por T1-139 (2026-11-30). Depende de T1-141 porque las dos tocan `src/aplicacion/tablero.ts`.
- Invertida en la revisión de la PR #162: antes dependía de T1-143 (humana), lo que violaba T0-30 instrucción 9 y ADR 0012 (una automática no depende de una humana). Es viable porque sucesos ya recibe `Informes` por `informesDe` y puede inyectar un doble en los tests; el adaptador conserva el comportamiento actual hasta que T1-143 cumpla el contrato. Quitar el camino de respaldo del adaptador queda para una tarea posterior a T1-143.
