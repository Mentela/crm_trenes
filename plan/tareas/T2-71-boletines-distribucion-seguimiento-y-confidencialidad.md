---
id: T2-71
titulo: Boletines: distribución por matriz versionada, seguimiento hasta la normalización y confidencialidad
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-70]
requisitos: [REQ-BOL-002, REQ-BOL-003, REQ-BOL-004]
requiere_humano: true
---

## Objetivo

Distribuir cada boletín de novedades a quien corresponde sin elegirlo a mano, seguirlo hasta la normalización y proteger su confidencialidad.

## Criterio de aceptación

- Los destinatarios salen de una matriz versionada por tipo de suceso y jurisdicción (línea, ramal y tramo de km); cada entrega queda con destinatario, canal, hora y constancia (huella del texto); un boletín de corte de vía no se emite sin motivo, magnitud y tiempo estimado de normalización; cambiar la matriz no altera los destinatarios de los ya emitidos (test REQ-BOL-002).
- Cada actualización es una entrada nueva vinculada al boletín original, con hora, autor y origen (carga directa del Jefe de la Unidad de Producción o del PCC por llamada), y se distribuye a los mismos destinatarios; la configuración por línea define quién puede cargarla; no pasa a «cerrado» sin la hora real de normalización; un boletín de incidente abierto sin actualización durante el lapso configurable genera una alerta (tarea programada) (test REQ-BOL-003).
- Un boletín de incidente solo lo leen sus destinatarios y las personas designadas, y cada lectura queda en la auditoría; publicarlo fuera de los destinatarios internos exige la validación registrada de Seguridad Operacional, con fecha y autor; sin ella el evento de publicación no sale (test REQ-BOL-004).
- **Al corregirse el ramal de un suceso, el acceso a su boletín de incidente se recalcula** (`sucesos.suceso-actualizado`): quien estaba en el ramal viejo deja de verlo y quien está en el nuevo lo ve. El boletín no cambia (test).
- La validación de Seguridad Operacional es para publicarlo afuera (SO-001 IV.3.1.4). **No demora que lo vea la CNRT,** a la que hay que informarle en 24 horas (contrato 24.3.1) (test).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-002 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-003 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-004 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- Anexo 1 del técnico: SO-PE-001 V.1.2, V.1.3.10, V.3.1, V.3.2, V.4, IV.4.1 y IV.4.4; contrato 7.6.1.2; anexo IV 5.2

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada el 2026-12-31 por [T2-126](T2-126-plan-los-datos-vacios-no-se-guardan-como-cero-y-seguimientos.md): suma los dos criterios del acceso, pedidos por la sesión de revisión al leer la PR #690. Boletines no se conecta antes de esta tarea.
