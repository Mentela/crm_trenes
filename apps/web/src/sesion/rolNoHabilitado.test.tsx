// @vitest-environment jsdom
import { CODIGO_ROL_RESERVADO_NO_HABILITADO, ProveedorSesion, type UsuarioWeb } from "@crm/ui";
import { crearClienteHttp } from "@crm/ui/sesion";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AvisoDeRolNoHabilitado, TEXTO_DE_ROL_NO_HABILITADO } from "./AvisoDeRolNoHabilitado.tsx";
import { sesionDelCliente } from "./cliente.ts";
import { olvidarRolNoHabilitado, rolNoHabilitadoVigente } from "./rolNoHabilitado.ts";

// T1-109: la web distingue el 403 `rol-reservado-no-habilitado` (contrato en plataforma/ui/SPEC.md, T1-113) del 401.
// Con un rol reservado mal asignado la sesión es válida: se muestra un aviso propio y no se reinicia la sesión.

const ORIGEN = "https://crm.example/";

const concesionario: UsuarioWeb = {
  id: "u-1",
  nombre: "Ana Pérez",
  empresa: "Concesionaria",
  roles: ["concesionario"],
};

/** Una sesión de la web con lo que usa el cliente HTTP y la vista de quién está adentro. */
function sesionDePrueba(usuario: UsuarioWeb | null = concesionario) {
  const oyentes = new Set<() => void>();
  const estado = { usuario };
  return {
    tokenDeAcceso: () => "token-1",
    renovar: vi.fn(async () => true),
    vencer: vi.fn(async () => {}),
    usuario: () => estado.usuario,
    alcancePermitido: () => ({ lineas: [], ramales: [] }),
    suscribir: (oyente: () => void) => {
      oyentes.add(oyente);
      return () => oyentes.delete(oyente);
    },
    cambiarA(nuevo: UsuarioWeb | null) {
      estado.usuario = nuevo;
      for (const oyente of oyentes) oyente();
    },
  };
}

const problema = (estado: number, cuerpo: Record<string, unknown>) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/problem+json" } });

const rolNoHabilitado = () =>
  problema(403, { title: "Rol reservado no habilitado", status: 403, codigo: CODIGO_ROL_RESERVADO_NO_HABILITADO });

function montar(sesion: ReturnType<typeof sesionDePrueba>, respuesta: () => Response) {
  const traer = vi.fn(async () => respuesta());
  const pedir = crearClienteHttp({ ...sesionDelCliente(sesion), fetch: traer as typeof fetch, origen: ORIGEN });
  render(
    <ProveedorSesion sesion={sesion as never}>
      <AvisoDeRolNoHabilitado />
    </ProveedorSesion>,
  );
  return { pedir, traer };
}

afterEach(() => {
  cleanup();
  olvidarRolNoHabilitado();
});

describe("aviso de rol reservado no habilitado", () => {
  it("ante el 403 rol-reservado-no-habilitado muestra el aviso propio y no reinicia la sesión", async () => {
    const sesion = sesionDePrueba();
    const { pedir } = montar(sesion, rolNoHabilitado);
    expect(screen.queryByRole("alert")).toBeNull();

    const respuesta = await act(() => pedir("/api/sucesos"));

    expect(respuesta.status).toBe(403);
    const aviso = screen.getByRole("alert");
    expect(aviso.textContent).toContain(TEXTO_DE_ROL_NO_HABILITADO);
    expect(TEXTO_DE_ROL_NO_HABILITADO).toBe(
      "Tu usuario tiene un rol que no corresponde a tu empresa: pedí que revisen tu asignación de roles",
    );
    expect(aviso.textContent).not.toContain("Tu sesión venció");
    // La sesión sigue: no se da por vencida ni se renueva el token.
    expect(sesion.vencer).not.toHaveBeenCalled();
    expect(sesion.renovar).not.toHaveBeenCalled();
  });

  it("un 403 con otro código no muestra el aviso ni toca la sesión", async () => {
    const sesion = sesionDePrueba();
    const { pedir } = montar(sesion, () => problema(403, { title: "Prohibido", codigo: "sin-permiso" }));

    await act(() => pedir("/api/sucesos"));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(sesion.vencer).not.toHaveBeenCalled();
  });

  it("un 401 sin renovación posible sigue siendo una sesión vencida, sin el aviso de roles", async () => {
    const sesion = sesionDePrueba();
    sesion.renovar.mockResolvedValue(false);
    const { pedir } = montar(sesion, () => problema(401, { title: "No autenticado" }));

    await act(() => pedir("/api/sucesos"));

    expect(sesion.vencer).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("se va cuando cambian los roles de quien está adentro o sale la sesión, y no lo ve otro usuario", async () => {
    const sesion = sesionDePrueba();
    const { pedir } = montar(sesion, rolNoHabilitado);
    await act(() => pedir("/api/sucesos"));
    expect(screen.getByRole("alert")).toBeTruthy();

    // Corrigieron la asignación y el token renovado trae otros roles: el aviso ya no corresponde.
    act(() => sesion.cambiarA({ ...concesionario, roles: ["operador"] }));
    expect(screen.queryByRole("alert")).toBeNull();

    // Con la asignación mal otra vez, el próximo 403 lo vuelve a mostrar.
    act(() => sesion.cambiarA(concesionario));
    await act(() => pedir("/api/sucesos"));
    expect(screen.getByRole("alert")).toBeTruthy();

    act(() => sesion.cambiarA(null));
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => sesion.cambiarA({ ...concesionario, id: "u-2" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("vigencia del aviso (lógica pura)", () => {
  it("rige solo para el mismo usuario con los mismos roles con los que se avisó", () => {
    const marca = { usuario: "u-1", roles: "concesionario@Concesionaria" };
    expect(rolNoHabilitadoVigente(marca, concesionario)).toBe(true);
    expect(rolNoHabilitadoVigente(null, concesionario)).toBe(false);
    expect(rolNoHabilitadoVigente(marca, null)).toBe(false);
    expect(rolNoHabilitadoVigente(marca, { ...concesionario, id: "u-2" })).toBe(false);
    expect(rolNoHabilitadoVigente(marca, { ...concesionario, roles: ["concesionario", "operador"] })).toBe(false);
    // También se corrige del lado de la empresa del usuario.
    expect(rolNoHabilitadoVigente(marca, { ...concesionario, empresa: "Otra" })).toBe(false);
  });
});
