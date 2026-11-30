---
id: T1-133
titulo: Bienes: el informe conjunto solo lee ocupantes de sus bienes y fija línea y clase al cierre
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-76]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar lo que encontró la revisión de la PR #146 (T1-76). El cierre del informe conjunto y su documento leen y auditan identidades de ocupantes que no son del informe. Son datos personales, así que la integra una persona.

## Criterio de aceptación

- El cierre (`cerrarInformeConjunto`) y el documento para el Concedente (`src/aplicacion/informesConjuntos.ts`) leen las identidades de `identidadesDeOcupantes` (`src/aplicacion/ocupaciones.ts`) filtradas en SQL por la empresa y por los bienes del informe. La auditoría solo registra la lectura de esas identidades (Ley 25.326, art. 4: datos adecuados y no excesivos). Test con un ocupante de otro bien y otro de otra empresa en la misma línea: ninguno se lee ni se audita.
- Contrato 6.3.5, «única oportunidad»: el cierre fija la línea y la clase de cada bien y las guarda en el informe. Un cambio posterior de línea o de clase no reabre la observación ni saca al bien del informe cerrado. Test.
- Se revisan los títulos `REQ-BIE-003` de `src/http/informesConjuntos.test.ts`. El que no prueba lo que dice su título se corrige: cambia el test para que lo pruebe, no el título para que diga menos.
- `agregarFotos` (`src/aplicacion/observaciones.ts`) llama a `exigirEmpresaDelUsuario`. Test: un usuario de otra empresa recibe 404.
- La huella de las fotos la calcula el servidor con el contenido recibido. La que manda el cliente se ignora o se rechaza si no coincide. Test.

## Fuentes

- Revisión de la PR #146 (T1-76), 2026-11-30.
- REQ-BIE-003, REQ-BIE-005; contrato 6.1.2 iii, 6.3.5 y 7.2.10.2; Ley 25.326.

## Notas

- Creada por T1-128 (2026-11-30). Se toma después de que se integre T1-76.
