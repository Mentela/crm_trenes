import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page, Route } from "@playwright/test";

// Keycloak de prueba para los e2e: atiende el realm `crm` dentro del navegador de Playwright (page.route), con los
// usuarios de ejemplo del realm de desarrollo (plataforma/identidad/keycloak/realm-crm.json). Así el journey de
// acceso corre igual en CI, donde no hay Keycloak, y comprueba lo que importa del lado de la web: authorization code
// con PKCE S256, refresco, cierre de sesión y el token que se adjunta a la API. Los tokens no llevan una firma
// válida: la web no verifica firmas (lo hace la API con @crm/identidad).

export const EMISOR = "http://localhost:8080/realms/crm";
export const CLIENTE = "crm-web";

type UsuarioDelRealm = {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  attributes: Record<string, string[]>;
  credentials: { value: string }[];
  realmRoles: string[];
};

const realm = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, "../../../plataforma/identidad/keycloak/realm-crm.json"), "utf8"),
) as { users: UsuarioDelRealm[] };

/**
 * Usuarios que el realm de desarrollo no trae y los e2e necesitan. El realm no le asigna a nadie el rol reservado
 * `datos_reservados` (lo asigna solo el administrador, a pedido escrito, a un usuario del concesionario y junto al rol
 * `concesionario`; Ley 25.326): este es ese usuario, el concesionario con el rol, con su propio id. Así el usuario
 * `concesionario` queda como el que no lo tiene (T1-214; REQ-SUC-024).
 */
const USUARIOS_SOLO_DE_PRUEBA: UsuarioDelRealm[] = realm.users
  .filter((u) => u.username === "concesionario")
  .flatMap((u) => [
    {
      ...u,
      id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7e01",
      username: "proteccion-de-datos",
      firstName: "Protección de",
      lastName: "Datos",
      realmRoles: [...u.realmRoles, "datos_reservados"],
    },
    // Quien opera el sistema: el concesionario con el rol reservado `administracion` (ADR 0024, punto 7; T1-572).
    {
      ...u,
      id: "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7e02",
      username: "operacion-del-sistema",
      firstName: "Operación del",
      lastName: "Sistema",
      realmRoles: [...u.realmRoles, "administracion"],
    },
  ]);

const usuarios = [...realm.users, ...USUARIOS_SOLO_DE_PRUEBA];

export type NombreDeUsuario =
  | "concesionario"
  | "subcontratista"
  | "operador"
  | "cnrt"
  | "jefe-up-belgrano"
  | "jefe-via-belgrano"
  | "proteccion-de-datos"
  | "operacion-del-sistema";

export function usuarioDelRealm(nombre: NombreDeUsuario): UsuarioDelRealm {
  const usuario = usuarios.find((u) => u.username === nombre);
  if (!usuario) throw new Error(`El realm no tiene el usuario ${nombre}`);
  return usuario;
}

/** La contraseña de desarrollo del usuario de ejemplo, tal como la exporta el realm. */
export const claveDe = (nombre: NombreDeUsuario) => usuarioDelRealm(nombre).credentials[0]?.value ?? "";

const base64url = (texto: string | Buffer) => Buffer.from(texto).toString("base64url");
const jwt = (claims: Record<string, unknown>) =>
  `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "e2e" }))}.${base64url(JSON.stringify(claims))}.firma-e2e`;

const ahora = () => Math.floor(Date.now() / 1000);

/** Access e ID token como los arma el realm (audience crm-api, atributos de alcance y roles de realm). */
export function tokensDe(
  nombre: NombreDeUsuario,
  opciones: { duracion?: number; nonce?: string; emitido?: number } = {},
) {
  const u = usuarioDelRealm(nombre);
  const iat = opciones.emitido ?? ahora();
  const exp = iat + (opciones.duracion ?? 300);
  const comunes = { iss: EMISOR, sub: u.id, azp: CLIENTE, iat, exp, auth_time: iat, sid: `sesion-${u.username}` };
  const nombreCompleto = `${u.firstName} ${u.lastName}`;
  const access_token = jwt({
    ...comunes,
    typ: "Bearer",
    aud: ["crm-api"],
    name: nombreCompleto,
    preferred_username: u.username,
    empresa: u.attributes.empresa?.[0],
    empresas: u.attributes.empresas,
    lineas: u.attributes.lineas,
    ramales: u.attributes.ramales,
    realm_access: { roles: [...u.realmRoles, "offline_access", "default-roles-crm"] },
    jti: randomUUID(),
  });
  const id_token = jwt({
    ...comunes,
    typ: "ID",
    aud: CLIENTE,
    name: nombreCompleto,
    preferred_username: u.username,
    ...(opciones.nonce ? { nonce: opciones.nonce } : {}),
  });
  return { access_token, id_token, expires_at: exp, perfil: { sub: u.id, name: nombreCompleto } };
}

type Solicitud = { redirect_uri: string; state: string; code_challenge: string; nonce?: string };

/** Respuesta con CORS: la web pide el descubrimiento y los tokens desde otro origen, como con Keycloak. */
function cors(route: Route) {
  return { "access-control-allow-origin": route.request().headers().origin ?? "*", "cache-control": "no-store" };
}

const escapar = (texto: string) =>
  texto.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function paginaDeIngreso(solicitud: string, error?: string) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Keycloak de prueba</title></head>
<body><main><h1>Ingresar al realm crm (Keycloak de prueba)</h1>
${error ? `<p role="alert">${escapar(error)}</p>` : ""}
<form method="get" action="${EMISOR}/login-actions/autenticar">
<input type="hidden" name="solicitud" value="${escapar(solicitud)}">
<label>Usuario <input name="usuario" autocomplete="username"></label>
<label>Contraseña <input name="clave" type="password" autocomplete="current-password"></label>
<button type="submit">Iniciar sesión</button>
</form></main></body></html>`;
}

export class KeycloakFalso {
  /** Si es `false`, el refresco responde invalid_grant (la sesión de Keycloak terminó). */
  refrescoHabilitado = true;
  /** Vida del access token en segundos (la del realm de desarrollo es 300). */
  duracion = 300;
  /** Cada canje de código trajo el verificador PKCE que corresponde al desafío S256. */
  readonly canjes: { pkceValido: boolean }[] = [];
  readonly cierres: { idTokenHint: string | null }[] = [];
  /** El nonce de cada pedido de autorización (vuelve en el ID token y oidc-client-ts lo compara). */
  readonly nonces: (string | null)[] = [];
  readonly tokensEmitidos: string[] = [];
  readonly idTokensEmitidos: string[] = [];

  private readonly solicitudes = new Map<string, Solicitud>();
  private readonly codigos = new Map<string, Solicitud & { usuario: NombreDeUsuario }>();

  constructor(private readonly page: Page) {}

  async instalar(): Promise<this> {
    await this.page.route(`${EMISOR}/**`, (route) => this.atender(route));
    return this;
  }

  private async atender(route: Route) {
    const pedido = route.request();
    const url = new URL(pedido.url());
    const ruta = url.pathname.replace("/realms/crm", "");
    if (pedido.method() === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: { ...cors(route), "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST" },
      });
    }
    if (ruta === "/.well-known/openid-configuration") {
      return route.fulfill({
        headers: cors(route),
        json: {
          issuer: EMISOR,
          authorization_endpoint: `${EMISOR}/protocol/openid-connect/auth`,
          token_endpoint: `${EMISOR}/protocol/openid-connect/token`,
          end_session_endpoint: `${EMISOR}/protocol/openid-connect/logout`,
          jwks_uri: `${EMISOR}/protocol/openid-connect/certs`,
          userinfo_endpoint: `${EMISOR}/protocol/openid-connect/userinfo`,
          response_types_supported: ["code"],
          code_challenge_methods_supported: ["S256"],
        },
      });
    }
    if (ruta === "/protocol/openid-connect/auth") return this.autorizar(route, url);
    if (ruta === "/login-actions/autenticar") return this.autenticar(route, url);
    if (ruta === "/protocol/openid-connect/token") return this.emitir(route);
    if (ruta === "/protocol/openid-connect/logout") return this.cerrar(route, url);
    return route.fulfill({ status: 404, headers: cors(route), body: "no existe en el Keycloak de prueba" });
  }

  private autorizar(route: Route, url: URL) {
    const p = url.searchParams;
    const valida =
      p.get("client_id") === CLIENTE &&
      p.get("response_type") === "code" &&
      p.get("code_challenge_method") === "S256" &&
      Boolean(p.get("code_challenge")) &&
      Boolean(p.get("state")) &&
      (p.get("redirect_uri") ?? "").endsWith("/acceso/retorno");
    if (!valida) return route.fulfill({ status: 400, body: "solicitud de autorización inválida" });
    this.nonces.push(p.get("nonce"));
    const id = randomUUID();
    this.solicitudes.set(id, {
      redirect_uri: p.get("redirect_uri") ?? "",
      state: p.get("state") ?? "",
      code_challenge: p.get("code_challenge") ?? "",
      ...(p.get("nonce") ? { nonce: p.get("nonce") as string } : {}),
    });
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: paginaDeIngreso(id) });
  }

  private autenticar(route: Route, url: URL) {
    const id = url.searchParams.get("solicitud") ?? "";
    const solicitud = this.solicitudes.get(id);
    if (!solicitud) return route.fulfill({ status: 400, body: "solicitud vencida" });
    const nombre = url.searchParams.get("usuario") as NombreDeUsuario;
    const usuario = usuarios.find((u) => u.username === nombre);
    if (!usuario || usuario.credentials[0]?.value !== url.searchParams.get("clave")) {
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: paginaDeIngreso(id, "Usuario o contraseña incorrectos."),
      });
    }
    this.solicitudes.delete(id);
    const codigo = randomUUID();
    this.codigos.set(codigo, { ...solicitud, usuario: nombre });
    const destino = new URL(solicitud.redirect_uri);
    destino.searchParams.set("state", solicitud.state);
    destino.searchParams.set("session_state", `sesion-${nombre}`);
    destino.searchParams.set("code", codigo);
    return route.fulfill({ status: 302, headers: { location: destino.toString() } });
  }

  private emitir(route: Route) {
    const cuerpo = new URLSearchParams(route.request().postData() ?? "");
    const error = (descripcion: string) =>
      route.fulfill({
        status: 400,
        headers: cors(route),
        json: { error: "invalid_grant", error_description: descripcion },
      });
    let usuario: NombreDeUsuario;
    let nonce: string | undefined;
    if (cuerpo.get("grant_type") === "authorization_code") {
      const codigo = this.codigos.get(cuerpo.get("code") ?? "");
      // El código sirve una sola vez.
      this.codigos.delete(cuerpo.get("code") ?? "");
      if (!codigo || cuerpo.get("client_id") !== CLIENTE || cuerpo.get("redirect_uri") !== codigo.redirect_uri) {
        return error("Code not valid");
      }
      const verificador = cuerpo.get("code_verifier") ?? "";
      const pkceValido =
        verificador.length >= 43 &&
        createHash("sha256").update(verificador).digest("base64url") === codigo.code_challenge;
      this.canjes.push({ pkceValido });
      if (!pkceValido) return error("PKCE verification failed");
      usuario = codigo.usuario;
      nonce = codigo.nonce;
    } else if (cuerpo.get("grant_type") === "refresh_token") {
      if (!this.refrescoHabilitado) return error("Session not active");
      const [, nombre] = /^refresco\.([a-z-]+)\./.exec(cuerpo.get("refresh_token") ?? "") ?? [];
      if (!nombre) return error("Invalid refresh token");
      usuario = nombre as NombreDeUsuario;
    } else {
      return error("unsupported grant");
    }
    const tokens = tokensDe(usuario, { duracion: this.duracion, ...(nonce ? { nonce } : {}) });
    this.tokensEmitidos.push(tokens.access_token);
    this.idTokensEmitidos.push(tokens.id_token);
    return route.fulfill({
      headers: cors(route),
      json: {
        access_token: tokens.access_token,
        id_token: tokens.id_token,
        refresh_token: `refresco.${usuario}.${randomUUID()}`,
        token_type: "Bearer",
        expires_in: this.duracion,
        refresh_expires_in: 1800,
        scope: "openid profile email",
        session_state: `sesion-${usuario}`,
      },
    });
  }

  private cerrar(route: Route, url: URL) {
    this.cierres.push({ idTokenHint: url.searchParams.get("id_token_hint") });
    const vuelta = url.searchParams.get("post_logout_redirect_uri");
    if (!vuelta) return route.fulfill({ contentType: "text/html", body: "<p>Sesión cerrada</p>" });
    const destino = new URL(vuelta);
    const estado = url.searchParams.get("state");
    if (estado) destino.searchParams.set("state", estado);
    return route.fulfill({ status: 302, headers: { location: destino.toString() } });
  }
}

/**
 * Deja la pestaña con la sesión ya iniciada (como la guarda oidc-client-ts en sessionStorage), para los tests que no
 * son del journey de acceso. El token dura una hora: no se renueva durante el test.
 */
export async function conSesionIniciada(page: Page, nombre: NombreDeUsuario = "concesionario") {
  const tokens = tokensDe(nombre, { duracion: 3600 });
  const guardado = JSON.stringify({
    id_token: tokens.id_token,
    session_state: `sesion-${nombre}`,
    access_token: tokens.access_token,
    refresh_token: `refresco.${nombre}.e2e`,
    token_type: "Bearer",
    scope: "openid profile email",
    profile: { ...tokens.perfil, iss: EMISOR, aud: CLIENTE },
    expires_at: tokens.expires_at,
  });
  await new KeycloakFalso(page).instalar();
  await page.addInitScript(
    ([clave, valor]) => {
      if (!sessionStorage.getItem(clave)) sessionStorage.setItem(clave, valor);
    },
    [`oidc.user:${EMISOR}:${CLIENTE}`, guardado] as const,
  );
  return tokens;
}
