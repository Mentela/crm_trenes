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

- `verificarExpediente` no junta los archivos en memoria: lee y verifica de a uno (`almacen.leer` ya compara la huella, pero **no** está acotado por tamaño: trae el objeto entero a memoria), suelta cada contenido antes de leer el siguiente y tiene un tope de archivos y de bytes por verificación (422 con su código al pasarlo). Lo que acota cada lectura es que `subir` solo acepta archivos de hasta `tamanoMaximo` (lo valida con `validarArchivo`) y que el tope de bytes se controla con el `tamano` guardado de cada evidencia **antes** de leerla. No se cambia `@crm/archivos`: esta tarea no depende de ninguna de `plataforma/archivos` (ver `plan/decisiones.md`). Test del tope.
- La verificación tiene un tope y un candado por suceso. Una verificación simultánea del mismo suceso se rechaza (409) con `pg_advisory_xact_lock` o el try-lock equivalente. La otra opción es pasarla a un job y devolver el resultado cuando termine. Test de las dos verificaciones simultáneas.
- La carga de evidencias tiene un límite de frecuencia y de cantidad por usuario y por suceso. Pasado el límite responde 429 con su código. Test.
- El `bodyLimit` de las rutas que cargan archivos (`POST` de evidencias en `src/http/evidencias.ts` y de evidencias de medidas en `src/http/investigacion.ts`, que hoy usan el `LIMITE_DEL_CUERPO` fijo de 64 MiB) se calcula con una opción nueva y opcional del módulo, `tamanoMaximoDeArchivo` (en bytes), en `DependenciasDeSucesos` (`src/aplicacion/sucesos.ts`): base64 ocupa 4/3, más un margen para el resto del cuerpo. El puerto `Almacen` de `@crm/archivos` no expone `tamanoMaximo` y esta tarea no lo cambia: el valor es configuración del módulo, que la API le pasa desde `configuracion.archivos.tamanoMaximo` en T1-136. Sin la opción, se usa 50 MiB, el valor por omisión de `ARCHIVOS_TAMANO_MAXIMO_MB` (`plataforma/archivos/src/configuracion.ts`), con su comentario. Test: con la opción inyectada baja, un cuerpo apenas por encima del límite da 413 y uno apenas por debajo llega a la aplicación.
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
- Ajustada por T1-150 (2026-12-01): el `bodyLimit` sale de la configuración del módulo (`tamanoMaximoDeArchivo`), no del puerto `Almacen`, que no expone `tamanoMaximo`; y se corrige que `almacen.leer` esté acotado por `tamanoMaximo` (no lo está: lo acotan el tamaño validado al subir y el tope de bytes). Sigue sin depender de `plataforma/archivos` (ver `plan/decisiones.md`).
