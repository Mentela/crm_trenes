---
id: T1-647
titulo: Red ferroviaria: con la auditoría ocupada no se pierde el rastro de un archivo subido
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-640, T1-645]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Dos casos de la red que cambian con el tope de [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md). No pierden ningún dato guardado.

## Criterio de aceptación

Tests vistos en rojo antes, con la auditoría tomada por otra conexión.

- **Conformidades:** la carga sube el acta y la constancia de envío, que no se pueden borrar, y después audita. Si la auditoría sigue ocupada, hoy quedan dos PDF sin fila, sin registro y sin su clave en el log. Tiene que quedar rastro de la clave, la versión y la huella de cada uno, sin datos de los firmantes, y el intento se audita con unos pocos reintentos.
- **Carga inicial de estaciones:** audita una por una desde la primera y admite 500 por pedido. Mientras dura, las demás escrituras del sistema reciben 503. El pedido entero retiene la auditoría menos de 2 s, sin perder ningún registro. La nota dice cuánto tarda con 500.
- **El error conserva su origen:** `enSuLugar`, en `cargaInicial.ts`, dice en qué elemento falló y hoy pierde el estado y el tiempo de espera (`reintentarEnSegundos`) del error original. Con la auditoría ocupada tiene que seguir siendo un 503 con su espera (test).
- Se miran los demás bucles del módulo que auditan por fila (listados de ramales, bajas de tramos): la nota dice cuánto retienen la auditoría.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; ADR 0001 y 0002; Ley 25.326, art. 9
- `modulos/red-ferroviaria/src/aplicacion/conformidades.ts` (`auditarIntentoRechazado`) y `cargaInicial.ts`

## Notas

- **Sensible, prioridad media.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Medido en una sola corrida, con la máquina cargada: 100 estaciones, 1,6 s; 500, 7 s.
- La encontró la revisión de la PR #641, 2026-12-30.
- Ajustada el 2026-12-30 por [T2-108](T2-108-plan-seguimientos-de-las-pr-644-a-656.md): suma `enSuLugar` (revisión de la PR #651).
