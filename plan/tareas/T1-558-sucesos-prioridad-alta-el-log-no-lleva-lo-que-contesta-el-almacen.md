---
id: T1-558
titulo: Sucesos: prioridad alta: el log no lleva lo que contesta el almacén de archivos
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-540]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Desde [T1-540](T1-540-worker-la-cola-de-las-tareas-programadas-no-guarda-el-mensaje-del-error.md) lo que falla en el worker llega al log sin el texto que contestó el almacén. Este módulo escribe avisos por su cuenta y pone ahí el mensaje de S3, que en un permiso negado nombra al usuario del almacén y al objeto. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Cubre los dos lugares de `conciliacionDeCargasDeEvidencia.ts`: el aviso de que no se pudo consultar el almacén y `errorParaElLog`.
- De un error del almacén quedan el código, el estado HTTP y el id del pedido. No quedan su mensaje ni los campos que el cliente S3 copia de la respuesta (`AWSAccessKeyId`, `Key`, `StringToSign`).
- La clave del objeto sigue en el aviso, puesta por el módulo: alguien tiene que encontrar el archivo.
- `errorParaElLog` saca el `detail` de PostgreSQL pero deja el mensaje, que también puede citar un valor: queda solo la clase y el código. Test con un error de la base que cite un nombre.
- Tests con un error de S3 que traiga usuario, clave de acceso y `StringToSign`: ninguno llega al log ni a la base, en cada lugar.
- No cambia qué se concilia, qué queda pendiente ni qué se audita. Si un assert existente exige el mensaje, la nota dice qué exigía y por qué cambia.
- Si conviene un filtro común en `plataforma/`, es otra tarea: esta no sale del módulo. `pnpm verificar` en verde.
- Mismo criterio y misma lista de códigos que [T1-557](T1-557-bienes-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md) (PR #578), también los de certificado. Si quedan dos listas iguales, la nota propone una tarea aparte para llevarla a `plataforma/archivos`: no se hace acá.
- Una subida que falla también deja su aviso, con la clave, el código, el estado y el número del pedido: que la causa no quede solo dentro del error que se le responde a quien subió ([T1-575](T1-575-bienes-una-subida-que-falla-deja-la-causa-en-el-log.md) es lo mismo en bienes).

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #569, 2026-12-28.
