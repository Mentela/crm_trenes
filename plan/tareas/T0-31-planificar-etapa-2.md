---
id: T0-31
titulo: Planificar las tareas de la etapa 2
etapa: 1
modulo: plan/tareas
estado: hecha
depende: [T0-24, T0-25, T0-26, T0-27, T0-28, T0-30]
requisitos: []
requiere_humano: true
---

## Objetivo

Igual que T0-30 para la etapa 2 (BOL, TRA, STC, ACC, PEA), con numeración T2-NN. Las tareas del adaptador del STC y de boletines de vía llevan `requiere_humano: true`.

## Criterio de aceptación

- Todo requisito de etapa 2 queda cubierto por al menos una tarea
- Ninguna tarea toca dos módulos
- El adaptador del STC se define contra una interfaz propia y un simulador, sin depender del manual que falta

## Fuentes

- plan/PLAN.md
- plan/requisitos/

## Notas

### Plan escrito (2026-11-26, agente autónomo)

Escritos los 85 archivos `plan/tareas/T2-01-*.md` a `T2-85-*.md`, con los criterios de T0-30 (tamaño, un módulo por tarea, hojas `requiere_humano`, ids de dos dígitos, títulos y archivos válidos para el orquestador, cierre de cada requisito en la última tarea del grafo) y las 19 instrucciones de su desbloqueo donde aplican a la etapa 2. Las T2-86 a T2-99 quedan para las tareas de seguimiento que salgan de las revisiones de la etapa 2.

**Reparto (85 tareas, 33 con `requiere_humano: true`):** `modulos/red-ferroviaria` 5 (T2-01 a T2-04; humana T2-53), `modulos/trafico` 19 (T2-05, T2-09 a T2-13, T2-18 a T2-29; humana T2-54), `modulos/acceso` 14 (T2-06 a T2-08, T2-14 a T2-17, T2-33, T2-34, T2-37, T2-38; humanas T2-56 a T2-58), `modulos/peaje` 9 (T2-30 a T2-32, T2-35, T2-36, T2-39 a T2-41; humana T2-59), `modulos/bienes` 7 (T2-42 a T2-47; humana T2-55), `modulos/stc` 10 (T2-60 a T2-69, todas humanas), `modulos/boletines` 13 (T2-70 a T2-82, todas humanas), `apps/api` 2 (T2-48; humana T2-83), `apps/worker` 2 (T2-49; humana T2-84) y `apps/web` 4 (T2-50 a T2-52; humana T2-85). Las automáticas son T2-01 a T2-52 y las humanas T2-53 a T2-85.

**Verificado con un script sobre los datos de los 85 archivos** (resultado en la PR):

- Los 149 requisitos de la etapa 2 de `plan/requisitos/` (BOL 27, TRA 35, STC 22, ACC 28, PEA 15, RED 7 y BIE 15) tienen al menos una tarea, y ninguna tarea lista un requisito de otra etapa.
- Cada tarea tiene un solo `modulo`, válido para `RE_MODULO`; títulos y nombres de archivo pasan `RE_TITULO` y `RE_ARCHIVO` (título más largo: 119 caracteres); ningún id pasa de T2-85.
- Las dependencias existen, no tienen ciclos, solo nombran tareas T2 (la etapa 2 no arranca hasta que la 1 esté hecha) y todas nacen `estado: lista`.
- Ninguna tarea automática depende, directa ni indirectamente, de una `requiere_humano`, y cada `requiere_humano` depende de todas las automáticas de su módulo.
- Cada requisito que aparece en varias tareas (13) tiene una única última tarea en el grafo: esa lo pasa a `hecho` y las anteriores lo dejan `en-curso`, como dice cada archivo.
- `pnpm tareas` valida el frontmatter de los 85 archivos.

**Criterio de aceptación de esta tarea:**

- Cobertura: los 149 requisitos tienen tarea (ver arriba).
- Un módulo por tarea: lo verifica el script; montar rutas, suscriptores y páginas es siempre una tarea aparte de `apps/api`, `apps/worker` o `apps/web`.
- **Adaptador del STC:** T2-60 define la interfaz propia `AdaptadorStc` en dos sentidos con un modelo canónico armado con lo público del pliego (ARO de los boletines de servicio 38, 137 y 230, macros y formulario de la AUV) y una batería de tests de contrato parametrizada por la fábrica del adaptador; T2-61 hace el simulador con reloj simulado y semilla fija, que pasa esa batería, y genera la especificación de interoperabilidad. El adaptador real se escribe cuando haya manual y licencia (pregunta abierta de `docs/arquitectura.md`) y tiene que pasar la misma batería; ninguna tarea depende del manual.

**Decisiones menores al escribirlo:**

1. **`requiere_humano`.** Todo STC y todo boletines, también las novedades y los avisos, por la regla de T0-30 («todo lo de STC y boletines») y de `CLAUDE.md`, que es más amplia que la de esta tarea (adaptador del STC y boletines de vía). En los demás módulos se separó lo que genera o envía un texto con efecto ante el operador o la autoridad (humano: T2-53, T2-55 a T2-59) del registro, el reloj y el cálculo (automático), como en T0-30: registrar la constancia de algo enviado por fuera no se tomó como producto ante la autoridad. La importación de la circulación de BCyL es migración de datos reales (T2-54). Si una persona quiere que las novedades (REQ-BOL-001 a 004) o los avisos (REQ-BOL-021 a 025) salgan sin aprobación, hay que bajar el esqueleto (T2-70) a automático, porque todo boletines depende de él.
2. **Sin puertos nuevos entre módulos transaccionales.** Los datos que cruzan tráfico, acceso, peaje, STC y boletines van por eventos con suscripción por nombre y esquema propio (ADR 0003 y ADR 0009 §3), y cada consumidor guarda su proyección. El único puerto de consulta es `ConsultasDeRed`, que crece en T2-01 a T2-04 (velocidades, secciones de bloqueo, distancia, régimen tarifario y aptitud). Así no hace falta decidir un orden de maestro a transaccional entre acceso y tráfico, que se leen mutuamente (capacidad ↔ asignaciones): eso sería una decisión de arquitectura nueva.
3. **Contrato fijado por el consumidor cuando el productor requiere a una persona.** Como ninguna automática puede depender de STC ni de boletines, la primera tarea automática que consume un evento suyo documenta en su `SPEC.md` el nombre y los campos mínimos, y la tarea humana que lo publica depende de ella y lo cumple: restricciones de boletines (T2-01, que también usan tráfico, STC y boletines), posiciones y estado de terminales (T2-12), AUV (T2-13), boletín de vía emitido (T2-20), mensajes (T2-23), enlace (T2-24), interrupciones (T2-25), compatibilidad de terminales (T2-17), acta conjunta (T2-35, que publica la humana T2-58) y lo que vuelve del ERP (T2-40). Es aplicación del lector tolerante del ADR 0009 §3; conviene que quien revise la PR lo confirme.
4. **Puerto opcional en las fábricas.** La primera tarea de cada módulo que usa `ConsultasDeRed` (T2-09 tráfico, T2-08 acceso, T2-30 peaje, T2-72 boletines, T2-62 STC) lo recibe como propiedad opcional, para no romper `apps/*` (que una tarea de módulo no toca), y las tareas siguientes del módulo que lo usan dependen de ella; T2-48 y T2-49 lo inyectan en las automáticas y T2-83 y T2-84 en boletines y STC (con el adaptador del sistema conectado de T1-81).
5. **Funciones reservadas a personas** (Operador de Control, funcionario facultado, agente de Vía y Obras, controlador de tráfico, Seguridad Operacional, quien escucha grabaciones): designaciones del módulo por línea y vigencia, auditadas, además de `exigir`. No se agregan roles a `plataforma/identidad`, cuyas tareas requieren a una persona.
6. **Módulos que todavía no existen** (mantenimiento, obras, personal, ERP, regulatorio, publicación web): sus eventos se consumen por nombre con el esquema documentado para cuando existan, y mientras tanto hay carga manual; lo que se les entrega se publica como evento.
7. **Tiempo real en la web:** la vista de la operación (T2-28, T2-29) usa refresco periódico; un canal nuevo de tiempo real necesitaría un ADR.
8. **Orden y camino crítico.** Tráfico es el módulo más largo (18 automáticas en serie): sus tareas tienen los ids más bajos junto con las de red y acceso de las que dependen, intercaladas en orden topológico (cada tarea depende solo de ids menores). Acceso y tráfico se alimentan en cadena (capacidad T2-10 → asignación T2-14 → comprometida T2-18; planes T2-15 → programa T2-20; aptitud T2-17 → alistamiento T2-21).
9. **Tope de 85.** Para entrar se unieron requisitos chicos del mismo módulo en una tarea (por ejemplo, demanda de 12 meses con contratos y planes en T2-15, servicios adicionales con combustible y valorización a pasajeros en T2-35) y se dejó una sola pantalla por módulo; STC no tiene pantalla propia (el estado del enlace se ve en la vista de la operación). Las tareas con tres o más requisitos son registros con reglas simples; si alguna supera lo que un agente hace bien en una corrida, se parte con un id de seguimiento.

**Revisión:** en esta sesión no había herramienta para lanzar los revisores independientes de `/delta4c-dev:revision`, así que la hizo el mismo agente contra esta especificación. Encontró dos huecos y los corrigió: T2-12 y T2-22 usaban el puerto de red sin depender de T2-09, y en STC ninguna tarea recibía el puerto. Conviene que la PR la revise una persona (lleva STC y boletines).

**Revisión independiente de la PR #53 (dos hallazgos altos, corregidos):**

- **Separación de funciones.** Solo T2-17 y T2-30 exigían el rol `concesionario` en el caso de uso; las demás traían el criterio genérico, donde el alta toma la empresa del usuario y un operador (que tiene `escribir`) podía asignarse una ventana, aprobar su plan o su liquidación. Ahora T2-07 a T2-11, T2-14 a T2-16, T2-18, T2-20, T2-22, T2-25, T2-27, T2-31 a T2-37, T2-39 y T2-40 tienen un criterio «Separación de funciones» como el de T1-58, T1-59 y T1-80, con test de 403 para el operador. En acceso y peaje el subcontratista actúa como concesionario sobre los ramales que administra (REQ-ACC-030, T2-32); en tráfico y en lo que es único de la concesión (criterios, neutralidad, Línea Base) también recibe 403. En la asignación y la neutralidad, un usuario designado como vinculado (T2-07) recibe 403 aunque tenga el rol `concesionario`.
- **Webhook a los operadores.** Las suscripciones de `@crm/eventos` filtraban solo por tipo y el sobre no llevaba empresa, así que T2-26 le habría mandado a cada operador los datos de todos. Se agregó **T2-86** (`plataforma/eventos`, automática): empresa opcional en el sobre y en la suscripción, despacho solo a la suscripción de la misma empresa y test con dos empresas sobre el webhook. Extiende el sobre como `reservados` sin cambiar la decisión del ADR 0003. T2-26 depende de ella (y de T2-19 y T2-21, que usaba sin depender), publica eventos `trafico.operador.*` con solo los datos de cada operador y suma el test de dos operadores sobre el webhook. Es la única dependencia hacia un id mayor (excepción al punto 8): las T2-86 a T2-99 estaban reservadas para estos seguimientos.

**Instrucciones encontradas en el contenido:** ninguna dirigida al agente en las tareas, los requisitos, los ADR ni el código leídos. El apartado «Desbloqueo» de T0-30 da instrucciones para escribir el plan de la etapa 1; es especificación integrada a `desarrollo` y se usó como criterio porque esta tarea pide hacer «igual que T0-30».
