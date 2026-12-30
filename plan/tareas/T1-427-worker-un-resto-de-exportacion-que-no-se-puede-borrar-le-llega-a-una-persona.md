---
id: T1-427
titulo: Worker: un resto de exportación que no se puede borrar le llega a una persona
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-411, T1-570, T1-650]
requisitos: []
requiere_humano: true
---

## Objetivo

Cada worker borra los restos de exportaciones cortadas al arrancar y cada media hora ([T1-411](T1-411-worker-prioridad-alta-los-restos-de-la-exportacion-se-borran-tambien-sin-reiniciar.md)). Si no puede borrar uno, queda un trabajo `failed` en la cola `exportacion.completa.limpiar-restos` y una línea en el log. Nadie recibe un aviso, y son datos personales en claro.

## Criterio de aceptación

- Un resto que no se puede borrar produce un aviso a quien opera el sistema: uno por resto, no uno por vuelta.
- Cuando el resto deja de estar, sale otro aviso que lo da por resuelto.
- Reiniciar el worker no repite los avisos ya dados. Dos workers no dan por resuelto el resto del otro.
- El aviso dice la máquina, la ruta y el código del error. Nunca el contenido.
- También avisa si no se puede leer la carpeta temporal.
- Hoy no hay ningún canal para avisarle a quien opera. Si hace falta uno nuevo, se escribe un ADR en `Propuesta` y la tarea queda `bloqueada`.
- `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9; técnico 9.2.6.

## Notas

- **Sensible:** datos personales en claro en el disco. Prioridad media.
- Pedida por la sesión de revisión en la PR #444, 2026-12-24. No es condición del primer despliegue mientras se cumpla la revisión diaria de esa cola: [handoff](../handoff-cierre.md), sección c.
- **Decidida:** el ADR 0024 se aceptó con cuatro enmiendas, recomendadas en la PR #580 (T1-577). Los avisos van por [T1-570](T1-570-operacion-avisos-para-quien-opera-el-sistema.md). Para esta tarea se suma:
  - El nombre de la máquina es obligatorio en producción: si falta, el worker lo dice al arrancar, como con el resto de su configuración. El `hostname` vale solo en desarrollo.
  - Dos discos con el mismo nombre no se dan por resuelto el aviso entre sí. Propuesta: un id al azar en un archivo dentro de la carpeta de restos, guardado también en el aviso. Va algo más simple si lo cubre.
- **Por qué se bloqueó (2026-12-28).** Esperaba la decisión del [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md), que la sesión de revisión puede tomar por delegación. No se tocó código.
  - **Qué se buscó:** no hay ningún canal que le llegue a una persona. Hay log, colas `failed`, métricas sin colector, webhooks a sistemas externos y los avisos de STC y tráfico, que son del negocio y todavía no tienen pantalla ([T1-390](T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md)).
  - **Qué propone el ADR:** avisos guardados en un paquete nuevo, `plataforma/operacion`, y mostrados en Panorama al rol `administracion`.
- **Qué queda por hacer si se acepta:**
  1. Una PR de plan abre tres tareas: el paquete `plataforma/operacion` (tabla, permisos y funciones), la ruta en `apps/api` y Panorama en `apps/web`. Esta tarea pasa a `lista` y depende de la primera.
  2. Acá, en `apps/worker`: `src/mantenimiento.ts` y `src/exportacion/restos.ts` dejan el aviso por resto y por carpeta ilegible, y lo cierran cuando ya no está. Hace falta el nombre estable de la máquina en la configuración. `borrarRestosDeExportacion` hoy devuelve solo las fallas: tiene que decir también si pudo leer la carpeta, para no cerrar nada a ciegas.
  3. Tests en rojo antes, con `crm_worker`: uno por resto y no por vuelta, el cierre, un reinicio, dos workers con discos distintos, la carpeta ilegible y que el aviso no lleve contenido.
- **Mientras tanto** sigue la revisión diaria de la cola ([handoff](../handoff-cierre.md), sección c), y sigue hasta que esté la pantalla.
- Ajustada el 2026-12-30 por [T2-107](T2-107-plan-seguimientos-de-las-pr-642-a-649.md): espera a [T1-650](T1-650-api-el-test-de-punta-a-punta-de-la-exportacion-levanta-el-worker-con-su-maquina-y-su-carpeta.md), que le da al test de punta a punta de la API las dos variables nuevas del worker.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** nada en el sistema. Se propone cómo avisarle a una persona que en el disco de un worker quedó una carpeta con datos personales en claro que no se pudo borrar: un aviso en la aplicación, que se cierra solo cuando la carpeta ya no está (ADR 0024).
- **Por qué es sensible:** esa carpeta puede tener los datos reservados de toda la concesión (Ley 25.326, art. 9), y el aviso dice en qué máquina y en qué ruta está.
- **Qué mirar:** ¿la persona que opera el sistema puede tener el rol de administración, que también pide y aprueba exportaciones completas, o conviene un rol aparte solo para ver estos avisos?
- **Si está mal:** se elige otra opción del ADR o se suma un rol propio; no hay código que deshacer. Mientras tanto alguien revisa todos los días la cola `exportacion.completa.limpiar-restos`.
