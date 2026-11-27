---
id: T2-81
titulo: Boletines: avisos de trabajos que afectan ventanas, cortes de vía por obra y atrasos al público
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-18, T2-19, T2-80]
requisitos: [REQ-BOL-023, REQ-BOL-024, REQ-BOL-025]
requiere_humano: true
---

## Objetivo

Controlar los plazos de aviso de los trabajos que afectan ventanas y de los cortes de vía por obra, y avisar al público los atrasos de los trenes.

## Criterio de aceptación

- Un trabajo programado que se superpone con ventanas asignadas (`trafico.ventana-de-trabajo.aprobada`, T2-18, por nombre con esquema propio, lector tolerante, ADR 0009 §3) abre un reloj que vence al inicio del quinto DH anterior al comienzo, con `@crm/plazos` y feriados nacionales; se cumple con el aviso a la CNRT y a cada operador afectado con hora y constancia; un aviso después del vencimiento queda «cumplido tarde» salvo que el trabajo esté marcado «emergencia» con fundamento, que queda en la auditoría (test REQ-BOL-023).
- Un corte de vía por obra abre un reloj que vence 30 días corridos antes de su inicio para el aviso a los operadores con tráfico en el tramo y exige la notificación previa a la AC antes del inicio; cada aviso queda con hora y constancia; un corte que empieza sin la notificación o con avisos tardíos queda marcado y genera una alerta (test REQ-BOL-024).
- Cuando el atraso de un tren de pasajeros (`trafico.circulacion.atrasada`, T2-19) supera el umbral de su clase, genera el aviso con el atraso y la causa para cada estación siguiente de su recorrido y lo envía con hora y constancia; un atraso actualizado genera un aviso nuevo; el aviso se publica como evento para publicación web (test REQ-BOL-025).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-023 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-024 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-025 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- Contrato 7.3.6, 7.3.9 y 7.9.6; técnico 5.4.4.3 y 24.3.2; RO de San Martín y Urquiza art. 142
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
