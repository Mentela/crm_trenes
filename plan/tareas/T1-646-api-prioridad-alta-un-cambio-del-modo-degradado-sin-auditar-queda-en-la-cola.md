---
id: T1-646
titulo: API: prioridad alta: un cambio del modo degradado que no se pudo auditar queda en la cola
etapa: 1
modulo: apps/api
estado: lista
depende: []
requisitos: [REQ-STC-002, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

La API guarda en una cola los cambios del modo degradado hasta que quedan auditados. `esErrorPermanente` saca de la cola todo `ErrorDeDominio`. Con el tope de [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md), una auditoría ocupada también lo es (503): el cambio quedaría solo en el log, sin su registro en la cadena que lee la CNRT. **Va antes de integrar T1-640.**

## Criterio de aceptación

Tests vistos en rojo antes.

- Un `ErrorDeDominio` de estado 500 o más es transitorio: el cambio queda en la cola y el intento siguiente lo audita una sola vez. Un 4xx sigue siendo permanente. El test simula el 503, porque el tope todavía no está.
- El arranque, que también audita, reintenta unas pocas veces ante ese error antes de terminar con código 1. **No arranca sin el registro.** Hoy espera; con el tope, reiniciar la API mientras otra instancia importa un anexo grande la haría fallar.
- Con varios cambios en la cola y la auditoría ocupada, se conserva el orden y no se pierde ninguno.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-STC-002 y REQ-PLA-003; contrato 7.7.2; técnico 9.1.4; [ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md)
- `apps/api/src/modoDegradado.ts`: `esErrorPermanente`, `auditarPendientes` e `iniciar`

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Se reprodujo con la cola real y la auditoría tomada por otra conexión.
- La encontró la revisión de la PR #641, 2026-12-30.
