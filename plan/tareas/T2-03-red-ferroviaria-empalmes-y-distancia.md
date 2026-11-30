---
id: T2-03
titulo: Red ferroviaria: empalmes y distancia por el camino más corto sobre la red vigente a una fecha
etapa: 2
modulo: modulos/red-ferroviaria
estado: lista
depende: []
requisitos: [REQ-RED-026]
requiere_humano: false
---

## Objetivo

Registrar los empalmes entre ramales y calcular la distancia sobre la red entre dos ubicaciones, que peaje usa para las toneladas-km y tráfico para los recorridos.

## Criterio de aceptación

- Cada empalme une dos ramales con el km de cada uno, con vigencia (test REQ-RED-026).
- La distancia entre dos ubicaciones (ramal y km) se calcula por el camino más corto sobre tramos en operación y devuelve los tramos que recorre y la suma de longitudes; sin camino posible, lo dice con el motivo (test REQ-RED-026).
- Con la red vigente a una fecha, la misma consulta da el mismo resultado aunque después cambien las progresivas (test REQ-RED-026).
- Agrega al puerto `ConsultasDeRed` `distancia(conexion, { desde, hasta, fecha })`, probado contra la base. El cálculo de camino es una función pura de `src/dominio/` con su test.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** el alta o el cambio de un empalme, y de cualquier dato que se cargue para el cálculo de distancias, exige, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Es única de la concesión: el empalme une ramales y la distancia que da es la base del peaje de toda la línea (contrato 13). Un operador o un subcontratista con la línea en su alcance recibe 403 (test). La consulta de distancia no cambia.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-RED-026 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Contrato 13; técnico anexo III
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): se agrega la separación de funciones (solo el concesionario) para que ni un operador ni un subcontratista alteren las distancias que usa el peaje.
