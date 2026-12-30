---
id: T2-88
titulo: Tráfico: hora oficial, marca de desfase y listado diario de fuentes
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-05]
requisitos: [REQ-TRA-036]
requiere_humano: false
---

## Objetivo

Saber qué fuentes mandan la hora corrida: la marca cuando un dato externo difiere en más de 30 segundos y el listado por día.

## Criterio de aceptación

- Un dato externo cuya hora difiere en más de 30 segundos de la de recepción queda marcado con la diferencia; se guardan las dos horas y no se rechaza (test REQ-TRA-036).
- El listado de fuentes con desfase sale por día, en la hora oficial argentina, sin inventar el dato del STC mientras su contrato no esté (test REQ-TRA-036).
- Lo que [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md) ya guardó también queda marcado, sin editar su migración (test).
- Pasa REQ-TRA-036 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma. Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea`, con índice; las de registros rechazan el DELETE. Migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance`, y las rutas por id llaman `exigir` antes de leer o escribir. Tests por ruta, atendidos con `crm_app`, vistos en rojo antes, con un usuario de otra empresa que no ve nada y recibe 404. `pnpm verificar` en verde.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.2

## Notas

- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md).
