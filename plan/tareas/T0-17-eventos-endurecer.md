---
id: T0-17
titulo: Eventos: https obligatorio, SSRF y rutas reservadas verificadas
etapa: 0
modulo: plataforma/eventos
estado: lista
depende: [T0-04]
requisitos: [REQ-PLA-004]
requiere_humano: false
---

## Objetivo

Cerrar las tres observaciones de la revisión de T0-04 antes de que T0-11 exponga el alta de suscripciones: las entregas externas van solo por https, el despachador no puede usarse para sondear la red interna y un dato marcado como reservado no puede salir por una errata en su ruta.

## Criterio de aceptación

- REQ-PLA-004: `crearSuscripcion` rechaza `http://` salvo con una opción explícita de desarrollo (`permitirHttp`), que en producción no se puede activar desde la configuración.
- REQ-PLA-004: al entregar, se resuelve el host y se rechazan direcciones privadas, loopback, link-local y de metadatos (169.254.169.254, fd00::/8, etc.); la verificación se hace en el momento del envío (no solo en el alta) para que el rebinding de DNS no la saltee. El motivo queda en el registro de la entrega sin exponer detalles de la red.
- REQ-PLA-004: `publicar()` rechaza con `evento-invalido` toda ruta reservada que no resuelva a una clave presente en `datos` (por ejemplo `victima.dnii`).
- Documentado junto a `verificarFirma`: el receptor descarta duplicados por `x-crm-entrega`/`x-crm-evento-id` (la firma acepta repeticiones durante 5 minutos).
- Tests que reproducen cada caso antes del arreglo.

## Fuentes

- Revisión adversarial de la PR #12 (comentarios en la PR).
- ADR 0003; técnico 9.2.3 (ciberseguridad «medidas razonables»).

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de T0-04.
