---
id: T1-487
titulo: Sucesos: la pantalla avisa qué lleva el expediente y dónde queda el motivo
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-456]
requisitos: [REQ-SUC-017]
requiere_humano: true
---

## Objetivo

Desde [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md), el expediente con los datos reservados lleva también lo que decía cada texto antes de corregirlo, y quien lo pide no lo sabe. La ayuda del motivo de una lectura (`src/web/LecturaReservada.tsx`) dice que «queda en la auditoría», y ahora queda guardado aparte.

## Criterio de aceptación

- Donde se piden los datos reservados del expediente, la pantalla avisa que el paquete lleva también lo que decía cada texto antes de corregirlo. Si todavía no hay una pantalla para pedirlo, la nota lo dice y alcanza con lo demás.
- La ayuda del motivo dice que queda guardado con el usuario y no se puede cambiar (Ley 25.326).
- La descripción del motivo en `src/http/esquemasDeDatosReservados.ts` dice lo mismo, y su copia en `apps/web/e2e/esquema-del-aviso-de-prueba.ts` cambia igual: `onceDatosDePrueba.test.ts` las compara.
- `apps/web/e2e/sucesos.spec.ts` exige el texto nuevo, sin aflojarse. `pnpm verificar` y e2e en verde.
- **De paso** (revisión de la PR #535): cuando la API nombra un campo como `noAplica[0].fundamento`, que es como lo nombra el control de textos común, el formulario muestra el error en ese campo y no en el mensaje general (`src/web/modelo.ts`, `campoDeLaApi`). Con su test.

## Fuentes

- Ley 25.326; contrato 7.6.4.2; REQ-SUC-017.

## Notas

- **Sensible:** datos personales. Prioridad media. Las demás descripciones de la API cambian en [T1-456](T1-456-sucesos-reservar-los-datos-personales-del-plan-de-respuesta-y-de-dos-eventos.md).
- Pedida por la sesión de revisión en la PR #490, 2026-12-25.
