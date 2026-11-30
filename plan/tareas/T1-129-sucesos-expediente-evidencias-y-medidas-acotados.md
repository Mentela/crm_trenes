---
id: T1-129
titulo: Sucesos: verificación del expediente y carga de evidencias acotadas, y alertas de medidas sin carreras ni datos de más
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-29, T1-30]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar lo que encontraron las revisiones de la PR #142 (T1-29) y de la PR #149 (T1-30). La verificación del expediente y la carga de evidencias se pueden usar para agotar memoria o llenar el almacén COMPLIANCE, que no se puede vaciar. Además, la alerta de medidas vencidas tiene una carrera y publica más datos de los necesarios.

## Criterio de aceptación

Evidencias (`src/aplicacion/evidencias.ts`, `src/http/evidencias.ts`), REQ-SUC-010:

- `verificarExpediente` no junta los archivos en memoria: lee y verifica de a uno (`almacen.leer` ya compara la huella y está acotado por `tamanoMaximo`), suelta cada contenido antes de leer el siguiente y tiene un tope de archivos y de bytes por verificación (422 con su código al pasarlo). No se cambia `@crm/archivos`: esta tarea no depende de ninguna de `plataforma/archivos` (ver `plan/decisiones.md`). Test del tope.
- La verificación tiene un tope y un candado por suceso. Una verificación simultánea del mismo suceso se rechaza (409) con `pg_advisory_xact_lock` o el try-lock equivalente. La otra opción es pasarla a un job y devolver el resultado cuando termine. Test de las dos verificaciones simultáneas.
- La carga de evidencias tiene un límite de frecuencia y de cantidad por usuario y por suceso. Pasado el límite responde 429 con su código. Test.
- El `bodyLimit` de la ruta de carga sale de `tamanoMaximo` del almacén: base64 ocupa 4/3, más un margen para el resto del cuerpo. Ya no se usa el `LIMITE_DEL_CUERPO` fijo de 64 MiB.
- La intención de carga queda registrada antes de subir el archivo. Así un archivo que llegó al almacén sin una fila en la base se puede detectar como huérfano. Test del caso en que falla la base después de subir.
- `GET /sucesos/:id/evidencias` se pagina con `limite` y `despuesDe`, como `GET /sucesos/evidencias`.
- La auditoría del alta no copia enteros `descripcion` ni `nombreDeArchivo`: los recorta o guarda solo su largo. En el OpenAPI, los dos campos advierten que no deben llevar datos personales.

Medidas (`src/aplicacion/medidas.ts`), REQ-SUC-013:

- `avisarMedidasVencidas` bloquea la medida (`forUpdate`) dentro de la transacción y vuelve a comprobar que siga `pendiente` y vencida antes de insertar la alerta. Test: una medida cumplida entre la lectura y el aviso no avisa.
- `GET /sucesos/medidas?vencidas=false` devuelve solo las que no están vencidas sin cumplir. Hoy el filtro solo actúa con `true`. Test.
- `responsable` no sale en los eventos de medidas (`sucesos.alerta-de-medida` y los de alta y cambio), o solo sale si es un código de cargo o área validado y no un nombre. Se actualiza el contrato de eventos y su test.

## Fuentes

- Revisión de la PR #142 (T1-29) y de la PR #149 (T1-30), 2026-11-30.
- REQ-SUC-010, REQ-SUC-013; Ley 25.326 (datos personales); ADR 0012 (contrato de eventos).

## Notas

- Creada por T1-128 (2026-11-30).
