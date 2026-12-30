---
id: T1-570
titulo: Operación: avisos para quien opera el sistema, uno por problema
etapa: 1
modulo: plataforma/operacion
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Hoy ningún aviso le llega a la persona que opera el sistema. El [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md) decide guardarlos en un paquete nuevo y mostrarlos en la aplicación. Esta tarea hace el paquete.

## Criterio de aceptación

- Paquete `plataforma/operacion`, con su esquema `operacion` y su tabla `avisos`, como dicen el ADR 0024 y sus enmiendas: una función para dejar un aviso y otra para darlo por resuelto.
- Uno abierto por problema (tipo, disco y ruta). Verlo otra vez actualiza la última revisión y no crea otro, tampoco después de reiniciar.
- **Un disco no cierra los avisos de otro,** aunque los dos tengan configurado el mismo nombre de máquina. Con un test de ese caso.
- Una persona puede cerrar el de una máquina dada de baja, con un motivo de una lista cerrada. Queda quién y cuándo.
- `crm_worker` abre, actualiza y cierra; `crm_app` lee y escribe solo el cierre a mano; nadie borra. Tests con los dos roles.
- La máquina y la ruta quedan afuera de la exportación final, con y sin los reservados. La auditoría lleva el tipo y el id, sin la máquina ni la ruta. No se publica un evento.
- `SPEC.md` del paquete. `pnpm verificar` en verde.

## Fuentes

- [ADR 0024](../../docs/adr/0024-avisos-de-operacion-a-una-persona.md); ADR 0011 y 0018; Ley 25.326, art. 9.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Recomendada por la sesión de revisión en la PR #580, 2026-12-28, y decidida por Lorenzo al integrar la de T1-577. Va después de las tareas de prioridad alta.
- **Hecha.** Cinco funciones: `dejarAviso`, `darPorResuelto`, `abiertosDelDisco`, `cerrarAvisoAMano` y `listarAvisos`. Las dos de lectura no estaban en el pedido: T1-427 necesita la primera para cerrar después de reiniciar, y T1-571 la segunda. Ver la [SPEC](../../plataforma/operacion/SPEC.md).
- **Sin tocar otro módulo ni `apps/`:** el migrador, la lectura de `crm_exportacion` y la exportación completa descubren el esquema solos. No cambió ningún test existente.
- **La máquina y la ruta llevan la marca `credencial`,** aunque no son una clave: es la única que las deja afuera también con los reservados. El manifiesto las lista en `excluidos.credenciales`, igual que el secreto de los webhooks, y no en `excluidos.columnas` como dice el ADR 0024, que con los reservados va vacío.
- **El id del disco lo da quien llama.** El paquete solo exige que venga. Crearlo y guardarlo es de T1-427.
- **Para T1-427:** si la carpeta de restos no se puede leer, tampoco se puede leer un id guardado adentro. Hay que resolver de dónde sale el id en ese caso, para que ese aviso no se repita al reiniciar.
- **Revisión independiente:** sin errores en el código. Señaló que ningún test comprobaba que `darPorResuelto` cierre solo el aviso de esa ruta y ese tipo. Se sumó el test, que falla si se saca cualquiera de los dos filtros.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** hay una tabla de avisos para quien opera el sistema. Cada uno dice qué problema hay, en qué máquina y en qué carpeta. Todavía nadie los escribe ni los muestra: eso es de T1-427, T1-571 y T1-572.
- **Por qué es sensible:** el aviso dice dónde puede haber una carpeta con datos personales en claro de toda la concesión (Ley 25.326, art. 9).
- **Qué mirar:** ¿está bien que la entrega final lleve los avisos sin la máquina ni la carpeta, y que diga quién cerró a mano cada uno?
- **Si está mal:** se cambia con una migración nueva antes de la primera entrega final. Lo que ya quedó en la auditoría (el tipo, cómo se resolvió y quién lo cerró) no se puede sacar.
