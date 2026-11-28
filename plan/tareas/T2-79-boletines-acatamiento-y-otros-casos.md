---
id: T2-79
titulo: Boletines: acatamiento de las limitaciones de velocidad y otros casos que obligan a emitir un boletín de vía
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-12, T2-20, T2-23, T2-78]
requisitos: [REQ-BOL-019, REQ-BOL-020]
requiere_humano: true
---

## Objetivo

Cruzar las posiciones de los trenes con los renglones vigentes para detectar excesos, y preparar el BV de cada caso del reglamento que lo exige.

## Criterio de aceptación

- Con las posiciones y velocidades de cada tren (`stc.posicion.recibida` con el contrato de T2-12, por nombre, lector tolerante, ADR 0009 §3) cruza cada punto con los renglones vigentes en ese ramal y km a esa hora; cada exceso queda con tren, operador, tramo, hora, velocidad medida y permitida y renglón, genera una alerta y se lista por tramo y por día (test REQ-BOL-019; nota «Interpretación: validar con el asesor»).
- Cada caso tiene un motivo de un catálogo con sus campos obligatorios (paso a nivel; zorra con su detalle; semáforo; cambio o cerrojo con número y tipo; equipo con el tren o locomotora; vías afectadas con la cuadrilla liberada) (test REQ-BOL-020).
- El evento que lo origina en otro módulo (`trafico.zorra.requiere-boletin` de T2-20, `trafico.anomalia-de-via.reportada` de T2-23, y los de mantenimiento y STC por nombre) crea un borrador de BV para el Operador de Control; al emitirlo publica `boletines.boletin-de-via.emitido` con su `origenId`; si un tren con AUV sobre ese tramo entra antes de que el BV se emita, se genera una alerta (test REQ-BOL-020).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-019 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-020 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- RO de San Martín y Urquiza arts. 120 a 134, 301, 314 y 608; DSO X.4.1.13, X.7.7 y X.7.10; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
