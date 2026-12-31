---
id: T2-118
titulo: Tráfico: corregir un horario mal cargado y ajustes de los surcos
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-09]
requisitos: []
requiere_humano: true
---

## Objetivo

La sesión de revisión probó los surcos de [T2-09](T2-09-trafico-surcos-diagramas-y-horarios.md) y encontró ocho cosas que no aceptan un horario imposible, pero conviene arreglar antes de conectar las rutas.

## Criterio de aceptación

- **Un tipo de tren mal cargado se puede corregir.** Hoy el número queda tomado para siempre, y un tren de pasajeros cargado como carga rige sin acto. El mismo tren se da de alta de nuevo con otro tipo cuando el surco anterior ya dejó de circular o no llegó a regir. Nunca hay dos a la vez: lo exige también la base (tests, uno simultáneo).
- **Una versión de pasajeros rechazada o cargada por error se puede descartar,** con un motivo de una lista cerrada y auditoría. La lista separa las que ya no se pueden aprobar (tests).
- El 422 dice el día real en que el tren no cumple, también si la precaución empieza cuando el tren ya pasó (test).
- Un punto en el borde de un tramo (km 20, con tramos de 0 a 20 y de 21 a 60) es de ese tramo (test).
- Un cambio que cruza la medianoche esperando la auditoría no cambia un día ya empezado: la fecha se vuelve a mirar después de auditar. Otro test falla si la fecha no se mira dentro de la transacción.
- La base rechaza un `registrada_en` muy distinto de su propia hora, con una tolerancia chica, o el `SPEC.md` dice el límite.
- El cálculo del recorrido no frena a la API: hoy, en un ramal con muchos segmentos, la deja hasta 1 segundo sin atender. `pedazosDe` (`src/dominio/recorrido.ts`) mira solo lo que toca el trayecto. La nota fija un máximo medido y lo cuida un test sin cronómetro, por cantidad de pedazos o de comparaciones.
- Un surco tiene un tope de ramales, con su 422 (test). Con 100, el alta ocupa hoy una conexión entre 15 y 20 segundos.
- El 409 del alta dice que el surco puede estar en ramales que esa persona no ve. El `SPEC.md` aclara que `rige.hasta` sí deja saber que hay otra versión: no se oculta, porque decir que sigue sin fin sería falso.
- OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-TRA-005; la nota de T2-09

## Notas

- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma el cálculo que frena a la API (revisión de la PR #662). El 409 del alta se prueba con un concesionario limitado a un ramal.
- **Sensible, prioridad media, antes de conectar las rutas.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- Va antes de T2-48 y T2-89.
- Pedida por la sesión de revisión al leer la PR #662, 2026-12-31.
