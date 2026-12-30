---
id: T2-87
titulo: Tráfico: prioridad alta: hora de la toma de posesión de cada línea
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T1-388]
requisitos: [REQ-TRA-001]
requiere_humano: true
---

## Objetivo

Cada línea tiene un solo instante de toma de posesión. Separa la circulación propia de la de BCyL (contrato 5.5.2). La fecha ya está en el acta confirmada de red; falta la hora.

## Criterio de aceptación

- **Manda el acta confirmada de red, leída por el puerto `leerActaConfirmada`** (T1-453, como bienes), sin suscriptor ni copia: un suscriptor nuevo no recibe lo que ya se despachó, y el acta confirmada no cambia. Se lee **una sola vez, al fijar la hora**, en READ COMMITTED: candado propio, `leerActaConfirmada`, comparar y recién ahí escribir y auditar. Nunca por circulación.
- Sin acta confirmada, 409. Con otra fecha que la del acta, 409. Sin el puerto, falla cerrado: nunca se lee como «sin acta». Las rutas nuevas se montan solo si el plugin recibe el puerto. Con test de cada caso (REQ-TRA-001).
- El pliego no da la hora. La carga la concesionaria con su respaldo, y no se completa sola: ni con 00:00 ni con la de la configuración. «Interpretación: validar con el asesor».
- **La confirma otra persona,** como el acta: quien la cargó no la confirma (test de 403 con la misma persona). Exige el rol `concesionario` y que la empresa sea la concesionaria: un operador, un subcontratista y un `concesionario` de otra empresa reciben 403 (tests).
- Una fila por línea. Se cambia con motivo, con historial y con la misma confirmación de otra persona.
- La referencia del acta queda guardada con la fecha y la hora. Una función del dominio dice si un hecho es anterior o posterior a la toma de posesión por la hora **del hecho**, no la de carga; la usa T2-05.
- Si la hora no coincide con `CONCESION_TOMA_DE_POSESION`, manda el acta con su hora en tráfico y la diferencia se informa sin bloquear.
- Cada colección con escrituras por id tiene su GET por id con `linea`: sin él, el modo degradado podría no cortarla.
- Deja REQ-TRA-001 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-28.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma. Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea`, con índice; las de registros rechazan el DELETE. Migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance`, y las rutas por id llaman `exigir` antes de leer o escribir. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, con un usuario de otra empresa que no ve nada y recibe 404. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Contrato 5.5.2 y 7.1.1; técnico 9.1.1 a 9.1.3
- ADR 0001 y 0009 §2

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md), que no cerraba tocando solo tráfico.
- No toca `apps/api` ni los datos de prueba: el puerto lo conectan [T2-89](T2-89-api-conectar-la-toma-de-posesion-de-trafico.md) y [T2-90](T2-90-datos-de-prueba-conectar-la-toma-de-posesion-de-trafico.md).
