---
id: T2-30
titulo: Peaje: tarifario de cada convenio con tope del peaje máximo, excepciones y criterios objetivos
etapa: 2
modulo: modulos/peaje
estado: lista
depende: [T2-04, T2-08]
requisitos: [REQ-PEA-002, REQ-PEA-005]
requiere_humano: false
---

## Objetivo

Guardar el precio del peaje de cada convenio por versión, con los criterios objetivos que lo fundan y sin superar el peaje máximo vigente (T1-58), salvo las excepciones del contrato.

## Criterio de aceptación

- Se suscribe por nombre con esquema propio (lector tolerante, ADR 0009 §3) a los convenios que publica acceso (SPEC.md de acceso, T1-59) y a `acceso.condicion-especial.aprobada` (T2-08).
- El tarifario de un convenio guarda, por versión con vigencia, el precio en US$ por TKM con 5 decimales y las variables que lo diferencian (frecuencia, franja horaria, tipo de carga, tramo) (test REQ-PEA-002).
- Un precio mayor que el peaje máximo vigente del tramo a cualquier fecha de su vigencia se rechaza, salvo en un tramo clase 1 con la condición especial aprobada, en un tramo con incremento temporal o aumento del C-14 vigente, o en un tramo que el puerto de red marca «tarifa no regulada» (`regimenTarifario`, T2-04; nota «Interpretación: validar con el asesor») (test REQ-PEA-002).
- Cuando el peaje máximo baja de un precio ya pactado, el convenio queda marcado para revisar y la liquidación usa el menor de los dos (test REQ-PEA-002).
- Cada versión de precio registra los criterios objetivos que la fundan (frecuencia, franja, tipo de carga, clase de vía, extensión) y no se guarda sin al menos uno; publica `peaje.precio.versionado` (operador, convenio, período, precio por TKM y criterios), documentado en `SPEC.md`, que usa acceso (T2-37) (test REQ-PEA-005).
- Registrar o cambiar un precio exige el rol `concesionario` en el caso de uso (separación de funciones, como T1-58); un operador ve solo los precios de sus convenios (test).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Primera tarea del módulo que usa `ConsultasDeRed`: la fábrica del plugin (y la de `src/worker.ts` si un suscriptor lo usa) lo recibe como propiedad opcional de sus dependencias, así `apps/*` sigue compilando; un caso de uso que lo necesita y no lo recibió falla con un error claro (test). Lo inyecta T2-48 en `apps/api` y T2-49 en `apps/worker`. Los tests del módulo usan una implementación en memoria de la interfaz.
- Pasa REQ-PEA-002 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-PEA-005 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-36.

## Fuentes

- [plan/requisitos/PEA.md](../requisitos/PEA.md)
- Contrato 13 y 7.2.4.1 inc. 2; PBCG 2.1.1.108 a 2.1.1.110; técnico anexo III; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
