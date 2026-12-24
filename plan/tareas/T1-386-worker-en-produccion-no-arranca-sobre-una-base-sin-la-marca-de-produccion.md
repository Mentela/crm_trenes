---
id: T1-386
titulo: Worker: en producción no arranca sobre una base sin la marca de producción
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-385, T1-85]
requisitos: []
requiere_humano: true
---

## Objetivo

Lo mismo que [T1-385](T1-385-api-en-produccion-no-arranca-sobre-una-base-sin-la-marca-de-produccion.md), en el worker: sobre una base con datos de prueba, sus relojes generarían avisos y eventos de accidentes que no existieron.

## Criterio de aceptación

- Con `NODE_ENV=production`, antes de registrar tareas y suscriptores, el worker lee la marca con las mismas reglas que la API y su credencial (`crm_worker`). Sin la marca, con `pruebas` o si no la puede leer, sale con un error claro y no corre ninguna tarea. Un test por caso.
- Fuera de producción no la mira.
- El README o `docs/arquitectura.md` suma a `crm_worker` en los permisos que da quien crea la marca.
- Los tests que hoy arrancan en modo producción crean la marca en su base; ningún assert se afloja. `pnpm verificar` en verde.

## Notas

- **Sensible:** cambia el arranque en producción. La marca la crea el despliegue: [handoff](../handoff-cierre.md), sección c.
- Depende de [T1-85](T1-85-worker-registrar-stc-y-trafico.md) solo por orden: tocan el mismo paquete.
