---
id: T2-05
titulo: Tráfico: circulaciones con una máquina de estados única, fuentes, hora oficial y toma de posesión por línea
etapa: 2
modulo: modulos/trafico
estado: lista
depende: []
requisitos: [REQ-TRA-004, REQ-TRA-036, REQ-TRA-001]
requiere_humano: false
---

## Objetivo

La base del sistema de tráfico: cada circulación sigue la misma máquina de estados en las tres líneas, cada transición guarda su fuente, toda hora es la oficial y cada línea tiene su instante de toma de posesión, antes del cual no se registra ninguna circulación como propia.

## Criterio de aceptación

- Toda circulación sigue la máquina de estados programada, alistada, lista para partir, con AUV, en marcha, arribada, cerrada o cancelada, definida como función pura en `src/dominio/`; una transición no permitida se rechaza con el motivo (test REQ-TRA-004).
- Cada transición guarda quién, cuándo y desde qué fuente (STC, operador, CCT, carga manual), se audita y publica `trafico.circulacion.transicion` documentado en `SPEC.md` (test REQ-TRA-004).
- Toda hora se toma del reloj inyectable y se muestra en la hora oficial argentina; un dato externo cuya hora difiere en más de 30 segundos de la de recepción queda marcado con la diferencia y se guardan las dos horas; el listado de fuentes con desfase sale por día (test REQ-TRA-036).
- Cada línea tiene su fecha y hora de TdP; antes de ese instante no se puede registrar ninguna circulación como propia (test REQ-TRA-001). La salud del módulo por línea se completa en T2-28.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-004 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-036 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-TRA-001 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-28.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.1.1 a 9.1.3 y 9.2; contrato 4.1.1 inc. 21, 5.3.1 inc. 3 y 7.1.1

## Notas

- Creada por T0-31 (planificación de la etapa 2).
