import { User } from "oidc-client-ts";
import { describe, expect, it, vi } from "vitest";
import { type GestorOidc, Sesion } from "./sesion.ts";

function token(claims: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256" })}.${b64(claims)}.firma`;
}

const ahora = () => Math.floor(Date.now() / 1000);

/** 32 bytes aleatorios en base64url. */
const NONCE = expect.stringMatching(/^[A-Za-z0-9_-]{43}$/);

function usuarioOidc(
  opciones: { sub?: string; vence?: number; state?: unknown; acceso?: string; idToken?: string } = {},
) {
  const sub = opciones.sub ?? "u-concesionario";
  return new User({
    access_token:
      opciones.acceso ??
      token({ sub, name: "Centro de Control", empresa: "concesionaria", realm_access: { roles: ["concesionario"] } }),
    ...(opciones.idToken ? { id_token: opciones.idToken } : {}),
    token_type: "Bearer",
    refresh_token: "refresco",
    profile: { sub, iss: "http://emisor", aud: "crm-web", exp: 0, iat: 0 },
    expires_at: opciones.vence ?? ahora() + 300,
    userState: opciones.state,
  });
}

/** Un gestor OIDC de prueba con la forma de UserManager: guarda el usuario y dispara sus eventos a mano. */
function gestorFalso(inicial: User | null = null) {
  let guardado = inicial;
  const oyentes = {
    cargado: [] as ((u: User) => void)[],
    descargado: [] as (() => void)[],
    vencido: [] as (() => void)[],
  };
  const gestor = {
    getUser: vi.fn(async () => guardado),
    signinRedirect: vi.fn(async () => {}),
    signinRedirectCallback: vi.fn(async () => {
      guardado = usuarioOidc({ state: { volver: "/modulos/sucesos?ramal=C3" } });
      return guardado;
    }),
    signinSilent: vi.fn(async (): Promise<User | null> => {
      throw new Error("invalid_grant");
    }),
    signoutRedirect: vi.fn(async () => {}),
    removeUser: vi.fn(async () => {
      guardado = null;
      for (const f of oyentes.descargado) f();
    }),
    events: {
      addUserLoaded: (f: (u: User) => void) => oyentes.cargado.push(f),
      addUserUnloaded: (f: () => void) => oyentes.descargado.push(f),
      addAccessTokenExpired: (f: () => void) => oyentes.vencido.push(f),
    },
  };
  return {
    gestor: gestor as unknown as GestorOidc & typeof gestor,
    vencer: async () => {
      for (const f of oyentes.vencido) await f();
    },
  };
}

describe("sesión OIDC de la web", () => {
  it("arranca con el usuario guardado y expone su token de acceso", async () => {
    const guardado = usuarioOidc();
    const { gestor } = gestorFalso(guardado);
    const sesion = await Sesion.crear(gestor);
    expect(sesion.usuario()).toMatchObject({ nombre: "Centro de Control", roles: ["concesionario"] });
    expect(sesion.tokenDeAcceso()).toBe(guardado.access_token);
    // La misma referencia mientras no cambie: la lee useSyncExternalStore.
    expect(sesion.usuario()).toBe(sesion.usuario());
  });

  it("ingresar manda a Keycloak con PKCE y guarda en el estado solo una ruta interna para volver", async () => {
    const { gestor } = gestorFalso();
    const sesion = await Sesion.crear(gestor);
    await sesion.ingresar("/modulos/sucesos");
    await sesion.ingresar("https://otro.example");
    // Cada ida lleva su nonce (ver el test del nonce); el estado, solo la ruta interna.
    expect(gestor.signinRedirect).toHaveBeenNthCalledWith(1, { state: { volver: "/modulos/sucesos" }, nonce: NONCE });
    expect(gestor.signinRedirect).toHaveBeenNthCalledWith(2, { state: { volver: "/" }, nonce: NONCE });
  });

  it("ingresar pide a Keycloak un nonce aleatorio y distinto en cada ida (oidc-client-ts lo compara con el del ID token)", async () => {
    const { gestor } = gestorFalso();
    const sesion = await Sesion.crear(gestor);
    await sesion.ingresar("/");
    await sesion.ingresar("/");
    const nonces = gestor.signinRedirect.mock.calls.map((llamada) => (llamada as unknown[])[0]) as { nonce: string }[];
    expect(nonces[0]?.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(nonces[1]?.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(nonces[0]?.nonce).not.toBe(nonces[1]?.nonce);
  });

  it("completar el ingreso devuelve la ruta guardada y avisa el cambio, una sola vez aunque se llame dos", async () => {
    const { gestor } = gestorFalso();
    const sesion = await Sesion.crear(gestor);
    const cambios = vi.fn();
    sesion.suscribir(cambios);
    const [a, b] = await Promise.all([
      sesion.completarIngreso("http://web/acceso/retorno?code=c&state=s"),
      sesion.completarIngreso("http://web/acceso/retorno?code=c&state=s"),
    ]);
    expect([a, b]).toEqual(["/modulos/sucesos?ramal=C3", "/modulos/sucesos?ramal=C3"]);
    expect(gestor.signinRedirectCallback).toHaveBeenCalledTimes(1);
    expect(sesion.usuario()?.nombre).toBe("Centro de Control");
    expect(cambios).toHaveBeenCalledWith("cambio");
  });

  it("sesión vencida: si el token vence y no se puede renovar, borra el usuario y avisa «vencida»", async () => {
    const { gestor, vencer } = gestorFalso(usuarioOidc());
    const sesion = await Sesion.crear(gestor);
    const eventos = vi.fn();
    sesion.suscribir(eventos);
    await vencer();
    expect(gestor.signinSilent).toHaveBeenCalledTimes(1);
    expect(gestor.removeUser).toHaveBeenCalledTimes(1);
    expect(sesion.usuario()).toBeNull();
    expect(sesion.tokenDeAcceso()).toBeNull();
    expect(eventos).toHaveBeenCalledWith("vencida");
  });

  it("si el token vence pero el refresco anda, la sesión sigue con el token nuevo", async () => {
    const { gestor, vencer } = gestorFalso(usuarioOidc());
    const renovado = usuarioOidc({
      acceso: token({ sub: "u-concesionario", realm_access: { roles: ["concesionario"] } }),
    });
    gestor.signinSilent.mockResolvedValue(renovado);
    const sesion = await Sesion.crear(gestor);
    const eventos = vi.fn();
    sesion.suscribir(eventos);
    await vencer();
    expect(sesion.tokenDeAcceso()).toBe(renovado.access_token);
    expect(eventos).not.toHaveBeenCalledWith("vencida");
  });

  it("varias renovaciones a la vez comparten un solo pedido a Keycloak", async () => {
    const { gestor } = gestorFalso(usuarioOidc());
    gestor.signinSilent.mockResolvedValue(usuarioOidc());
    const sesion = await Sesion.crear(gestor);
    expect(await Promise.all([sesion.renovar(), sesion.renovar(), sesion.renovar()])).toEqual([true, true, true]);
    expect(gestor.signinSilent).toHaveBeenCalledTimes(1);
  });

  it("al arrancar con un token vencido intenta renovarlo; si no puede, queda sin sesión y recuerda que venció", async () => {
    const { gestor } = gestorFalso(usuarioOidc({ vence: ahora() - 10 }));
    const sesion = await Sesion.crear(gestor);
    expect(gestor.signinSilent).toHaveBeenCalledTimes(1);
    expect(sesion.usuario()).toBeNull();
    expect(sesion.tomarMotivo()).toBe("vencida");
    expect(sesion.tomarMotivo()).toBeUndefined();
  });

  it("salir cierra la sesión en Keycloak; si Keycloak no responde, la cierra igual en este navegador", async () => {
    const { gestor } = gestorFalso(usuarioOidc());
    const sesion = await Sesion.crear(gestor);
    expect(await sesion.salir()).toBe("redirigiendo");
    gestor.signoutRedirect.mockRejectedValueOnce(new Error("sin red"));
    expect(await sesion.salir()).toBe("local");
    expect(gestor.removeUser).toHaveBeenCalled();
    expect(sesion.usuario()).toBeNull();
  });
  it("REQ-PLA-006: si Keycloak no responde al salir, queda solo el cierre local y el reintento manda el ID token como pista", async () => {
    const { gestor } = gestorFalso(usuarioOidc({ idToken: "id-token-de-la-sesion" }));
    const sesion = await Sesion.crear(gestor);
    gestor.signoutRedirect.mockRejectedValueOnce(new Error("sin red"));
    expect(await sesion.salir()).toBe("local");
    expect(sesion.usuario()).toBeNull();
    expect(sesion.tokenDeAcceso()).toBeNull();
    // Reintento sin sesión local: el acceso único reconoce la sesión por la pista y la cierra sin preguntar.
    gestor.signoutRedirect.mockRejectedValueOnce(new Error("sigue sin red"));
    expect(await sesion.salir()).toBe("local");
    expect(await sesion.salir()).toBe("redirigiendo");
    expect(gestor.signoutRedirect).toHaveBeenNthCalledWith(1, { id_token_hint: "id-token-de-la-sesion" });
    expect(gestor.signoutRedirect).toHaveBeenNthCalledWith(2, { id_token_hint: "id-token-de-la-sesion" });
    expect(gestor.signoutRedirect).toHaveBeenNthCalledWith(3, { id_token_hint: "id-token-de-la-sesion" });
  });

  it("salir sin ID token ni pista va a Keycloak sin id_token_hint", async () => {
    const { gestor } = gestorFalso(usuarioOidc());
    const sesion = await Sesion.crear(gestor);
    expect(await sesion.salir()).toBe("redirigiendo");
    expect(gestor.signoutRedirect).toHaveBeenCalledWith({});
  });

  it("REQ-PLA-006: expone el alcance del token (líneas y ramales) y sin sesión no queda ninguno", async () => {
    const subcontratista = usuarioOidc({
      acceso: token({
        sub: "u-sub",
        empresa: "via-norte",
        lineas: ["belgrano"],
        ramales: ["C3"],
        realm_access: { roles: ["subcontratista"] },
      }),
    });
    const { gestor } = gestorFalso(subcontratista);
    const sesion = await Sesion.crear(gestor);
    expect(sesion.alcancePermitido()).toEqual({ lineas: ["belgrano"], ramales: ["C3"] });
    // La misma referencia mientras no cambie el token: la lee useSyncExternalStore.
    expect(sesion.alcancePermitido()).toBe(sesion.alcancePermitido());
    gestor.signoutRedirect.mockRejectedValueOnce(new Error("sin red"));
    await sesion.salir();
    expect(sesion.alcancePermitido()).toEqual({ lineas: [], ramales: [] });
  });
});
