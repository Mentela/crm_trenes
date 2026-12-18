---
id: T1-362
titulo: Sucesos: ADR Propuesta de una clave de idempotencia para el alta de sucesos (Idempotency-Key atada a usuario y empresa)
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-327]
requisitos: [REQ-SUC-001]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión sobre la PR #391 (T1-327), 2026-12-18. Hoy, cuando el alta de un aviso nuevo falla sin respuesta (5xx o sin red), la pantalla verifica si llegó buscándola por contenido: `GET /api/sucesos/altas-propias`, con el km normalizado y solo lo registrado desde el primer envío. Es la opción (b) de T1-327, decisión por delegación del 2026-12-18 en [`plan/decisiones.md`](../decisiones.md) («Verificación del alta propia… sin clave de idempotencia»). Una clave de idempotencia del alta lo resolvería sin comparar contenido: el cliente la genera antes del primer envío, la reusa en el reenvío, y el servidor devuelve el suceso ya creado si se repite. El propio criterio de T1-327 la define como **decisión de arquitectura nueva**: dónde y cómo se guarda la clave, cuánto vive, si vale para otras altas y cómo se ata al usuario y a la empresa. Por eso va primero como ADR.

Del pliego: el aviso del suceso se registra una sola vez (técnico, anexo III.3) y el plazo del hecho relevante corre desde ese registro (contrato 24.3.1). Un alta duplicada o perdida tiene efecto en los plazos.

## Criterio de aceptación

- **ADR `Propuesta`** nuevo en `docs/adr/` (número siguiente libre), en español, con contexto, opciones, decisión propuesta y consecuencias. Como mínimo compara:
  - (A) la clave en una tabla del esquema `sucesos`: única por empresa, usuario y clave, con el id del suceso y un vencimiento;
  - (B) la clave como columna del suceso;
  - (C) un mecanismo común en `plataforma/` para todas las altas (la cola sin conexión de la web ya manda `Idempotency-Key`, `plataforma/ui/src/sinConexion/cola.ts:158`, y hoy ninguna API la lee);
  - (D) quedarse con la verificación por contenido de T1-327.
- El ADR responde:
  - qué devuelve una clave repetida con otro cuerpo (409 o 422 del catálogo);
  - qué pasa con la misma clave desde otro usuario u otra empresa (se trata como nueva o se rechaza, sin revelar que existe; Ley 25.326, art. 4 y 5);
  - cuánto vive la clave y quién la limpia;
  - cómo convive con la auditoría y el outbox (misma transacción);
  - qué pasa con `GET /api/sucesos/altas-propias` si se adopta;
  - qué otras altas la usarían.
- La tarea pasa a `bloqueada` con el ADR en `Propuesta`. No se implementa nada en esta tarea: la implementación es otra tarea, que se carga cuando el ADR se acepte.
- `docs/adr/` y `docs/arquitectura.md` (índice de ADR, si lo hay) al día. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #391 (T1-327), sesión de revisión, 2026-12-18.
- Técnico, anexo III.3; contrato 24.3.1; [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-001).
- [T1-327](T1-327-sucesos-aviso-nuevo-alta-sin-confirmar-ahora-con-nombre-reintento-tras-409-y-un-solo-anuncio.md), criterio «Cómo se verifica el alta» y Notas (1).
- `plataforma/ui/src/sinConexion/cola.ts` (clave que ya manda la web).

## Notas

- Creada el 2026-12-18 por [T1-361](T1-361-plan-decisiones-de-la-384-y-la-391-y-adr-de-la-clave-de-idempotencia.md).
- **Humana:** decisión de arquitectura (CLAUDE.md, «Decisiones de arquitectura»). La sesión de revisión pidió recibir el ADR para decidirlo por delegación de Lorenzo. Si lo acepta, se anota en «Aceptadas por delegación» de `plan/decisiones.md` y el ADR pasa a `Aceptada` con la nota «por delegación de Lorenzo, revisar al cierre».
- Depende de T1-327 (PR #391) porque el ADR describe la verificación por contenido que reemplazaría.
