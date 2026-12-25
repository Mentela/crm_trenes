---
id: T1-456
titulo: Sucesos: reservar los datos personales del plan de respuesta y de sus eventos
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-359, T1-471, T1-473]
requisitos: [REQ-SUC-016]
requiere_humano: true
---

## Objetivo

[T1-359](T1-359-sucesos-el-expediente-para-la-autoridad-reserva-los-textos-y-datos-personales-que-faltan.md) dejó «por decidir» los textos del plan de respuesta que pueden nombrar a una persona. En la exportación general salen completos, también sin el rol. Tres clases de eventos publican datos parecidos: la medida registrada, los de capacitación y la versión del plan.

## Criterio de aceptación

- En la exportación general sin el rol salen «[reservado]»: `capacitaciones_del_pre.instructor` y `constancia`; `versiones_del_pre.responsable` y `motivo`; `coordinaciones_del_pre.constancia`; `cambios_significativos_del_pre.descripcion`; `contactos_de_emergencia.telefono` y `canal_alternativo`.
- De `simulacros_del_pre` se reservan `resultados`, `participantes[].nombre`, `acciones[].descripcion`, `acciones[].responsable` y `acciones[].evidencia.referencia`; el resto del objeto sale.
- Con el rol salen completos. Las demás de `COLUMNAS_POR_DECIDIR` pasan a públicas y la lista queda vacía o se quita.
- `sucesos.medida-registrada` no lleva `autoridad`. Los eventos de capacitación llevan hoy `instructor`: deja de salir, salvo que sea un cargo del catálogo, como el responsable de una medida. `sucesos.version-del-pre-registrada` deja de llevar `motivo`, y `responsable` va solo si es un cargo del catálogo. `SPEC.md` deja de decir que ese evento no tiene reservados. `sucesos.simulacro-registrado` y `sucesos.simulacro-actualizado` dejan de llevar `escenario` y `participantes[].nombre`, y los de recursos de auxilio, `base` si puede nombrar a una persona. Se revisa quién los consume, y la versión del evento sube si corresponde.
- La auditoría de esos registros tampoco copia los textos: versiones, coordinaciones, cambios significativos, contactos con su teléfono, recursos de auxilio, simulacros y capacitaciones pasan por `auditado` y `cambioAuditado`, con sus rutas en `RESERVADOS_EN_LA_AUDITORIA` (`src/dominio/textosEnLaAuditoria.ts`). El valor que una edición pisa va a la tabla reservada de [T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md) y no queda en claro. Un test las recorre por la API, también editando, por ejemplo el teléfono de un contacto, y busca los valores de antes y de ahora en la auditoría y en el outbox.
- En `src/http/auditoriaSinTextos.test.ts` vuelven los dos asserts directos sobre `despues` que sacó T1-473: los asistentes de una capacitación y los textos del informe de investigación.
- En la API, la descripción de `incluirReservados` avisa que el expediente lleva también lo que decía cada texto del suceso antes de corregirlo. Las que dicen que el motivo de una lectura o de un pedido «queda en la auditoría» pasan a decir que queda guardado con el usuario y no se puede cambiar (`src/http/datosReservados.ts`, `src/http/esquemasDeExportacion.ts` y el detalle del 422 de `src/dominio/datosReservados.ts`). La de `src/http/esquemasDeDatosReservados.ts` no se toca acá: `apps/web/e2e` tiene una copia que un test compara, y las dos cambian en [T1-487](T1-487-sucesos-la-pantalla-avisa-que-lleva-el-expediente-y-donde-queda-el-motivo.md).
- `src/worker.test.ts` dice que el punto de entrada del worker no expone nada más del dominio, y hoy no lo prueba: acepta cualquier constante en mayúsculas y no mira los arrays. Pasa a exigir la lista exacta de lo que expone y qué es cada cosa.
- Tests vistos en rojo por cada campo. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; REQ-SUC-016.

## Notas

- **Sensible:** datos personales. Prioridad alta: tiene que estar antes de cargar datos reales del plan de respuesta.
- Pedida por la sesión de revisión en la PR #464, 2026-12-24.
- El evento de la versión del plan lo sumó la sesión de revisión en la PR #454, 2026-12-25.
- La auditoría y los eventos de simulacro salieron de la revisión de [T1-471](T1-471-sucesos-prioridad-alta-la-auditoria-de-un-documento-no-lleva-su-contenido.md) (PR #480), 2026-12-25.
