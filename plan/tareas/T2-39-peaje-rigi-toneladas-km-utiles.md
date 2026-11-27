---
id: T2-39
titulo: Peaje: toneladas-km útiles y porción incremental del RIGI con cierre anual
etapa: 2
modulo: modulos/peaje
estado: lista
depende: [T2-27]
requisitos: [REQ-PEA-020]
requiere_humano: false
---

## Objetivo

Calcular las toneladas-km útiles de cada línea y año con los datos de tráfico y la porción incremental del RIGI.

## Criterio de aceptación

- Las TKU de una línea y un año se calculan con las toneladas netas y los km de cada tren circulado (`trafico.mes.cerrado` y `trafico.mes.ajustado`, T2-27, por nombre con esquema propio, lector tolerante, ADR 0009 §3), de todos los operadores y del concesionario, y se abren por tren, operador, tramo y mes (test REQ-PEA-020).
- La Línea Base de cada línea es un dato fijo con su fuente; al cerrar el año se calcula la porción incremental (cero si es negativa) y el cociente porción incremental / TKU totales, que quedan firmes con huella y rigen para el año siguiente (test REQ-PEA-020).
- Regenerar el cálculo de un año cerrado da el mismo resultado y una corrección posterior de un tren queda como ajuste con fecha que no cambia el año cerrado; publica `peaje.rigi.cerrado` para finanzas (test REQ-PEA-020; las TKU como toneladas netas llevan la nota «Interpretación: validar con el asesor»).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** registrar la Línea Base y cerrar el año exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-58). Un operador o un subcontratista con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-PEA-020 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PEA.md](../requisitos/PEA.md)
- PBCP de San Martín y Urquiza, anexo 10; Ley 27.742 y Dto. 749/2024
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
