export const meta = {
  name: "construir-etapa",
  description: "Toma las próximas tareas listas del plan raíz, las implementa en paralelo con revisión independiente y las integra a desarrollo",
  whenToUse: "Para avanzar el desarrollo del CRM de trenes de forma automática, tanda por tanda. Args: { max: 4, tandas: 2 }",
  phases: [
    { title: "Elegir", detail: "lee plan/tareas en origin/desarrollo y elige hasta 4 tareas listas de módulos distintos" },
    { title: "Implementar", detail: "un agente por tarea, en su worktree, con TDD y verificación completa" },
    { title: "Revisar", detail: "revisores de código, seguridad y UI del plugin delta4c-dev, en contexto limpio" },
    { title: "Corregir", detail: "el implementador corrige lo grave confirmado" },
    { title: "Integrar", detail: "de a una PR por vez: CI en verde y merge a desarrollo" },
    { title: "Cierre", detail: "si la etapa terminó, abre la PR desarrollo → master para aprobación humana" },
  ],
};

// ---------------------------------------------------------------------------------------------
// Ciclo de construcción (docs/automatizacion.md, ADR 0007). Corre desde la carpeta del repo.
// Ningún agente toca master. Las PR con etiqueta requiere-humano no se integran solas.
// ---------------------------------------------------------------------------------------------

const MAX = Number(args?.max ?? 4);
const TANDAS = Number(args?.tandas ?? 2);
const BASE = "desarrollo";

const TANDA = {
  type: "object",
  properties: {
    tareas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          titulo: { type: "string" },
          modulo: { type: "string" },
          archivo: { type: "string" },
          etapa: { type: "string" },
          requiere_humano: { type: "boolean" },
        },
        required: ["id", "titulo", "modulo", "archivo"],
      },
    },
    etapaActual: { type: "string" },
    etapaCompleta: { type: "boolean" },
    resumen: { type: "string" },
  },
  required: ["tareas", "etapaCompleta", "resumen"],
};

const RESULTADO = {
  type: "object",
  properties: {
    id: { type: "string" },
    estado: { type: "string", enum: ["pr-abierta", "bloqueada", "fallida"] },
    rama: { type: "string" },
    pr: { type: "string", description: "URL de la PR, si se abrió" },
    tocaUI: { type: "boolean" },
    tocaSeguridad: { type: "boolean", description: "auth, permisos, endpoints, SQL, archivos, integraciones o dependencias" },
    verificacion: { type: "string", description: "comandos corridos y su resultado (últimas líneas)" },
    motivo: { type: "string", description: "si está bloqueada o fallida, por qué" },
  },
  required: ["id", "estado", "verificacion"],
};

const HALLAZGOS = {
  type: "object",
  properties: {
    hallazgos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          severidad: { type: "string", enum: ["critica", "alta", "media", "baja"] },
          archivo: { type: "string" },
          linea: { type: "number" },
          problema: { type: "string" },
          evidencia: { type: "string" },
          arreglo: { type: "string" },
        },
        required: ["severidad", "archivo", "problema", "evidencia"],
      },
    },
  },
  required: ["hallazgos"],
};

const INTEGRACION = {
  type: "object",
  properties: {
    id: { type: "string" },
    integrada: { type: "boolean" },
    motivo: { type: "string" },
  },
  required: ["id", "integrada"],
};

const promptImplementar = (t) => `Sos el agente que implementa la tarea ${t.id} («${t.titulo}») del CRM ferroviario, en modo autónomo: nadie va a responder preguntas, así que la especificación es el archivo de la tarea y no hay aprobaciones intermedias.

Estás en un git worktree propio. Pasos:

1. \`git fetch origin\` y \`git switch -c tarea/${t.id} origin/${BASE}\`. Después \`pnpm install\` y \`pnpm infra\` (Docker ya corre en la máquina; si la base ya está levantada, seguí).
2. Leé ${t.archivo}, los requisitos que nombra en plan/requisitos/, los ADR que cita y docs/arquitectura.md. El alcance es SOLO el módulo \`${t.modulo}\`: si necesitás algo de otro módulo, anotalo en Notas de la tarea y no lo hagas.
3. Seguí la skill delta4c-dev:feature (invocala con la herramienta Skill) en su variante autónoma: el archivo de la tarea es la spec y el plan lo escribís vos en las Notas. Usá delta4c-dev:api si hay endpoints, datos o integraciones. Si hay pantallas, invocá la skill impeccable para diseñarlas y pulirlas, junto con delta4c-dev:ui, y cubrí el journey con Playwright (delta4c-dev:e2e) a 375 y 1280 px.
4. TDD: primero los tests de cada criterio de aceptación, nombrando el requisito en el título (\`it("REQ-XXX-NNN: …")\`); después el código mínimo; después refactor. Tests de integración contra la base real, nunca mocks de la base.
5. Si para seguir hace falta una decisión de arquitectura nueva (tecnología, patrón, cambio de esquema compartido), no la tomes: escribí un ADR con estado "Propuesta" en docs/adr/, poné la tarea en \`estado: bloqueada\` con el motivo en Notas y saltá al paso 8.
6. Verificá: \`pnpm verificar\` completo en verde, y \`pnpm --filter @crm/web e2e\` si tocaste apps/web o pantallas de un módulo. Si algo falla, arreglá la causa; nunca aflojes, saltees ni borres un test. Si después de 3 intentos sigue fallando, poné la tarea en \`bloqueada\` con el error en Notas y saltá al paso 8.
7. Al quedar en verde: en ${t.archivo} poné \`estado: hecha\` y anotá en Notas qué se hizo y las decisiones menores; en plan/requisitos/ pasá a \`Estado: hecho\` solo los requisitos que ahora tienen test. Si agregaste un patrón nuevo (primer uso de algo), sumá el archivo ejemplo a la sección «Estructura de carpetas» de docs/arquitectura.md.
8. Commits chicos en español que expliquen el porqué (terminá cada mensaje con la línea "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"). \`git push -u origin tarea/${t.id}\`. Abrí la PR contra ${BASE} con \`gh pr create --base ${BASE}\`: título "${t.id}: ${t.titulo}", descripción en español con qué cambia y por qué, requisitos cubiertos, evidencia de verificación (comandos y resultado) y cómo probarlo, terminando con "🤖 Generated with [Claude Code](https://claude.com/claude-code)".${t.requiere_humano ? " Esta tarea requiere aprobación humana: agregá la etiqueta requiere-humano (`gh pr edit --add-label requiere-humano`, creala si no existe)." : ""} Si la tarea quedó bloqueada, la PR lleva solo el archivo de la tarea y el ADR propuesto, con el título "${t.id}: bloqueada".

Nunca hagas push a master ni a ${BASE}, ni push forzado, ni uses --no-verify. Devolvé el resultado con el esquema pedido.`;

const promptRevisar = (r, enfoque) => `Revisá la rama ${r.rama} del repo contra ${BASE}: corré \`git fetch origin\` y mirá \`git diff origin/${BASE}...origin/${r.rama}\`. La spec es el archivo de la tarea ${r.id} en plan/tareas/ (en esa rama: \`git show origin/${r.rama}:<ruta>\`) y las reglas son CLAUDE.md y docs/arquitectura.md. Enfoque: ${enfoque}. No edites nada. Reportá solo problemas reales de correctitud, requisitos${enfoque.includes("seguridad") ? ", seguridad" : ""}${enfoque.includes("UI") ? ", accesibilidad o estados de interfaz" : ""}, cada uno con archivo, línea y evidencia concreta del código. Si no hay problemas, devolvé la lista vacía.`;

const promptValidar = (r, h) => `Confirmá o refutá este hallazgo sobre la rama ${r.rama} (diff: \`git fetch origin && git diff origin/${BASE}...origin/${r.rama}\`), con evidencia del código. No edites nada.

Hallazgo [${h.severidad}] ${h.archivo}:${h.linea ?? "?"} — ${h.problema}
Evidencia del revisor: ${h.evidencia}

Devolvé la lista con el hallazgo si lo CONFIRMÁS (podés ajustar severidad y evidencia) o la lista vacía si lo REFUTÁS. Ante la duda, bajalo a severidad media.`;

const promptCorregir = (r, graves) => `Sos el agente que implementó la tarea ${r.id}. Estás en un worktree propio: \`git fetch origin\` y \`git switch ${r.rama}\` (rastreando origin/${r.rama}), \`pnpm install\` y \`pnpm infra\`.

La revisión independiente confirmó estos problemas:
${graves.map((h, i) => `${i + 1}. [${h.severidad}] ${h.archivo}:${h.linea ?? "?"} — ${h.problema}. Evidencia: ${h.evidencia}.${h.arreglo ? ` Arreglo sugerido: ${h.arreglo}` : ""}`).join("\n")}

Corregí cada uno (con un test que lo reproduzca primero cuando sea un bug), volvé a correr \`pnpm verificar\` (y los e2e si tocaste pantallas) hasta verde sin aflojar tests, commiteá en español con "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" y hacé \`git push\`. Si uno no se puede corregir dentro del alcance del módulo, dejalo explicado en un comentario de la PR (\`gh pr comment\`) y agregá la etiqueta requiere-humano. Devolvé el resultado con el esquema pedido.`;

const promptIntegrar = (r) => `Integrá la PR de la tarea ${r.id} (${r.pr ?? `rama ${r.rama}`}) a ${BASE}, sin tocar master.

1. \`gh pr view\` sobre la PR: si tiene la etiqueta requiere-humano, NO la integres; devolvé integrada=false con motivo "requiere aprobación humana".
2. Si GitHub marca conflictos con ${BASE}: en un worktree temporal (\`git worktree add\` en una carpeta fuera del repo), \`git switch ${r.rama}\`, \`git merge origin/${BASE}\`; si el conflicto es solo pnpm-lock.yaml, tomá el de ${BASE} y corré \`pnpm install\`; con conflictos en plan/ o docs/ conservá ambos cambios; si hay conflictos de código, resolvelos solo si es evidente, si no devolvé integrada=false con el detalle. Corré \`pnpm verificar\`, commiteá el merge y \`git push\` (nunca forzado). Borrá el worktree temporal.
3. Esperá el CI: \`gh pr checks --watch --fail-fast\`. Si falla, devolvé integrada=false con el check que falló y las últimas líneas del log (\`gh run view --log-failed\`).
4. Con CI en verde: \`gh pr merge --squash --delete-branch\`. Devolvé integrada=true.`;

const integracionEnSerie = (() => {
  let cadena = Promise.resolve();
  return (fn) => {
    const siguiente = cadena.then(fn, fn);
    cadena = siguiente.catch(() => undefined);
    return siguiente;
  };
})();

const resumenFinal = [];

for (let n = 1; n <= TANDAS; n++) {
  phase("Elegir");
  const tanda = await agent(
    `En un worktree propio: \`git fetch origin\`, \`git checkout --detach origin/${BASE}\` y corré \`node herramientas/tareas.mjs --tanda ${MAX} --json\` (no hace falta pnpm install). Devolvé esas tareas tal cual (id, titulo, modulo, archivo, etapa, requiere_humano). Además corré \`node herramientas/tareas.mjs\` y decí en etapaActual la etapa más baja con tareas no hechas, y en etapaCompleta si todas las tareas de esa etapa están en "hecha". No edites nada.`,
    { label: `elegir tanda ${n}`, phase: "Elegir", schema: TANDA, isolation: "worktree", effort: "low" },
  );
  if (!tanda) {
    log("No se pudo leer el backlog; corto acá.");
    break;
  }
  log(`Tanda ${n}: ${tanda.tareas.map((t) => t.id).join(", ") || "sin tareas listas"}. ${tanda.resumen}`);

  if (tanda.tareas.length === 0) {
    if (tanda.etapaCompleta) {
      phase("Cierre");
      const cierre = await agent(
        `La etapa ${tanda.etapaActual} del plan raíz está completa en ${BASE}. Si no existe ya una PR abierta de ${BASE} a master, abrila con \`gh pr create --base master --head ${BASE}\`, título "Cierre de la etapa ${tanda.etapaActual}", con: lo construido (tareas y requisitos hechos), cómo levantar la demo, riesgos y lo que queda pendiente, y la etiqueta requiere-humano. Si ya existe, agregale un comentario con el resumen actualizado. NO la integres. Devolvé la URL.`,
        { label: "PR de cierre de etapa", phase: "Cierre" },
      );
      resumenFinal.push(`Etapa ${tanda.etapaActual} completa: ${cierre}`);
    } else {
      resumenFinal.push(`Sin tareas listas en la tanda ${n}: ${tanda.resumen}`);
    }
    break;
  }

  const resultados = await pipeline(
    tanda.tareas,
    (t) =>
      agent(promptImplementar(t), {
        label: `implementar ${t.id}`,
        phase: "Implementar",
        schema: RESULTADO,
        isolation: "worktree",
      }),
    async (r, t) => {
      if (!r || r.estado !== "pr-abierta" || !r.rama) return r;
      const enfoques = [["delta4c-dev:revisor-codigo", "correctitud y requisitos contra la spec"]];
      if (r.tocaSeguridad) enfoques.push(["delta4c-dev:revisor-seguridad", "seguridad: autorización por recurso, fuga entre empresas, inyección, secretos, dependencias"]);
      if (r.tocaUI) enfoques.push(["delta4c-dev:revisor-ui", "UI: estados, accesibilidad WCAG 2.2 AA, tokens del design system, responsive"]);
      const informes = await parallel(
        enfoques.map(([tipo, enfoque]) => () =>
          agent(promptRevisar(r, enfoque), { label: `revisar ${t.id} · ${tipo.split(":")[1]}`, phase: "Revisar", schema: HALLAZGOS, agentType: tipo }),
        ),
      );
      const candidatos = informes.filter(Boolean).flatMap((i) => i.hallazgos).filter((h) => h.severidad === "critica" || h.severidad === "alta");
      const validados = await parallel(
        candidatos.map((h) => () =>
          agent(promptValidar(r, h), { label: `validar ${t.id} · ${h.archivo}`, phase: "Revisar", schema: HALLAZGOS, agentType: "delta4c-dev:revisor-codigo" }),
        ),
      );
      const graves = validados.filter(Boolean).flatMap((v) => v.hallazgos).filter((h) => h.severidad === "critica" || h.severidad === "alta");
      if (graves.length === 0) return r;
      log(`${t.id}: ${graves.length} problema(s) grave(s) confirmados; vuelve al implementador.`);
      const corregido = await agent(promptCorregir(r, graves), {
        label: `corregir ${t.id}`,
        phase: "Corregir",
        schema: RESULTADO,
        isolation: "worktree",
      });
      return corregido ? { ...r, ...corregido, rama: r.rama, pr: r.pr } : r;
    },
    (r, t) => {
      if (!r || r.estado === "fallida" || !r.rama) return { id: t.id, integrada: false, motivo: r?.motivo ?? "el agente no devolvió resultado" };
      return integracionEnSerie(() =>
        agent(promptIntegrar(r), { label: `integrar ${t.id}`, phase: "Integrar", schema: INTEGRACION }),
      ).then((i) => ({ ...(i ?? { id: t.id, integrada: false, motivo: "sin respuesta del integrador" }), estado: r.estado, pr: r.pr }));
    },
  );

  for (const [i, t] of tanda.tareas.entries()) {
    const r = resultados[i];
    resumenFinal.push(
      `${t.id} ${t.titulo}: ${r ? (r.integrada ? (r.estado === "bloqueada" ? "bloqueada (PR del bloqueo integrada)" : "integrada") : `sin integrar — ${r.motivo ?? ""}`) : "falló"}${r?.pr ? ` · ${r.pr}` : ""}`,
    );
  }
  const integradas = resultados.filter((r) => r?.integrada).length;
  log(`Tanda ${n}: ${integradas}/${tanda.tareas.length} integradas.`);
  if (integradas === 0) {
    resumenFinal.push("Ninguna tarea de la tanda se integró: corto para que una persona revise.");
    break;
  }
}

return resumenFinal.join("\n");
