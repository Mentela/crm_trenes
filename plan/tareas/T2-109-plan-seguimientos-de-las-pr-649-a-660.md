---
id: T2-109
titulo: Plan: seguimientos de las PR #649 a #660
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar lo que pidió la sesión de revisión al leer las PR #649 a #660 y poner al día los registros.

## Criterio de aceptación

- Quedan cargadas T1-662 a T1-666, T2-110 y T2-111.
- `plan/revision-final.md` y `plan/handoff-cierre.md` están al día con lo integrado hasta esta PR.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs`, sin errores.

## Notas

- **Una tarea que ya existía cambia:** T1-655 va antes de producción.
- Ninguna deja de estar marcada para una persona ni cambia de módulo.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** se cargan siete tareas. T1-664 hace que una evidencia alterada de un suceso quede anotada aunque la auditoría esté ocupada. T1-665, T1-666 y T2-111 hacen que ningún archivo de ambiente, de los informes o de tráfico quede guardado sin que nada diga de quién es. T1-663 hace que el aviso de una carpeta con datos personales sin borrar no se cierre si alguien la mueve, y que un bloqueo de la base no frene al worker. T1-662 deja ver y reenviar los eventos que no llegaron a otro módulo. T2-110 ajusta la corrección de la hora de un tren. T1-655 (el log de la API) va antes de producción. No cambia código.
- **Por qué es sensible:** hasta T1-663, si alguien mueve esa carpeta en lugar de borrarla, el aviso se cierra y los datos personales siguen en el disco (Ley 25.326, art. 9).
- **Qué mirar:** ¿sabe quien opera el sistema que la carpeta se borra y no se mueve? ¿Están hechas T1-635, T1-655, T1-662 y T1-663 antes de producción, T2-110 antes de la primera toma de posesión, y T1-664, T1-665, T1-666 y T2-111 antes de cargar datos reales?
- **Si está mal:** se cambia en otra PR de plan. Ningún dato cambia.
