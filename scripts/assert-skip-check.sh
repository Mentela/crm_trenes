#!/usr/bin/env bash
# Pre-commit (metodo/02 del kit, "Compuertas de CI"): rechaza un commit que en los tests en stage agrega un skip,
# un only, un fixme o un fail, comenta un test, baja la cantidad de asserts o cambia asserts por otros más débiles
# (research/front-testeable-y-operable-por-agentes.md, D8). Si es a propósito: PERMITIR_TESTS="motivo" git commit …
set -euo pipefail
[ -n "${PERMITIR_TESTS:-}" ] && { echo "assert-skip-check: permitido por PERMITIR_TESTS=$PERMITIR_TESTS"; exit 0; }
# ACMRD: también renombres, copias y borrados (borrar un test baja los asserts y falla abajo). Con --no-renames
# un test movido es borrado + alta y pide PERMITIR_TESTS: mover tests lo decide una persona.
# Los grep -q leen el diff con here-string (<<<) y no con un pipe: con pipefail, el SIGPIPE de echo los hacía
# fallar en silencio con diffs grandes.
archivos=$(git diff --cached --name-only --no-renames --diff-filter=ACMRD | grep -E '\.(test|spec)\.(ts|tsx|mts|js|mjs)$' || true)
[ -z "$archivos" ] && exit 0
# Al cerrar un merge, el índice trae contra HEAD todo lo que cambió el otro lado, que ya pasó por su propio control.
# Un archivo que quedó igual al de un padre no lo cambió la resolución: no se mira. (Igual a HEAD no sale en el diff.)
padres=$(cat "$(git rev-parse --git-path MERGE_HEAD)" 2>/dev/null || true)
igual_a_un_padre() {
  local padre base en_indice en_padre
  en_indice=$(git rev-parse -q --verify ":0:$1" 2>/dev/null || true)
  for padre in $padres; do
    en_padre=$(git rev-parse -q --verify "$padre:$1" 2>/dev/null || true)
    [ "$en_indice" = "$en_padre" ] || continue
    [ -n "$en_indice" ] && return 0
    # No está en ninguno de los dos: lo borró el otro lado solo si estaba en la base. Si no, lo borra la resolución.
    base=$(git merge-base HEAD "$padre" || true)
    [ -n "$base" ] && git cat-file -e "$base:$1" 2>/dev/null && return 0
  done
  return 1
}
fallas=0
for f in $archivos; do
  igual_a_un_padre "$f" && continue
  diff=$(git diff --cached --no-renames -U0 -- "$f")
  modo='(\.(serial|parallel|concurrent|sequential))?'
  if grep -Eq "^\+.*\b(it|test|describe)$modo\.(skip|only|todo|fixme|skipIf|runIf)\(|^\+.*\b(xit|xdescribe|fit)\(|^\+.*\{\s*skip:\s*true" <<<"$diff"; then
    echo "assert-skip-check: $f agrega skip/only/fixme; esperado: ningún test salteado. Corregí el código o explicá con PERMITIR_TESTS=\"motivo\"." >&2; fallas=1
  fi
  # test.fail (Playwright) y test.fails (Vitest) invierten el resultado: pasan cuando el código falla
  if grep -Eq "^\+.*\b(it|test)$modo\.fails?\(" <<<"$diff"; then
    echo "assert-skip-check: $f agrega test.fail; esperado: ningún test que pase cuando falla. Corregí el código o explicá con PERMITIR_TESTS=\"motivo\"." >&2; fallas=1
  fi
  # el healer de Playwright puede cambiar toHaveText('X') por toBeVisible(): misma cantidad de expect, menos verificación
  debiles='\.(toBeVisible|toBeTruthy|toBeDefined|toBeAttached)\('
  debiles_sacados=$(echo "$diff" | grep -Ec "^-.*$debiles" || true)
  debiles_puestos=$(echo "$diff" | grep -Ec "^\+.*$debiles" || true)
  fuertes_sacados=$(echo "$diff" | grep -E '^-.*\b(expect|assert)[.(]' | grep -Evc "$debiles" || true)
  if [ "$debiles_puestos" -gt "$debiles_sacados" ] && [ "$fuertes_sacados" -gt 0 ]; then
    echo "assert-skip-check: $f cambia asserts de valor por asserts de presencia ($fuertes_sacados sacados, $debiles_puestos de presencia puestos); esperado: verificar el valor. Si es a propósito, PERMITIR_TESTS=\"motivo\"." >&2; fallas=1
  fi
  if grep -Eq '^\+.*\.not\.to' <<<"$diff"; then
    echo "assert-skip-check: aviso, $f agrega asserts negados; pasan también cuando el locator no encuentra nada." >&2
  fi
  if grep -Eq '^\+\s*//\s*(it|test|describe)\(' <<<"$diff"; then
    echo "assert-skip-check: $f comenta un test; esperado: borrarlo con motivo o arreglarlo." >&2; fallas=1
  fi
  sacados=$(echo "$diff" | grep -Ec '^-.*\b(expect|assert)[.(]' || true)
  puestos=$(echo "$diff" | grep -Ec '^\+.*\b(expect|assert)[.(]' || true)
  if [ "$sacados" -gt "$puestos" ]; then
    echo "assert-skip-check: $f baja los asserts ($sacados sacados, $puestos puestos); esperado: no menos. Si es a propósito, PERMITIR_TESTS=\"motivo\"." >&2; fallas=1
  fi
done
exit $fallas
