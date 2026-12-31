---
id: T2-66
titulo: STC: terminales y FAT de cada vehículo, actuaciones del FAT y equipos compatibles de los operadores
etapa: 2
modulo: modulos/stc
estado: lista
depende: [T2-12, T2-17, T2-62, T2-64, T2-121]
requisitos: [REQ-STC-011, REQ-STC-012, REQ-STC-019]
requiere_humano: true
---

## Objetivo

Llevar la terminal y el FAT de cada vehículo, las actuaciones del FAT y de la cerca electrónica y la compatibilidad de los equipos de los operadores.

## Criterio de aceptación

- Cada locomotora y zorra tiene tipo de terminal (TB, MCT o ninguna) y estado de TB y de FAT con fecha desde y fuente, publicado con `stc.terminal.estado` con los campos que fija tráfico (T2-12); un FAT anulado exige el número del boletín de servicio que lo dispone; una zorra sin TB con AUV exige la autorización de la empresa; un tren sin TB o FAT operable que informa más de 30 km/h publica un exceso; la lista de trenes en circulación sin TB o FAT operable sale en todo momento (test REQ-STC-011).
- Cada actuación del FAT se guarda con tren, causa, etapa alcanzada, posición, velocidad, velocidad máxima y límites de la AUV y, para la cerca electrónica, los trenes frenados por cercanía; cada actuación con freno publica un evento que sucesos puede tomar; el listado se filtra por línea, ramal, tren y período (test REQ-STC-012).
- Cada locomotora de un operador tiene su terminal registrada con identificador, tipo, versión compatible y última verificación; el registro expone, para T2-67, si la locomotora tiene terminal compatible habilitada a una fecha; una posición o mensaje de una terminal no registrada publica un evento; el estado de compatibilidad sale con `stc.terminal.compatibilidad`, con los campos que fija acceso (T2-17) (test REQ-STC-019).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-STC-011 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-012 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-STC-019 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-67.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- ARO (STC); técnico 9.3.1 inc. 3; anexo IV 5.2

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): agrega T2-64 a depende (las actuaciones del FAT guardan los límites de la AUV vigente que registra T2-64) y deja REQ-STC-019 en curso: el rechazo de la programación sin terminal compatible es de T2-67, que lo cierra.
- Ajustada el 2026-12-31 por [T2-122](T2-122-plan-partida-de-t2-17-y-seguimientos-de-la-pr-673.md): espera a [T2-121](T2-121-worker-la-tarea-y-el-suscriptor-de-la-fiscalizacion-de-operadores.md). Si STC publica la compatibilidad antes de que el worker la escuche, esos eventos se pierden.
