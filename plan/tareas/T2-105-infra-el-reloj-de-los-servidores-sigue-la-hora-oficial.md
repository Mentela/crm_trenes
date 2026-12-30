---
id: T2-105
titulo: Infra: el reloj de los servidores sigue la hora oficial
etapa: 2
modulo: infra
estado: lista
depende: []
requisitos: [REQ-TRA-036]
requiere_humano: true
---

## Objetivo

El sistema marca como desfasado todo dato que llega con una hora que difiere en más de 30 segundos de la propia ([T2-88](T2-88-trafico-hora-oficial-y-desfases.md)). Si el reloj que está mal es el nuestro, marca lo que llegó en hora. Ningún documento exige sincronizarlo. **Es condición para producción y para la primera toma de posesión real. La hace una persona:** es configuración del despliegue.

## Criterio de aceptación

- Los servidores de la API, del worker y de la base siguen la hora oficial argentina, por una fuente que quede escrita en el procedimiento de despliegue.
- El procedimiento dice cómo se comprueba, cada cuánto y quién lo hace, y qué diferencia se tolera. Tiene que ser bastante menor que 30 segundos.
- Si un reloj se corre más de lo tolerado, alguien recibe un aviso. El procedimiento dice quién y qué hace con las horas guardadas mientras tanto.
- Si la base es gestionada, queda escrito qué garantiza el proveedor sobre su reloj.

## Fuentes

- REQ-TRA-036; reglamento operativo de San Martín y Urquiza, art. 30 y 32; reglamento operativo de Belgrano, art. 135
- Contrato 5.5.2: de la hora del primer paso depende de quién es cada tren

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
- También dependen de ese reloj los plazos ante la CNRT y las constancias que se asientan con hora.
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al dar el «apta» a la PR #637.
