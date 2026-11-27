---
id: T2-36
titulo: Peaje: base de toneladas-km declaradas y liquidación mensual conciliada con lo circulado
etapa: 2
modulo: modulos/peaje
estado: lista
depende: [T2-03, T2-15, T2-27, T2-30]
requisitos: [REQ-PEA-003, REQ-PEA-004, REQ-PEA-005]
requiere_humano: false
---

## Objetivo

Calcular la base del peaje con las toneladas-km brutas declaradas en los planes de carga y liquidar cada mes a todo operador con convenio, conciliando con lo que circuló según tráfico.

## Criterio de aceptación

- Al recibir `acceso.plan-de-carga.aprobado` (T2-15, por nombre con esquema propio, lector tolerante, ADR 0009 §3) guarda por operador, convenio, mes y tramo las toneladas brutas y los km declarados con la referencia al plan y su versión; las TKM son toneladas brutas × km sobre la red (`distancia`, T2-03); un plan corregido genera una base nueva sin perder la anterior; un mes sin plan queda en cero hasta que llegue (test REQ-PEA-003). Si la fábrica de `src/worker.ts` necesita el puerto, lo recibe como propiedad opcional y T2-49 lo inyecta.
- Al cerrar un mes se genera una liquidación por cada convenio vigente aunque el operador no haya circulado, con la base declarada por el precio vigente de T2-30 en cada tramo y fecha; un convenio vigente sin liquidación del mes impide cerrar el período; ningún renglón supera el peaje máximo vigente salvo las excepciones de T2-30 (test REQ-PEA-004).
- La liquidación se concilia con `trafico.mes.cerrado` (T2-27) y lista por tramo las diferencias con su signo; lo circulado de más se liquida como ajuste al mismo precio y lo circulado de menos no reduce el peaje (nota «Interpretación: validar con el asesor»); una liquidación emitida no se edita: se corrige con una nota de ajuste que la referencia (test REQ-PEA-004).
- Desde cada renglón se llega al convenio y su versión, al precio, a sus criterios, al peaje máximo usado, al plan declarado y a lo circulado conciliado; un usuario de la AC consulta en solo lectura convenios, precios, criterios y liquidaciones de todas las empresas y cada consulta queda auditada (test REQ-PEA-005).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** cerrar un mes y emitir una liquidación o una nota de ajuste exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-58). Un operador con la línea en su alcance recibe 403 (test) y ve solo las liquidaciones de sus convenios.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-PEA-003 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-PEA-004 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-PEA-005 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-30), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PEA.md](../requisitos/PEA.md)
- Contrato 13 y 7.2.4.1; circular 5, consulta 99; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): la separación de funciones admite al `subcontratista` con el ramal en su alcance (REQ-ACC-030), como T2-08, en lugar de remitir a T2-32, que no es ancestro y no hace falta para eso.
