---
id: T2-44
titulo: Bienes: ocupaciones ilegítimas con reloj de comunicación, aviso de seguridad y preexistentes
etapa: 2
modulo: modulos/bienes
estado: lista
depende: []
requisitos: [REQ-BIE-015, REQ-BIE-016, REQ-BIE-017]
requiere_humano: false
---

## Objetivo

Controlar los plazos de comunicación de cada ocupación ilegítima nueva y su aviso inmediato si afecta la seguridad, separando las preexistentes del inventario inicial. La identidad del ocupante sigue reservada (T1-44, T1-88).

## Criterio de aceptación

- Una ocupación nueva registra la hora de identificación y abre un reloj que vence al final del día hábil siguiente (nota «Interpretación: validar con el asesor»); se cumple al registrar la comunicación al Concedente y a la AC con hora, medio fehaciente y constancia; vencido, cuenta los días de atraso y la exposición en UP; cada gestión de liberación queda con fecha, tipo, expediente y resultado (test REQ-BIE-015).
- Marcar una ocupación como «afecta la seguridad, el servicio o la infraestructura» abre un reloj de 2 h que avisa a la hora y se cumple con el aviso a la AC registrado con hora y constancia; la marca publica `bienes.ocupacion.afecta-seguridad` con ramal y km para sucesos y boletines (test REQ-BIE-016).
- Una ocupación que figura en el inventario inicial congelado queda «preexistente, a cargo del Concedente» y no abre el reloj; una no inventariada lo abre aunque se alegue anterior; registrar una ocupación como preexistente después de congelar el inventario se rechaza (test REQ-BIE-017).
- El registro de la comunicación guarda la constancia de lo enviado por fuera del sistema: el sistema no genera ni envía el texto. Ningún dato reservado del ocupante sale en eventos ni en listados.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BIE-015 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-016 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-017 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 10 y 34.3; anexo IV 5.5

## Notas

- Creada por T0-31 (planificación de la etapa 2).
