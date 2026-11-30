---
id: T1-113
titulo: UI: el cliente HTTP y la cola sin conexión tratan el 403 de rol reservado no habilitado como detención, no como rechazo
etapa: 1
modulo: plataforma/ui
estado: hecha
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

- Hecha (2026-11-30). Plan y resultado:
  - `src/http.ts`: `CODIGO_ROL_RESERVADO_NO_HABILITADO`, `esRolReservadoNoHabilitado(respuesta)` (lee una copia del cuerpo, así la pantalla o la cola lo siguen leyendo) y `SesionDelCliente.alRolNoHabilitado?()`. Es opcional para no romper `apps/web` hasta que T1-109 lo conecte. `crearClienteHttp` avisa solo si el pedido llevó token (ruta de la API), también cuando el 403 llega después de renovar por un 401; no renueva ni llama a `alVencer`, y devuelve el 403 intacto.
  - `src/sinConexion/cola.ts`: motivo de detención nuevo `rol-reservado-no-habilitado`; la entrada queda `pendiente` (cuenta el intento) y lo que sigue queda en orden. Un 403 con otro código sigue siendo rechazo definitivo.
  - `src/index.ts` exporta la constante y el detector en la entrada pública (no llevan token); `@crm/ui/sesion` no cambia sus nombres.
  - Contrato documentado en `plataforma/ui/SPEC.md` («Contrato del 403 de rol reservado no habilitado») para T1-112, T1-109 y T1-114.
  - La tarea no tiene requisitos (`requisitos: []`): los tests no llevan REQ en el título y no cambia ningún `Estado:` en `plan/requisitos/`.
  - Revisión: la sesión no tenía herramienta de subagentes, así que la revisión de `revision/SKILL.md` se hizo con el rol de `revisor-codigo` sobre el diff. Hallazgo corregido: el 403 que llega después de renovar por un 401 no avisaba (test agregado). Sin pantallas tocadas: no corresponde e2e.
