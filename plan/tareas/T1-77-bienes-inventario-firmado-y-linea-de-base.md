---
id: T1-77
titulo: Bienes: inventario inicial firmado en el acta de TdP y línea de base de los dos primeros años
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-76]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Congelar el inventario inicial con las constancias de firma del acta de TdP y comparar contra él durante los dos primeros años. Fija el escudo del contrato 9.6.7: lo aprueba una persona.

## Criterio de aceptación

- El inventario se congela en una versión fechada con la huella de su contenido y las constancias de firma de las tres partes; los bienes en discrepancia salen así; después no se modifica y la verificación detecta una alteración.
- Dados un bien y una fecha se obtienen su estado inicial y el actual; solo un estado peor se marca «deterioro respecto del inicio».
- Un reclamo de la AC dentro de los 2 años sobre un bien sin deterioro queda señalado no sancionable con la cita del 9.6.7.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la versión del inventario o el reclamo y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la versión del inventario o el reclamo.
- Pasa REQ-BIE-006 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-007 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 5.4.2, 9.6.7 y 1.1.1.158; circular 5, consultas 121 a 125

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.
- Plan (T1-77, agente autónomo):
  1. Dominio puro `modulos/bienes/src/dominio/lineaDeBase.ts`: escala del estado del bien (`bueno`, `regular`, `malo`, `fuera_de_servicio`, la de REQ-BIE-022; interpretación, validar con el asesor), las tres partes que firman (concesionario, Concedente y BCyL; contrato 5.4.2 y 1.1.1.158), validación del congelamiento, JSON canónico y huella SHA-256, ventana de 2 años desde la TdP, comparación inicial/actual y calificación del reclamo de la AC con la cita del 9.6.7. Tests unitarios con REQ-BIE-006 y REQ-BIE-007 en el título.
  2. Migración `0006-inventario-inicial-y-linea-de-base.sql`: `estado` en `versiones_bien` (el estado actual vive en el inventario vivo, con sus versiones), `inventarios_iniciales` (uno por empresa y línea, contenido, huella y firmas, inalterable) y `reclamos_de_la_ac` (empresa, línea y ramal con índice; editable, sin borrar, empresa inmutable).
  3. Casos de uso `aplicacion/inventarioInicial.ts` (congelar, leer, listar, verificar, línea de base de un bien a una fecha) y `aplicacion/reclamos.ts` (alta, lectura, edición con `version` y `exigir` sobre la ubicación nueva, listado con `filtroDeAlcance`), con auditoría y eventos.
  4. Rutas y esquemas (`http/esquemasDeLineaDeBase.ts`) y tests de integración contra la base (`http/inventarioInicial.test.ts`, `http/reclamos.test.ts`), con un usuario de otra empresa y uno restringido a un ramal.
  5. SPEC.md, eventos nuevos en `contratos.ts`, `pnpm verificar`, revisión y PR.
- Hecho (T1-77, agente autónomo):
  - REQ-BIE-006: `POST /bienes/inventarios-iniciales` congela, por empresa y línea, el inventario que sale del informe conjunto cerrado (422 `informe-conjunto-abierto` si no lo está): cada bien transferido con su versión del maestro, su estado, su relevamiento, sus observaciones («en discrepancia») y sus ocupaciones (sin la identidad), con la huella SHA-256 del JSON canónico y la constancia de firma del concesionario, el Concedente y BCyL (contrato 5.4.2), cada una con la huella que firmó. Uno por línea (409); la base rechaza cambiarlo o borrarlo. `POST …/:id/verificacion` recalcula la huella y detecta una alteración aunque se reescriba también la huella (no coincide con la firmada).
  - REQ-BIE-007: el estado del bien (`bueno`, `regular`, `malo`, `fuera_de_servicio`) es un campo opcional de cada versión del maestro (migración 0006), así el estado a una fecha es el de la versión que regía. `GET /bienes/inventario/:id/linea-de-base?fecha=` da el inicial y el actual y marca deterioro solo si está peor. `POST/GET/PATCH /bienes/reclamos` registra los reclamos de la AC y los califica al leer: `no_sancionable` con la cita del 9.6.7 dentro de los 2 años y sin deterioro.
  - Multiempresa: `reclamos_de_la_ac` lleva `empresa_id`, `linea` y `ramal` con índice; el inventario inicial, `empresa_id` y `linea` (es de la línea entera). Tests de integración con otra empresa (listado vacío, 404 al leer, verificar y modificar) y con el subcontratista del C-3 (no congela ni lee el inventario de la línea; mover su reclamo a un bien del C-14 da 404).
  - De paso: `fechaValida` de `dominio/bienes.ts` tiraba una excepción con un mes fuera de rango (2027-13-01); ahora da falso.
  - Interpretaciones a validar con el asesor (la PR es `requiere_humano`): la escala del estado (la de REQ-BIE-022); un bien sin estado inicial o fuera del inventario queda `sin_linea_de_base` (no se lo marca no sancionable); el inventario inicial exige el informe conjunto cerrado; los 2 años van del día del acta, inclusive, al aniversario, exclusive.
  - Corregido en la revisión de la PR #173: el reclamo puede llevar el estado que constata la AC (`estadoConstatado`, de la escala) y la calificación compara con el inicial el peor entre ese y el del maestro, así el estado que carga el concesionario no tapa un deterioro constatado; sin constatación, el `detalle` dice que la comparación sale solo del maestro. La fecha, la referencia y el estado constatado del reclamo no se editan (422 `reclamo-inmutable`). Interpretación a validar con el asesor: que sin estado constatado por la AC la calificación siga saliendo del estado cargado en el maestro (y pueda dar `no_sancionable`); la lectura conservadora sería `sin_linea_de_base`, pero contradice el criterio y los tests de REQ-BIE-007 tal como están.
  - Corregido en la segunda revisión de la PR #173: un reclamo con `estadoConstatado` tampoco cambia de bien (422 `reclamo-inmutable` con el campo `bienId`), porque la constatación es de ese bien y el bien elige la línea de base; sin constatación se sigue pudiendo corregir (lo exige el test de edición existente). La base lo garantiza también: el trigger `bienes.reclamo_datos_de_la_ac_inmutables` (migración 0006) rechaza cambiar fecha, referencia, estado constatado y, con constatación, el bien, para cualquier camino de escritura con el rol de la app. Interpretación conservadora a validar con el asesor.
  - Decisión de Lorenzo (2026-12-01, opción A de la revisión de la PR #173, la recomendada): sin estado constatado por la AC, un reclamo dentro de los 2 años sobre un bien sin deterioro según el maestro queda `pendiente_de_constatacion` (`noSancionable: false`, con la cita del 9.6.7), no `no_sancionable`: el maestro lo carga el concesionario, que es quien se beneficia del escudo. Reemplaza la interpretación anterior («sin estado constatado, la calificación sale del maestro y puede dar `no_sancionable`»). El deterioro que el concesionario cargó en el maestro sigue saliendo `deterioro_respecto_del_inicio` sin esperar la constatación, y un bien que faltaba al inicio también queda pendiente sin constatación. Los tests de REQ-BIE-007 que afirmaban `no_sancionable` sin constatación ahora cargan `estadoConstatado`. Como el estado constatado no se edita (422 `reclamo-inmutable` y trigger), la constatación posterior de la AC se carga como otro reclamo.
  - Revisión de seguridad de la PR #173 (tercera ronda), no corregido en la tarea: el `estadoConstatado` que habilita `no_sancionable` lo carga el mismo concesionario o subcontratista que se beneficia del escudo del 9.6.7 (la CNRT solo lee y `referencia` es texto libre), así que la constatación es una transcripción sin acreditar. Cómo se acredita un dato de la AC (rol o firma de la AC, acta adjunta con huella, validación humana) es una decisión de arquitectura con efecto legal: queda para un ADR `Propuesta` (extender el ADR 0017 a la constatación del reclamo o una tarea hermana de T1-167, `requiere_humano`). La mitigación mínima (que un rol con escritura no pueda obtener `no_sancionable`) contradice el test existente de REQ-BIE-007 en `http/reclamos.test.ts` («queda no sancionable con la cita del 9.6.7»), que no se cambia. Seguimiento: el ADR 0017 (Propuesta) se extiende a la constatación de la AC en el reclamo y la tarea hermana de T1-167 es **T1-175** (`modulos/bienes`, `requiere_humano`, `bloqueada` hasta que se resuelva el ADR), creadas en la PR de plan T1-174.
  - Fuera de alcance: la clase de vía recibida (anexo III del PET) como línea de base de las vías, y las pantallas (el criterio no las pide). La revisión se hizo en esta sesión con los roles de `agents/` (no había herramienta para lanzar subagentes).
