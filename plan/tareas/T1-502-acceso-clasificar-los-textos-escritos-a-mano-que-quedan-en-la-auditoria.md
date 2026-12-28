---
id: T1-502
titulo: Acceso: clasificar los textos escritos a mano que quedan en la auditoría
etapa: 1
modulo: modulos/acceso
estado: hecha
depende: [T1-473]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Acceso guarda en la auditoría, y en sus eventos, textos escritos a mano, como el fundamento del rechazo de una solicitud. Ninguna migración los marca y nadie los clasificó. La auditoría no se puede cambiar y sale entera en la exportación final, también en la pedida sin los datos reservados. **Tiene que estar antes de cargar datos reales de este módulo.**

## Criterio de aceptación

- La nota lista todos los textos escritos a mano del módulo que llegan a la auditoría o a un evento, y qué se hizo con cada uno. Por lo menos: el fundamento de un rechazo, el de la vinculación de un operador, la descripción de una solicitud, las constancias de las versiones, y la razón social y la inscripción de un operador, que puede ser una persona.
- Los fundamentos, los motivos y las observaciones técnicas pueden quedar en claro. El `SPEC.md` lo declara, y la ayuda del campo dice que no se escriban nombres ni datos de personas.
- Lo que suele nombrar a una persona, y lo que no entre claro en ninguno de los dos grupos, va a una tabla reservada, con su id en la auditoría, como en [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md). Los eventos no lo llevan o lo declaran reservado.
- Si algo pasa a una tabla reservada, un test lo carga por la API y comprueba que no aparece en la auditoría ni en los eventos.
- Los asserts existentes no se aflojan. Tests por ruta, atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media.**
- Pedida por la sesión de revisión en la PR #514, 2026-12-25.

### Qué se hizo (2026-12-25)

- `acceso.textos_de_la_auditoria` (migración 0005): guarda cada texto que la auditoría no copia. La base rechaza cambiar o borrar una fila; `crm_app` solo lee y agrega. La auditoría lleva «[reservado]» en el campo y, en `textosGuardados`, su lugar y el id de la fila.
- Un único caso de uso, `auditarSinTextos`, tapa, guarda y audita en la transacción del cambio. `antes` y `despues` llevan los dos sus ids. Un registro cargado antes de la tabla guarda lo que decía la primera vez que se audita entero; el cambio de marca de un operador audita solo la marca y la versión, así que no guarda nada.
- La migración solo agrega la tabla y comentarios: no toca filas ni auditoría existentes. Un test la aplica sobre una base con datos en la 0004 y comprueba que nada cambió y que la cadena sigue válida.
- Las columnas de origen de los textos que van a la tabla quedan marcadas `reservado`.
- El evento `acceso.operador-registrado` pasa a la versión 2, sin `razonSocial` ni `inscripcion.numero`. Se buscó en todo el repo quién lo consume: ningún módulo ni app está suscripto a un evento de acceso.
- La ayuda de cada campo está en OpenAPI: los que quedan en claro piden no escribir nombres ni datos de personas; los otros dicen que se guardan reservados. El módulo no tiene pantallas.
- `SPEC.md` declara qué va a dónde. No se tocó `docs/arquitectura.md`: el patrón es el de T1-473 y T1-499.

### Todos los campos revisados

Se siguió cada llamada a `auditar` (13) y a `publicar` (12) del módulo. «A la tabla» incluye: «[reservado]» en la auditoría y columna de origen `reservado`.

| Registro | Campo | Qué se hizo |
| --- | --- | --- |
| Operador | `razonSocial` | Puede ser una persona: a la tabla; fuera del evento |
| Operador | `inscripcion.numero` | Identifica a quien puede ser una persona: a la tabla; fuera del evento |
| Operador | `inscripcion.constancia` | Dudoso (puede nombrar al operador o a quien firmó el acto): a la tabla; no estaba en el evento |
| Operador | `vinculacion.fundamento`, también en `historialDeVinculacion[]` y en los eventos del alta y del cambio de marca | Fundamento: en claro, con la ayuda |
| Operador | `operadorEmpresaId` | Código de la empresa en la identidad (minúsculas, números y guiones): en claro; la ayuda pide no usar el nombre de una persona |
| Operador | `vinculacion.causa`, `vinculado`, `linea`, fechas, `esLaConcesionaria`, `altaConfirmada` | Listas cerradas, línea de la red, fechas y valores de sí o no |
| Solicitud | `descripcion` | Dudoso (texto libre del operador): a la tabla; no estaba en el evento |
| Solicitud | `rechazo.fundamento`, también en el evento | Fundamento: en claro, con la ayuda. Lo que agrega el sistema (la falta de inscripción) no cita la razón social ni el número |
| Solicitud | `rechazo.motivo`, `estado`, `procedimientoVersion`, `plazoDelConvenio`, `convenioId` | Listas cerradas, ids, números y fechas |
| Convenio | `clausulas.acceso`, `.seguridadYMantenimiento`, `.peaje`, `.resolucionDeConflictos` | Dudosos (pueden nombrar a una parte o a un árbitro): a la tabla; no estaban en el evento |
| Convenio | `adendas[].referencia` | Dudoso (puede nombrar a quien firmó): a la tabla; no estaba en el evento |
| Convenio | `modeloVersion`, `ajuste`, `plazo`, fechas de firma | Los pone el sistema o son fechas. De quien firma, el módulo no guarda nombre ni cargo |
| Versión del procedimiento y del modelo | `titulo`, `referencia` | No son fundamento, motivo ni observación técnica: a la tabla; no estaban en los eventos |
| Versión | `presentacion.constancia`, `aprobacion.acto`, `respuesta.constancia` | Dudosos (pueden nombrar a quien firmó, presentó o recibió): a la tabla; no estaban en los eventos |
| Versión | `cambios` | Observación técnica (qué cambia del texto anterior): en claro, con la ayuda |
| Versión | `reemplazo.correccion`, también en el evento de la presentación | Motivo: en claro, con la ayuda |
| Versión | `documento`, `numero`, `estado`, `silencio`, `respuesta.resultado`, `reemplazaA`, fechas | Listas cerradas, ids, números y fechas |
| Todos | `registradoPor`, `resueltaPor`, `altaConfirmadaPor`, `presentadaPor`, `aprobadaPor`, `respondidaPor` y el actor | Id del usuario: es la prueba de quién lo hizo |
| Todos | `empresaId`, `conservarHasta`, `version`, instantes | Código de la empresa del usuario, fechas y números |

### Qué deja de salir en la exportación sin los reservados

- De un operador, la razón social, el número y la constancia de su inscripción. Quedan el código de su empresa, la línea, las fechas de la inscripción y la marca con su fundamento.
- De una solicitud, la descripción. De un convenio, el texto de sus cuatro cláusulas. De una adenda, su referencia. De una versión, el título, la referencia, la constancia de presentación, el acto de aprobación y la constancia de la respuesta. Quedan los ids, los estados, las fechas y los fundamentos.
- Con los reservados sale todo.

### Límites, sin cumplir o sin probar

- Un nombre escrito en un campo que quedó en claro no se detecta, ni en el código de la empresa.
- Lo auditado y los eventos publicados antes de la 0005 no se corrigen. Hoy no hay datos reales.
- La referencia de una adenda se guarda con la conservación del convenio. Si el fin de la concesión cambia entre la firma del convenio y la adenda, esa fila queda con una fecha anterior a la de la adenda. Lo aceptó la sesión de revisión (PR #528): el texto original sigue en `acceso.adendas` con su fecha.
- Un texto con el carácter U+0000 responde 500 en lugar de 422, como antes de esta tarea. No queda nada guardado; va en otra tarea.
- La tabla no está encadenada: si alguien con la dueña de la base cambiara una fila, la verificación de la cadena no lo detectaría.
- El comentario de `apps/worker/src/exportacion/exportacionCompleta.ts` que nombra a T1-502 queda viejo: está fuera de este módulo y no se tocó.
- `pnpm verificar` entero, con cobertura, y Playwright quedan para el CI.

### Asserts existentes que cambiaron

Ninguno: ningún test existente exigía en la auditoría ni en un evento un texto que ahora va a la tabla.

### Verificación

Con la base real, por separado y con código de salida 0: `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest sobre `modulos/acceso`, `apps/worker/src/exportacion`, la composición de la API y del worker, el OpenAPI y la carga de datos de prueba (31 archivos, 1373 tests). Una corrida más amplia, con las tres apps enteras, no terminó en diez minutos con el equipo cargado; esas quedan para el CI.

Los tests de la tabla y los que cargan los textos por la API se vieron fallar antes del código (41 de 43). Los dos que ya pasaban comprueban lo que no tenía que cambiar: que la migración no toca lo que había y que la API sigue mostrando los textos. Los dos del dominio se escribieron junto con el código.

**Revisión:** la hizo primero el mismo agente que escribió el código. Después lo leyeron dos revisores en contexto limpio, uno de código y uno de seguridad, sobre `90b76c8`. Encontraron una sola cosa, de gravedad baja y solo de texto, ya corregida: el cambio de marca de un operador no guarda los textos de un registro anterior a la tabla, porque no los audita.

La sesión de revisión leyó `5c6c667` y pidió tres tests más, sin cambios en el código: que todo se guarde o no se guarde nada si falla la auditoría, el texto o el evento; la empresa, la conservación y el autor de cada fila; y dos campos con el mismo texto. Se vieron fallar rompiendo el código a propósito.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** en acceso abierto, la auditoría ya no lleva la razón social de un operador, el número ni la constancia de su inscripción, lo que pide una solicitud, las cláusulas de un convenio, la referencia de una adenda, ni el título, la referencia, las constancias y el acto de aprobación de una versión del procedimiento o del convenio modelo. Esos textos van a una tabla que no se puede cambiar ni borrar, y la auditoría lleva su id. El aviso interno del alta de un operador ya no lleva su razón social ni su número. No cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** un operador puede ser una persona, y una constancia o una cláusula puede nombrar a quien firmó (Ley 25.326). La auditoría no se puede corregir y sale entera en la exportación final de la concesión, también cuando se pide sin los datos reservados.
- **Qué mirar:** la exportación final pedida sin los datos reservados ya no lleva la razón social de los operadores, el texto de las cláusulas de sus convenios ni el acto con que la autoridad aprobó cada versión; de cada uno quedan los códigos, los estados y las fechas. ¿Alcanza así, o alguno de esos datos tiene que salir también sin los reservados?
- **Si está mal:** los datos siguen guardados y la exportación con los reservados los lleva; para que uno salga siempre alcanza con una migración que le quite la marca a su columna. En cambio, un nombre escrito en un campo que quedó en claro (el fundamento de una marca o de un rechazo, el motivo de una corrección o el resumen de cambios de una versión) queda en la auditoría y no se puede sacar.
