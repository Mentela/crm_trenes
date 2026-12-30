---
id: T2-01
titulo: Red ferroviaria: velocidad máxima y carga por eje vigentes con su RTV, y precauciones de boletines en la consulta
etapa: 2
modulo: modulos/red-ferroviaria
estado: lista
depende: []
requisitos: [REQ-RED-010]
requiere_humano: false
---

## Objetivo

Registrar la velocidad máxima y la carga por eje permanentes de cada segmento con su historia, y sumarlas al puerto `ConsultasDeRed` para que tráfico, boletines, STC y peaje las lean a una fecha. La consulta devuelve además las precauciones temporales vigentes que publica boletines, sin que cambien el valor permanente.

## Criterio de aceptación

- **Se construye sobre lo que ya existe.** Las capas `velocidad` y `carga-por-eje` ya tienen vigencia, correcciones y el acto que se pide si suben ([T1-444](T1-444-red-ferroviaria-prioridad-alta-cargar-las-capas-de-via-que-congela-el-acta.md)). No hay una segunda tabla de valores permanentes. Lo que se suma es el RTV, su fundamento y la autorización.
- **La misma regla por todas las rutas:** una suba no esquiva la autorización por `/red/correcciones` ni declarándola `mal-cargado`, con un test por ruta.
- **El RTV es una persona:** se guardan su nombre y su cargo, y no van en el evento ni en el log (Ley 25.326, art. 4), con test.

- Cada cambio de velocidad máxima o de carga por eje de un segmento es un registro nuevo con fecha desde, el RTV que lo decide y su fundamento; un aumento sin la autorización registrada se rechaza (test REQ-RED-010).
- La consulta a una fecha devuelve el valor vigente ese día, también para fechas pasadas después de un cambio (test REQ-RED-010).
- Agrega al puerto `ConsultasDeRed` (solo tipos en `src/contratos.ts`, implementación en `src/consultas.ts`) `velocidadVigente(conexion, { ramal, km, fecha })` y `velocidadesDeTramo(conexion, { ramal, kmDesde, kmHasta, fecha })`, que devuelven por segmento la velocidad máxima y la carga por eje permanentes, su fecha desde y su RTV, y aparte las precauciones vigentes que se superponen. La implementación se prueba contra la base.
- Fija el contrato de los eventos de restricciones de boletines, que todavía no existe (boletines requiere a una persona): se suscribe por nombre a `boletines.restriccion.incluida` y `boletines.restriccion.excluida` con esquema propio (lector tolerante, ADR 0009 §3) y documenta en `SPEC.md`, como eventos consumidos, sus campos mínimos: `renglonId`, `boletin` (número del boletín de vía), `linea`, `ramal`, `kmDesde`, `kmHasta`, `tipo` (`A` o `B`), `velocidad` (km/h, 0 en el tipo B), `seccion` (SB, opcional), `contacto` (opcional) y `rigeDesde`; la exclusión lleva `renglonId` y `rigeDesde`. Tráfico (T2-09, T2-12, T2-13), STC (T2-68) y boletines (T2-72, T2-73, T2-78) usan este mismo contrato. El suscriptor guarda la proyección en el esquema propio, es idempotente por `evento.id` y la precaución nunca pisa la velocidad permanente (test REQ-RED-010).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** el alta o el cambio de la velocidad máxima o de la carga por eje de un segmento, con su RTV y su fundamento, exige, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030), porque el mantenimiento de un ramal subcontratado es del subcontratista (contrato 21.1.1; el alcance sale de los responsables de T1-06); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403, y un subcontratista sobre un ramal que no administra también (test). Las lecturas del puerto y de las rutas de consulta no cambian.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-RED-010 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico anexo III y 25.2.14.2; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor)

## Notas

- Puesta al día por la sesión de revisión, 2026-12-29: la tarea era anterior a las capas de la vía. Los tres primeros criterios mandan sobre los demás.
- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): se agrega la separación de funciones (concesionario, o subcontratista en sus ramales) para que un operador no cambie velocidades ni cargas por eje.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): se enlaza en las fuentes el ADR 0012, que respalda el contrato de eventos fijado por el consumidor.
