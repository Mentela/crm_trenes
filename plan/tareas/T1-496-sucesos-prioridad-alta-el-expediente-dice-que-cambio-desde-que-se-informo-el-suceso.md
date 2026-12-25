---
id: T1-496
titulo: Sucesos: prioridad alta: el expediente dice qué cambió desde que se informó el suceso
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-442]
requisitos: [REQ-SUC-008, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

El expediente ya dice si se corrigió la marca «fuera de la concesión» de un suceso informado ([T1-442](T1-442-sucesos-revisar-los-registrados-antes-de-cargar-la-red.md)). Pero `PATCH /sucesos/:id` también puede cambiar el km, el ramal, la hora y otros datos, y el expediente no lo dice. La autoridad recibiría datos distintos de los informados, sin aviso. **Tiene que estar antes de entregar el primer expediente real.**

## Criterio de aceptación

- El expediente lista, aunque se pida sin los reservados, cada dato del suceso que cambió desde que se informó, con el valor anterior, el nuevo y la fecha del cambio.
- Un texto reservado figura como cambiado, sin ninguno de los dos valores.
- No lleva el motivo ni quién lo cambió.
- Se guarda en la misma transacción que el cambio, en una tabla del módulo a la que solo se agrega.
- Se saca la cita «técnico 8.3» de la regla de que un suceso cerrado no cambia: es una decisión nuestra. Está en `investigacion.ts`, `sucesos.ts`, `hechoRelevante.ts` y `db/esquema.ts`. La migración 0012 no se toca.
- La cabecera de `src/dominio/columnasDeLaExportacion.ts` dice que las columnas públicas incluyen también textos escritos a mano que se decidió no reservar.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.4.2 y 24.3.3; REQ-SUC-008 y REQ-SUC-017.

## Notas

- **Sensible, prioridad alta:** es lo que se entrega a la autoridad.
- Pedida por la sesión de revisión en la PR #510, 2026-12-25. Lo de la cabecera viene de [T1-469](T1-469-worker-prioridad-alta-la-exportacion-final-sin-reservados-no-lleva-datos-del-personal.md) (PR #514).
