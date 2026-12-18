---
id: T1-355
titulo: Plan: seguimientos de las PR #375 a #389 (acta asentada re-subida, código del tope de versiones, validación de envíos retroactivos, reservas del expediente y deuda técnica)
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejaron las revisiones de las PR #375 (T1-332), #376 (T1-240), #377 (T1-351), #381 (T1-340), #383 (T1-353), #384 (T1-172), #385 (T1-299), #386 (T1-354), #387 (T1-335) y #389 (T1-189), y la integración de las #371 y #373, del 2026-12-18. No toca código ni archivos de control.

## Criterio de aceptación

- Tareas nuevas, una por módulo, todas humanas, con criterios verificables y tests con el requisito en el título:
  - [T1-356](T1-356-bienes-la-verificacion-del-inventario-detecta-el-pdf-de-un-acta-asentada-borrado-y-vuelto-a-subir.md) (`modulos/bienes`, depende de T1-299, `bloqueada` hasta integrar T1-354): la verificación del inventario detecta un acta o una comunicación ya `asentada` cuyo PDF se borró y se volvió a subir (compara versión e historial, no solo la huella). De la #386; alto, efecto legal (ADR 0017; contrato 5.4.2 y 34.3).
  - [T1-357](T1-357-archivos-pasar-el-tope-de-versiones-de-versionesde-lanza-un-error-con-codigo-propio.md) (`plataforma/archivos`, depende de T1-315, `bloqueada` hasta integrar T1-354): `versionesDe` lanza un error con código propio al pasar las 100 entradas, con el tope sin cambios; bienes deja de reconocerlo por el texto en otra tarea. De la #386; afecta una alerta con efecto legal.
  - [T1-358](T1-358-sucesos-un-envio-retroactivo-a-validar-lo-aprueba-o-rechaza-otro-usuario-con-cargo-validador.md) (`modulos/sucesos`, depende de T1-172, `bloqueada` hasta integrar la #384 con el estado «a validar»): la validación de los envíos retroactivos «a validar» por quien ocupa `jefe_up`, con separación de funciones, auditada; el reloj cumple cuando cada destino exigido tiene un envío válido (contrato 24.3.1). De la #384.
  - [T1-359](T1-359-sucesos-el-expediente-para-la-autoridad-reserva-los-textos-y-datos-personales-que-faltan.md) (`modulos/sucesos`, depende de T1-189; REQ-SUC-016 y REQ-SUC-017): el expediente para la autoridad reserva los textos libres y datos personales que todavía salen completos, salvo con `incluirReservados` (rol `datos_reservados`, autoridad y motivo, auditado) (Ley 25.326; técnico 8.4.2; contrato 7.6.4.2). De la #389.
- [`plan/decisiones.md`](../decisiones.md): en «Cómo se decide», la regla nueva de seguimientos y la lección de proceso de `pr.mjs --integrar`; en «Aceptadas por delegación», la decisión de los envíos retroactivos (contrato 24.3.1), la del cargo validador y la de los campos reservados del expediente; la fila del margen de 15 min, reemplazada.
- [`plan/handoff-cierre.md`](../handoff-cierre.md): sección a, tres filas del 2026-12-18 (envíos retroactivos «a validar», cargo validador y reloj por destino, campos reservados del expediente para la autoridad), y las filas del 2026-12-01 de textos libres remiten a la última; sección b, la fila del margen de 15 min del envío retroactivo marcada reemplazada y la de textos libres del expediente precisada por la decisión de campos reservados ([T1-359](T1-359-sucesos-el-expediente-para-la-autoridad-reserva-los-textos-y-datos-personales-que-faltan.md)); sección e, filas nuevas al final de las #375, #376, #377, #381, #383, #385, #386, #387 y #389 (con el destino de las de la #389 corregido: el tope `ARCHIVOS_TAMANO_MAXIMO_MB` es deuda de `apps/api`, la reserva de `validaciones_de_difusion.huella` es test de sucesos), del test intermitente de `evidenciasYMedidasAcotadas` (que sí frena el CI), el recordatorio de sumar T1-354 a `depende` de T1-356 y T1-357, el de [T1-358](T1-358-sucesos-un-envio-retroactivo-a-validar-lo-aprueba-o-rechaza-otro-usuario-con-cargo-validador.md) `bloqueada` hasta que se integre la #384, y el pendiente para la persona «sin plazo para validar» un envío retroactivo; la fila de `plazoMs` marcada resuelta por la #373 y la de `plataforma/db/src/limpieza.ts` citando `desarrollo` (#371 integrada).
- [T1-343](T1-343-auditoria-el-proveedor-de-anclajes-pasa-su-senal-a-la-lectura-y-la-aborta-al-vencer.md): sin el pendiente de la fila de `plazoMs`, que resolvió este plan.
- `node herramientas/tareas.mjs` pasa.

## Fuentes

- Revisiones de la sesión de revisión de las PR #375, #376, #377, #381, #383, #384, #385, #386, #387 y #389 (2026-12-18).
- Código leído en `origin/desarrollo` (`3b84186`) y en las ramas `tarea/T1-354` y `tarea/T1-172`.

## Notas

- **Ids:** T1-353 y T1-354 ya están tomados por PR abiertas (#383 y #386), que crean sus propios archivos; este plan no los crea ni los edita. Las nuevas son T1-356 a T1-359.
- **Regla nueva de seguimientos** (2026-12-18, pedido de Lorenzo vía la sesión de revisión): solo va a tarea un hallazgo crítico o alto, o de seguridad, datos personales o efecto legal; lo demás, aunque sea medio, a la sección e. Por eso el medio de la #381 (`connection: close` con el cuerpo incompleto) y el de la #387 (`docker rm --force` contado dos veces) van a la sección e y no a tareas.
- **Humanas:** las cuatro tocan efecto legal o datos personales, y T1-358 y T1-359 dependen de tareas humanas con PR abiertas (T1-172 y T1-189); una automática no puede depender de una humana (ADR 0012, «Contexto», punto 1; T0-30, criterio 9).
- **T1-354 fuera de `depende` (apartado del pedido):** el pedido era que T1-356 y T1-357 dependieran de T1-354, pero su archivo todavía no existe en `desarrollo` (lo crea la #386) y `herramientas/tareas.mjs` rechaza una dependencia inexistente. Dependen de T1-299 y T1-315, que existen y están hechas; para que `pnpm tareas` y el orquestador no las ofrezcan antes de la #386, quedan en `estado: bloqueada`. Al integrarse la #386, el plan siguiente suma T1-354 a `depende` y las pasa a `lista` (recordatorio en la sección e del handoff).
- **Filas que citan ramas:** las filas de la sección e que citan `rama tarea/T1-353` (#383), `tarea/T1-354` (#386), `tarea/T1-335` (#387) y `tarea/T1-189` (#389) pasan a citar `desarrollo` en el plan que siga a la integración de cada PR, como se hizo acá con la fila de la #371; cuando exista el archivo de T1-353 (y el de T1-354), sus filas lo enlazan como las demás.
- **Tareas con PR abiertas, sin editar:** T1-172, T1-189, T1-335, T1-353 y T1-354. Lo que había que sumar a las Notas de T1-189 (que deja para después las reservas del expediente) lo dice T1-359. Los bajos de la #383 (T1-353) y el medio de la #387 (T1-335) van a la sección e con las rutas de sus ramas.
- **Lección de proceso:** `herramientas/pr.mjs --integrar` exige que el archivo de la tarea exista ya en `origin/desarrollo`; T1-353 (#383) y T1-354 (#386), creadas en su misma PR, las integra una persona. Las tareas nuevas van primero por PR de plan, como esta.
- Sumada después de la revisión: [T1-360](T1-360-sucesos-el-test-de-la-renovacion-del-candado-espera-a-verlo-tomado-antes-de-medir.md) (sucesos, automática). El test intermitente de la renovación del candado frenó el CI de esta misma PR, que solo cambia `.md`, y pasa de la sección e a tarea con su causa: el test supone con un sueño fijo que la primera verificación ya tomó el candado.
- **Revisión de la #390 (2026-12-18), resuelta por delegación en esta misma PR:** T1-359 sigue la regla de la decisión de la PR #205 (reservado salvo `incluirReservados`; precisa la fila del 2026-12-01, sin reemplazarla), con la lista de campos completa y sin el caso imposible del 422; T1-358 queda `bloqueada` hasta la #384 con el estado «a validar», con cargo validador `jefe_up`, separación de funciones, reloj por cada destino exigido y 404 para otra empresa. La fila del margen de 15 min queda reemplazada en `plan/decisiones.md` y en el handoff; las filas de la #389 apuntan a `apps/api` (tope) y al test de sucesos (huella).
