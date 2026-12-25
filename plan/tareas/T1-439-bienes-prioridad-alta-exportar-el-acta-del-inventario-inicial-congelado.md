---
id: T1-439
titulo: Bienes: prioridad alta: exportar el acta del inventario inicial congelado
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: []
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

La red y bienes tienen que congelarse con la misma acta de toma de posesión. [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md) ya compara la suya con la de bienes, pero bienes no exporta cómo leerla. Sin eso, la confirmación del acta en la red responde 503. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- `@crm/bienes/contratos` exporta una lectura por empresa y línea del inventario inicial congelado: `{ fechaDelActa, referenciaDelActa }`, o `null` si todavía no hay.
- Recibe la conexión o la transacción de quien llama, para leer dentro de su transacción. No abre otra.
- No mezcla empresas ni líneas, con test.
- Tests contra la base con el rol `crm_app`. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- PBCG 2.1.1.1; contrato 5.4.1, 5.4.2 y 9.6.7.

## Notas

- **Sensible, prioridad alta:** de esta lectura depende con qué acta se congela la red.
- Propuesta en [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md) (PR #456), 2026-12-24.
- El candado compartido entre las dos congelaciones es de [T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md).
- **Plan y resultado (2026-12-24):**
  1. Primero los tests, en `modulos/bienes/src/consultas.test.ts`: sin congelar da `null`; dentro de la transacción de quien llama ve lo que otra conexión no ve; da la fecha y la referencia guardadas; no mezcla empresas ni líneas; un error de lectura sale como error y no como `null`. Todas las lecturas usan la conexión de `crm_app`. Se comprobó que el test de empresas y líneas falla si a la consulta le falta cualquiera de los dos filtros.
  2. La interfaz `LeerActaDelInventarioInicial` está en `@crm/bienes/contratos` y la función `leerActaDelInventarioInicial` en `@crm/bienes/consultas`.
  3. `SPEC.md` al día y un párrafo nuevo en `docs/arquitectura.md`.
- **Diferencia con el criterio, a propósito:** pide que la lectura la exporte `@crm/bienes/contratos`. El ADR 0009 §2 no deja que `contratos.ts` exporte implementaciones: ahí va solo la interfaz, y la función sale por `@crm/bienes/consultas`, igual que en la red. [T1-440](T1-440-api-prioridad-alta-conectar-el-acta-de-toma-de-posesion-de-la-red.md) tiene que importarla de `@crm/bienes/consultas`, aunque su texto diga `contratos`.
- **La forma encaja sin conversiones** en `LeerActaDeBienes` de la red: el test la asigna a ese tipo y `typecheck` falla si se separan. La referencia se guarda sin los espacios de los bordes, y así se devuelve.
- **Sin hacer acá:** la confirmación del acta en la red sigue respondiendo 503 hasta T1-440, y el candado entre las dos congelaciones es de T1-432.
- **Sin probar:** las dos piezas juntas en la aplicación armada (T1-440). La corrida completa de tests queda para el CI: acá se corrieron los de `modulos/bienes`, y lint, tipos, límites y trazabilidad de todo el repo.
- **Revisión:** la hizo la misma sesión con los criterios de los revisores de código y de seguridad, porque no tenía cómo lanzar subagentes. No es una revisión en contexto limpio. Sin problemas encontrados.
- REQ-BIE-006 ya estaba en `hecho`: no se tocó.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** bienes ofrece una lectura que dice con qué fecha y qué referencia de acta se congeló el inventario inicial de una línea, o que todavía no se congeló. Es la que necesita la red para comprobar que se congela con la misma acta. Todavía no está conectada en la aplicación: eso es de T1-440. No se cambió ningún test que ya existía.
- **Por qué es sensible:** de esta lectura depende con qué acta se congela la red, que no tiene vuelta atrás (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** ¿está bien que la red se compare con la fecha y la referencia que se escribieron al congelar el inventario de bienes, aunque el PDF del acta firmada todavía no esté cargado en bienes?
- **Si está mal:** hoy no afecta a nadie, porque ninguna pantalla ni ruta la usa. Después de conectarla, un dato equivocado frenaría la confirmación del acta de la red o dejaría congelarla con otra acta, y eso último no se puede deshacer desde la aplicación.
