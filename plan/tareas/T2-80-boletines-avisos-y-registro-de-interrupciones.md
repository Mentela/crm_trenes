---
id: T2-80
titulo: Boletines: avisos de interrupción con constancia y registro de interrupciones a disposición de la CNRT
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-18, T2-25, T2-71]
requisitos: [REQ-BOL-021, REQ-BOL-022]
requiere_humano: true
---

## Objetivo

Avisar a la CNRT y a los operadores toda interrupción, restricción o contingencia y llevar el registro de interrupciones con los días de suspensión por ramal.

## Criterio de aceptación

- Una interrupción, restricción o contingencia (evento de sucesos o de tráfico, o alta manual) no se comunica sin causa, duración estimada, medidas de mitigación y hora estimada de normalización; el aviso va a la CNRT y a los operadores con ventanas asignadas en el tramo en ese período (proyección de `acceso.ventana.asignada` o `trafico.ventana-de-trabajo.aprobada`) con hora y constancia (huella del texto); cambiar la hora estimada genera un aviso de actualización a los mismos destinatarios (test REQ-BOL-021).
- Cada interrupción tiene línea, ramal, tramo de km, horas de inicio, respuesta y reposición, causa y medidas, y los tiempos se calculan solos; publica `boletines.interrupcion.registrada` y `boletines.interrupcion.normalizada` con los campos que fija tráfico (T2-25) (test REQ-BOL-022).
- El registro se exporta por período, línea y ramal con fecha de corte; suma por ramal los días de suspensión del año calendario (seguidos y no consecutivos) y alerta antes de llegar a 30 seguidos o a 60 no consecutivos con umbrales configurables (test REQ-BOL-022).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-021 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-022 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- Contrato 7.3.3, 7.3.5, 7.3.6 y 7.3.9; anexo IV 5.5; técnico 24.3.8 y 24.3.9

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
