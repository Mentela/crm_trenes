---
id: T1-504
titulo: Exportación: clasificar los textos escritos a mano que quedan en la auditoría
etapa: 1
modulo: modulos/exportacion
estado: hecha
depende: [T1-473]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Exportación guarda en la auditoría el motivo de cada pedido y el de su rechazo. Ninguna migración los marca y nadie los clasificó. La auditoría no se puede cambiar y sale entera en la exportación final, también en la pedida sin los datos reservados. **Tiene que estar antes de cargar datos reales de este módulo.**

## Criterio de aceptación

- La nota lista todos los textos escritos a mano del módulo que llegan a la auditoría o a un evento, y qué se hizo con cada uno. Por lo menos: el motivo de un pedido y el de su resolución.
- Los fundamentos, los motivos y las observaciones técnicas pueden quedar en claro. El `SPEC.md` lo declara, y la ayuda del campo dice que no se escriban nombres ni datos de personas.
- Lo que suele nombrar a una persona, y lo que no entre claro en ninguno de los dos grupos, va a una tabla reservada, con su id en la auditoría, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). Los eventos no lo llevan o lo declaran reservado.
- Si algo pasa a una tabla reservada, un test lo carga por la API y comprueba que no aparece en la auditoría ni en los eventos.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media.**
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.

### Plan y resultado (2026-12-25)

Todos los textos escritos a mano del módulo son motivos, así que por la decisión del 2026-12-25 quedan en claro. No hace falta tabla reservada ni migración. Se sumó la ayuda de los dos campos en el OpenAPI, la sección «Textos en la auditoría y en los eventos» del `SPEC.md` y `modulos/exportacion/src/http/textosDeLaAuditoria.test.ts`.

Se siguieron las once llamadas a `auditar` y las dos a `publicar` del módulo:

| Registro o evento | Campos | Qué se hizo |
| --- | --- | --- |
| `pedir` (`pedidos.ts`) | `motivo` | **Texto escrito a mano.** En claro, declarado y con la ayuda |
| | `pedidoId`, `empresaId`, `alcance`, `incluyeReservados` | Id, id, valor fijo `completa` y sí o no. Quedan |
| `rechazar` (`pedidos.ts`) | `motivo` | **Texto escrito a mano.** En claro, declarado y con la ayuda |
| `aprobar` y `rechazar` | `estado`, `pedidoId`, `empresaId`, `resueltoPor` | Estado e ids. Quedan |
| `cargar-para-exportar` y `no-exportar` (`avance.ts`) | `pedidoId`, `empresaId`, `estado`, `intentos`, `motivo` | El motivo es un código fijo (`sin-aprobar`, `rechazado`, `ya-terminado:…`, `sin-cuatro-ojos`). Quedan |
| `iniciar` (`avance.ts`) | `pedidoId`, `empresaId`, `estado`, `intentos` | Quedan |
| `entregar` (`avance.ts`) | `pedidoId`, `empresaId`, `estado`, `clave`, `version`, `venceEl` | La clave la arma el worker con el id del pedido y el intento. Quedan |
| `vencer` (`avance.ts`) | `pedidoId`, `empresaId`, `estado`, `venceEl` | Quedan |
| `fallar` de `marcarFallido` (`avance.ts`) | `motivoDeFalla` | **Texto del sistema, no escrito a mano.** En claro y declarado; ver abajo |
| `fallar` de los dos barridos (`avance.ts`) y de la descarga (`descarga.ts`) | `motivoDeFalla` | Constante del módulo. Queda |
| Los cuatro `fallar` | `pedidoId`, `empresaId`, `estado`, `intentos`, `enCursoEn`, `resueltoEn` | Quedan |
| `descargar` (`descarga.ts`) | `pedidoId`, `empresaId`, `descargadoPor`, `aprobadoPor`, `clave`, `version`, `urlVenceEn` | Ids, clave y fecha. Quedan; la URL firmada no se audita |
| Todos | el actor | `usuario:<id>` o `sistema:<trabajo>`, como en toda la auditoría |
| Eventos `exportacion.pedido-aprobado` y `exportacion.pedido-fallido` | `pedidoId` | Sin textos. Quedan |

Fuera del módulo, sobre el mismo pedido: `apps/worker` audita `exportar` sin textos (ids, el intento y si lleva los reservados), y el plugin de identidad audita el uso de cada ruta con el método y la dirección sin la consulta. Ninguno lleva el cuerpo.

**Sin cumplir o sin probar**

- La ayuda es una advertencia: nada impide escribir un nombre en un motivo. El módulo no tiene pantallas, así que hoy se lee solo en la documentación de la API; la pantalla que se haga tiene que mostrarla.
- `motivoDeFalla`, si la cadena de auditoría no verifica, lleva el número del registro y un motivo técnico, en el primer intento y sin datos de personas. Con los reintentos agotados, lleva el mensaje del error tal como lo pasa `apps/worker` (`motivoDe` de `exportacionCompleta.ts`). Son mensajes de la base, del almacén, del disco o de la exportación; los de una regla de la exportación no citan el valor (T1-488). No se probó cada error posible de la base o del almacén. Acotarlo es del worker, fuera de esta tarea.
- `pedidos.motivo`, `.motivo_de_resolucion` y `.motivo_de_falla` salen en claro en la exportación sin los reservados, igual que en la auditoría.
- Los registros ya auditados no cambian: hoy no hay datos reales.

**Verificación:** el test de la ayuda se vio en rojo antes del cambio, por los dos motivos. El otro, que carga los textos por la API, pasaba de entrada: fija lo que ya había. No se tocó ningún test existente. En verde: Vitest sobre `modulos/exportacion` y `apps/api/src/exportacionDePuntaAPunta.test.ts` (19 archivos, 254 tests), lint, tipos del módulo, límites y trazabilidad. La corrida completa de `pnpm verificar` queda para el CI. REQ-PLA-003 y REQ-PLA-011 ya estaban en `hecho`.

**Revisión:** la hizo primero el mismo agente sobre el diff. Después lo leyeron dos revisores en contexto limpio, uno de código y uno de seguridad, sobre `37bbce9`. Encontraron una sola cosa, de gravedad baja, ya corregida: a la clasificación de `motivoDeFalla` le faltaba un origen.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** la documentación de la API ahora pide no escribir nombres ni datos de personas en el motivo de un pedido de exportación y en el de su rechazo. Se revisó todo lo que el módulo deja en la auditoría y en los eventos, y quedó escrito que esos dos motivos son los únicos textos escritos a mano. No cambió lo que se guarda.
- **Por qué es sensible:** los dos motivos quedan en claro en la auditoría, que no se puede corregir y sale entera en la exportación final, también en la pedida sin los datos reservados (Ley 25.326). Si alguien escribe un nombre ahí, no se puede sacar.
- **Qué mirar:** el sistema pide no escribir nombres en esos motivos, pero no lo impide. Ese aviso hoy está solo en la documentación de la API, porque el módulo todavía no tiene pantallas. ¿Alcanza con el aviso para las pocas personas con el rol de administración que piden y rechazan exportaciones?
- **Si está mal:** los dos motivos se pueden pasar a una tabla reservada, con una migración y un cambio en el módulo. Eso vale para los pedidos nuevos: lo ya escrito en la auditoría no se puede corregir, así que conviene decidirlo antes de cargar datos reales.
