---
id: T1-113
titulo: UI: el cliente HTTP y la cola sin conexión tratan el 403 de rol reservado no habilitado como detención, no como rechazo
etapa: 1
modulo: plataforma/ui
estado: lista
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Fijar del lado del consumidor el contrato del 403 `rol-reservado-no-habilitado` (lo emite el verificador en T1-112) para que no se pierdan datos: hoy `src/sinConexion/cola.ts` retiene los pedidos ante un 401, pero ante cualquier otro 4xx los marca `rechazado` para siempre. Con un rol reservado mal asignado el verificador rechaza todas las rutas, así que la cola descartaría los avisos cargados sin conexión.

## Criterio de aceptación

- `crearClienteHttp` reconoce el 403 cuyo cuerpo trae `codigo: "rol-reservado-no-habilitado"` y llama a un aviso nuevo de `SesionDelCliente` (por ejemplo `alRolNoHabilitado`), sin dar la sesión por vencida ni renovar el token. Un 403 con otro código sigue como hasta ahora (test).
- La cola trata ese 403 como una detención que retiene los pedidos (igual que `sesion-vencida`, con un motivo propio de `detenido`): test que encola un pedido, recibe ese 403 y comprueba que la entrada sigue `pendiente` y no `rechazado`; y que un 403 con otro código sí la rechaza.
- El contrato (estado, código y qué hace la web) queda documentado en `plataforma/ui` para que T1-112 lo cumpla.

## Fuentes

- Revisión de la PR #126 (hallazgo sobre la cola sin conexión).
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-y-designaciones.md) §1 (contrato fijado por el consumidor, aplicado por analogía).

## Notas

- El mensaje del motivo nuevo en `modulos/ambiente/src/web/comun.tsx` queda para T1-114 (un solo módulo por tarea).

- Creada por T1-104 (2026-11-30), en la revisión de la PR #126. Automática: no depende de ninguna tarea humana; la tarea humana que emite el 403 (T1-112) depende de esta.
