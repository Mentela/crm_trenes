---
id: T1-442
titulo: Sucesos: revisar los registrados antes de cargar la red
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: []
requisitos: [REQ-RED-001]
requiere_humano: true
---

## Objetivo

Un suceso guarda si su ubicación cae fuera de la concesión según la red que había al registrarlo. Si la red se carga después, los registrados antes quedan marcados «fuera de la concesión» aunque no lo estén, y nadie los revisa.

## Criterio de aceptación

- Con permiso y alcance sobre la línea, una persona pide revisar los sucesos registrados antes de cargar la red. Primero ve cuáles cambiarían y a qué valor; después confirma, con motivo obligatorio.
- Nunca se corrige en silencio: ni al cargar la red ni en un proceso automático.
- De cada suceso corregido quedan el valor anterior, el nuevo, quién y cuándo, en la misma transacción que la auditoría y el evento.
- Lo ya presentado o comunicado (partes, registros, comunicaciones) no cambia. Si el suceso figura en uno, la vista previa lo dice.
- Repetir la confirmación no cambia nada. Dos personas a la vez no pisan el valor anterior, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Circular 5, C62; contrato 24.3; REQ-RED-001.

## Notas

- **Sensible:** cambia un dato que entra en presentaciones ante la autoridad. Prioridad media.
- Mientras tanto, en producción la red se carga antes de habilitar el registro de sucesos (`plan/handoff-cierre.md`, sección c).
- Pedida por la sesión de revisión en la PR #457, 2026-12-24.

### Qué se hizo

- `GET /sucesos/revision-de-ubicaciones` es la vista previa: mira de a 50 los sucesos de la línea marcados fuera de la concesión, en una transacción de solo lectura, y devuelve los que hoy caen adentro. `POST` en la misma ruta corrige los que la persona vio, con motivo, todos o ninguno. Los ubica el mismo puerto que el alta y la edición (`ConsultasDeRed.tramo`), a la fecha del suceso. El detalle está en `modulos/sucesos/SPEC.md`, «Revisión de los sucesos registrados antes de cargar la red».
- Migración 0035: `textos_de_la_auditoria` admite el tipo `motivo_de_correccion`. No cambia ninguna fila. El motivo sale en el expediente solo con los datos reservados.
- **Informados:** se corrigen, como ya permite `PATCH /sucesos/:id`. La marca no es uno de los once datos del aviso ni va en el parte, el registro semestral o las comunicaciones.
- **Cerrados:** no se corrigen (técnico 8.3; la base lo rechaza). Se muestran con su impedimento. Lo mismo un suceso cuyo ramal es de otra línea.
- **Plazos:** ningún reloj depende de la marca. No se recalculan, y un test compara los relojes antes y después.
- **Otros módulos:** `sucesos.suceso-actualizado` lo escucha `modulos/ambiente`, que no lee la marca ni el tramo.
- Repetir la confirmación responde 409 y no cambia nada: la versión que se vio ya no es la vigente.

### Qué falta o no se probó

- Los bienes afectados de un daño guardan su propia marca y son inalterables: no se revisan acá. Hace falta decidir qué hacer con ellos en otra tarea.
- La vista previa no dice en qué estados de situación ni exportaciones completas figuró un suceso: el módulo no guarda cuáles llevaron.
- Los que se marcaron dentro de la concesión no se revisan, aunque después se haya corregido la red.
- No hay pantalla: es solo la API.
- La red de los tests es la de memoria del módulo, no la tabla de `red-ferroviaria`.
- La fila del procedimiento de `plan/handoff-cierre.md` (sección c) sigue como estaba: esta tarea no toca ese archivo.
- Revisión: la hizo la misma sesión que escribió el código, sobre el diff, porque no tenía con qué lanzar revisores aparte. No es independiente.

### Tests que cambian

- `plugin.test.ts`: la lista exacta de rutas suma las dos nuevas. Ningún otro assert existente cambia.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** quien puede escribir sucesos en toda la línea ve cuáles quedaron marcados «fuera de la concesión» porque la red se cargó después, y los corrige con un motivo. Antes de confirmar ve en qué documentos presentados figura cada uno. Nada se corrige solo.
- **Por qué es sensible:** la marca sale en el expediente que se entrega a una autoridad y en la exportación completa. Uno que se pida después de corregir no dice lo mismo que uno entregado antes.
- **Qué mirar:** ¿Está bien que se corrija un suceso ya informado, aunque figure en un parte presentado, y que uno cerrado quede con la marca vieja?
- **Si está mal:** los estados que se corrigen se cambian en una sola regla. Lo ya corregido no vuelve atrás con esta ruta, pero el valor anterior, quién y cuándo quedan en la auditoría. Los plazos, los partes, los registros y las comunicaciones no cambian en ningún caso.
