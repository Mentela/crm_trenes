---
id: T2-12
titulo: Tráfico: seguimiento de cada tren en tiempo real y velocidad máxima autorizada con excesos por tramo y día
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-01, T2-02, T2-05, T2-88, T2-09]
requisitos: [REQ-TRA-013, REQ-TRA-014]
requiere_humano: false
---

## Objetivo

Guardar cada informe de posición, saber dónde está cada tren y controlar que no supere la velocidad máxima autorizada en cada punto: la menor entre la permanente, las precauciones de boletines y los topes del tren.

## Criterio de aceptación

- Fija el contrato de los eventos del STC que consume (STC requiere a una persona y todavía no los publica): se suscribe por nombre con esquema propio (lector tolerante, ADR 0009 §3) a `stc.posicion.recibida` (tren, locomotora, ramal, km, velocidad, SB, sentido, hora de origen y de recepción) y a `stc.terminal.estado` (locomotora, estado de TB y de FAT, desde, fuente), y documenta en `SPEC.md` sus campos mínimos; STC (T2-63 y T2-66) los publica con al menos esos campos. También admite posiciones del operador y de carga manual por la API.
- Cada informe se guarda con tren, hora, ramal y km, velocidad, SB y fuente; la fuente se deriva del canal autenticado (suscriptor del STC, ruta del operador, carga manual), nunca del cuerpo; la posición actual es el último informe válido y uno con hora anterior al último no la pisa; la reconstrucción del recorrido devuelve en orden la salida, los pasos por SB y puntos del itinerario y la llegada (test REQ-TRA-013).
- Un informe con hora de origen adelantada a la de recepción en más de 30 segundos no se rechaza: se guarda con las dos horas y la marca de desfase, como pide REQ-TRA-036 (cerrado en T2-88), y entra en el listado de fuentes con desfase; para elegir la posición actual, un informe con desfase de más de 30 s se ordena por su hora de recepción, así un reloj adelantado no congela el seguimiento ni deja una posición «del futuro» que tape las siguientes (test REQ-TRA-013).
- Lo informado por el STC prevalece sobre lo informado por el operador o cargado a mano: un informe del operador no pisa una posición del STC con hora igual o posterior, y entre dos con la misma hora vale el del STC; el otro queda guardado con su fuente (test REQ-TRA-013).
- Un operador solo informa posiciones de circulaciones cuyo `operador_empresa_id` es su empresa: la regla se aplica a todo informe de un usuario con rol `operador` en `usuario.roles`, por cualquier ruta, y el informe de otro operador sobre esa circulación se rechaza sin guardar nada (test con dos operadores, REQ-TRA-013). La ruta de carga manual (CCT) exige el rol `concesionario`: un operador o un subcontratista recibe 403 (test). Lo que llega de un suscriptor, sin usuario, toma `empresa_id` y `operador_empresa_id` de la circulación guardada, nunca del evento.
- Un informe fuera de la red concesionada (puerto `tramo`) se marca para el CT (test REQ-TRA-013); la marca por caer fuera de su AUV vigente la agrega T2-13, que tiene el registro de AUV y cierra el requisito.
- La velocidad máxima autorizada en un punto y un instante es la menor entre la permanente (`velocidadVigente`), las precauciones vigentes (proyección del contrato de boletines de T2-01) y los topes del tren (sin FAT o con TB inoperable 30 km/h, empujado 20 km/h, velocidad reducida); cada informe con velocidad mayor queda como exceso con tren, tramo, día, velocidad medida y autorizada (test REQ-TRA-014).
- Un tren con FAT o TB inoperable queda con el tope de 30 km/h hasta que el concesionario registre su reparación; el listado de excesos por tramo y por día da la exposición de 10.000 UP, contando como una infracción varios excesos en el mismo tramo el mismo día (nota «Interpretación: validar con el asesor») (test REQ-TRA-014).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** registrar la reparación de la FAT o la TB de un tren exige, en el caso de uso, el rol `concesionario` en `usuario.roles`; es una acción única de la concesión, así que un subcontratista también recibe 403; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Deja REQ-TRA-013 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-13.
- Pasa REQ-TRA-014 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 3.1 inc. 8, 9.2 y 9.3.1; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): se rechazan posiciones con hora futura, prevalece el STC, cada operador informa solo sus circulaciones, el suscriptor toma empresa y operador de la circulación, la reparación de FAT/TB es del concesionario, y REQ-TRA-013 lo cierra T2-13 porque la marca fuera de la AUV vigente necesita su registro de AUV.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): un informe con hora de origen más de 30 s adelantada ya no se rechaza: se guarda con las dos horas y la marca de desfase, como pide REQ-TRA-036 (T2-05), y no reemplaza la posición actual; la carga manual exige `concesionario` y la regla de que un operador solo informa sus circulaciones vale por cualquier ruta; se enlaza el ADR 0012.
- Ajustada por la sesión de revisión al partir T2-05, 2026-12-30: suma T2-88, que tiene la marca de desfase y su listado. El contrato de los eventos del STC se fija acá y en T2-13.
