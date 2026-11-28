---
id: T2-43
titulo: Bienes: gravámenes con consentimiento del Concedente, custodia con rondas y daños con reposición
etapa: 2
modulo: modulos/bienes
estado: lista
depende: [T2-42]
requisitos: [REQ-BIE-012, REQ-BIE-013, REQ-BIE-014]
requiere_humano: false
---

## Objetivo

Registrar gravámenes y medidas judiciales, la custodia de cada bien con sus rondas y novedades, y los daños hasta su reposición.

## Criterio de aceptación

- Cada gravamen o medida judicial se registra por bien con tipo, origen, fecha y estado; registrar un gravamen o una disposición sobre un bien transferido sin el consentimiento del Concedente adjunto (o una excepción marcada) se rechaza; el listado de bienes con gravámenes vigentes sale por línea y por fecha (test REQ-BIE-012).
- Cada inmueble, obrador o depósito tiene una modalidad de custodia (vigilancia propia, contratada, cerco o sin custodia con fundamento); el listado de bienes sin custodia asignada sale por línea; cada ronda o novedad se registra con bien, hora, autor y fotos (`@crm/archivos`), y una novedad de robo o daño publica `bienes.novedad-de-custodia.registrada` para sucesos (test REQ-BIE-013).
- Un daño se registra por bien con fecha, causa (propia, de tercero, fuerza mayor), suceso vinculado si lo hay y estado de reposición; no se cierra sin la reposición registrada (bien reparado o de reemplazo dado de alta con el movimiento de T2-42); el listado de daños abiertos sale con su antigüedad (test REQ-BIE-014).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BIE-012 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-014 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 9.5 y 10; anexo IV 5.5

## Notas

- Creada por T0-31 (planificación de la etapa 2).
