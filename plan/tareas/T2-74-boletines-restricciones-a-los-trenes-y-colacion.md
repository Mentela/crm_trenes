---
id: T2-74
titulo: Boletines: restricciones comunicadas a los trenes con acuse del STC, colación, retransmisión y copias
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-12, T2-68, T2-73]
requisitos: [REQ-BOL-011, REQ-BOL-012, REQ-BOL-027]
requiere_humano: true
---

## Objetivo

Comunicar a los trenes en circulación cada restricción nueva o levantada con el acuse del STC, y registrar la transmisión verbal, la colación y las copias de los boletines de vía.

## Criterio de aceptación

- Emitir o anular un renglón publica la inclusión o exclusión con los campos de la macro (contrato de T2-01), que STC envía (T2-68); el acuse (`stc.restriccion.confirmada`) queda registrado con su hora; sin acuse dentro del lapso configurable (`stc.restriccion.no-aplicada` o vencimiento propio) se genera una alerta al Operador de Control (test REQ-BOL-011; nota «Interpretación: validar con el asesor»).
- Un renglón levantado sigue figurando como restricción hasta que el STC confirma la baja. «Sin confirmar» no se muestra como aplicado ni como rechazado ([ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md)) (test REQ-BOL-011).
- Una transmisión verbal no queda «colacionada» sin la hora de aprobación, el apellido de quien copió y las iniciales del Operador; cada retransmisión registra a quién; cada copia adicional registra fecha, hora, lugar y nombre del copiador y queda archivada vinculada al BV (test REQ-BOL-012).
- Las tablas de transmisiones, colaciones, retransmisiones y copias rechazan el DELETE (trigger) (test REQ-BOL-027).
- Un BV restrictivo para un tren a menos de la distancia configurada del límite (posición de tráfico, por nombre) no se marca transmitido sin la confirmación registrada del jefe de tren o del conductor (test REQ-BOL-012).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-011 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-012 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-BOL-027 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-81.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- RO de San Martín y Urquiza arts. 120 a 134; anexo del STC arts. 12 y 13
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): cubre con su test el rechazo del DELETE en colaciones y copias, que crea, y deja REQ-BOL-027 en curso (lo cierra T2-81).
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma un criterio del [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).
