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

Del pliego: el hecho relevante se informa al Concedente y a la Autoridad de Control dentro de las 24 horas de **conocido** (contrato 24.3.1); el plazo corre desde la hora de conocimiento, no desde el registro. Un alta duplicada deja dos sucesos con dos relojes para un mismo hecho, y una perdida deja un hecho sin informar: las dos tienen efecto en los plazos.

## Criterio de aceptación

- **ADR `Propuesta`** nuevo en `docs/adr/` (número siguiente libre), en español, con contexto, opciones, decisión propuesta y consecuencias. Como mínimo compara:
  - (A) la clave en una tabla del esquema `sucesos`: única por empresa, usuario y clave, con el id del suceso y un vencimiento;
  - (B) la clave como columna del suceso;
  - (C) un mecanismo común en `plataforma/` para todas las altas (la cola sin conexión de la web ya manda `Idempotency-Key`, `plataforma/ui/src/sinConexion/cola.ts:158`, y hoy ninguna API la lee);
  - (D) quedarse con la verificación por contenido de T1-327.
- El ADR responde:
  - qué devuelve una clave repetida con otro cuerpo (409 o 422 del catálogo);
  - el alcance de la clave: por empresa y usuario; qué pasa con la misma clave desde otro usuario u otra empresa (se trata como nueva o se rechaza, sin revelar que existe; Ley 25.326, art. 4 y 5);
  - que el reintento con una clave ya vista vuelve a autorizar (sesión, empresa y permiso de alta vigentes) antes de devolver el suceso guardado: la clave no es un permiso;
  - qué permisos de base necesita el almacén de claves (rol de la API y del worker, según los ADR 0011 y 0018) y quién lo limpia;
  - cuánto vive la clave y quién la limpia;
  - cómo convive con la auditoría y el outbox (misma transacción);
  - qué pasa con `GET /api/sucesos/altas-propias` si se adopta;
  - qué otras altas la usarían.
- La tarea pasa a `bloqueada` con el ADR en `Propuesta`. No se implementa nada en esta tarea: la implementación es otra tarea, que se carga cuando el ADR se acepte.
- `docs/adr/` y `docs/arquitectura.md` (índice de ADR, si lo hay) al día. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #391 (T1-327), sesión de revisión, 2026-12-18.
- Contrato 24.3.1 (24 horas desde el conocimiento); [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-001).
- [T1-327](T1-327-sucesos-aviso-nuevo-alta-sin-confirmar-ahora-con-nombre-reintento-tras-409-y-un-solo-anuncio.md), criterio «Cómo se verifica el alta» y Notas (1).
- `plataforma/ui/src/sinConexion/cola.ts` (clave que ya manda la web).

## Notas

- Creada el 2026-12-18 por [T1-361](T1-361-plan-decisiones-de-la-384-y-la-391-y-adr-de-la-clave-de-idempotencia.md).
- **Humana:** decisión de arquitectura (CLAUDE.md, «Decisiones de arquitectura»). La sesión de revisión pidió recibir el ADR para decidirlo por delegación de Lorenzo. Si lo acepta, se anota en «Aceptadas por delegación» de `plan/decisiones.md` y el ADR pasa a `Aceptada` con la nota «por delegación de Lorenzo, revisar al cierre».
- Depende de T1-327 (PR #391) porque el ADR describe la verificación por contenido que reemplazaría. **No se toma antes de que se integre la #391**, aunque el orquestador la muestre lista: el ADR tiene que describir la verificación tal como quedó.
- **Corrección de la revisión de la #394 (2026-12-21):** la versión anterior citaba «técnico, anexo III.3» para «se registra una sola vez» y decía que el plazo corre desde el registro. Las dos cosas estaban mal: el anexo no dice eso y el plazo corre desde el conocimiento (contrato 24.3.1).
