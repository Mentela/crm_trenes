---
id: T1-456
titulo: Sucesos: reservar los datos personales del plan de respuesta y de dos eventos
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-359]
requisitos: [REQ-SUC-016]
requiere_humano: true
---

## Objetivo

[T1-359](T1-359-sucesos-el-expediente-para-la-autoridad-reserva-los-textos-y-datos-personales-que-faltan.md) dejó «por decidir» los textos del plan de respuesta que pueden nombrar a una persona. En la exportación general salen completos, también sin el rol. Dos eventos publican datos parecidos.

## Criterio de aceptación

- En la exportación general sin el rol salen «[reservado]»: `capacitaciones_del_pre.instructor` y `constancia`; `versiones_del_pre.responsable` y `motivo`; `coordinaciones_del_pre.constancia`; `cambios_significativos_del_pre.descripcion`; `contactos_de_emergencia.telefono` y `canal_alternativo`.
- De `simulacros_del_pre` se reservan `resultados`, `participantes[].nombre`, `acciones[].descripcion`, `acciones[].responsable` y `acciones[].evidencia.referencia`; el resto del objeto sale.
- Con el rol salen completos. Las demás de `COLUMNAS_POR_DECIDIR` pasan a públicas y la lista queda vacía o se quita.
- `sucesos.medida-registrada` no lleva `autoridad`. Los eventos de capacitación llevan hoy `instructor`: deja de salir, salvo que sea un cargo del catálogo, como el responsable de una medida. Se revisa quién los consume, y la versión del evento sube si corresponde.
- Tests vistos en rojo por cada campo. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; técnico 9.2.6; REQ-SUC-016.

## Notas

- **Sensible:** datos personales. Prioridad media.
- Pedida por la sesión de revisión en la PR #464, 2026-12-24.
