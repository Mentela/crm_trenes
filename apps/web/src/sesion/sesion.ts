// Sesión OIDC de la web contra el realm `crm` de Keycloak (ADR 0004): authorization code con PKCE (S256) y nonce para
// el cliente público `crm-web`, refresco con el token de refresco y cierre de sesión en Keycloak.
// Los tokens viven en sessionStorage: se van al cerrar la pestaña y no se comparten entre pestañas.

import type { UsuarioWeb } from "@crm/ui";
import { type AlcancePermitido, SIN_ALCANCE } from "@crm/ui";
import { type User, UserManager, WebStorageStateStore } from "oidc-client-ts";
import { rutaDeRetorno } from "./retorno.ts";
import { alcanceDesdeToken, usuarioDesdeToken } from "./usuario.ts";

/** Lo que usa la sesión de UserManager (oidc-client-ts); los tests le pasan uno de prueba. */
export type GestorOidc = Pick<
  UserManager,
  "getUser" | "signinRedirect" | "signinRedirectCallback" | "signinSilent" | "signoutRedirect" | "removeUser" | "events"
>;

export type EventoDeSesion = "cambio" | "vencida";

/**
 * Por qué se muestra la pantalla de acceso. `cierre-incompleto`: la sesión se cerró en este navegador pero Keycloak no
 * respondió, así que el acceso único puede seguir abierto (nunca se dice «Cerraste la sesión» en ese caso).
 */
export type MotivoDeAcceso = "vencida" | "salida" | "error" | "cierre-incompleto";

export const MOTIVOS_DE_ACCESO: readonly MotivoDeAcceso[] = ["vencida", "salida", "error", "cierre-incompleto"];

/**
 * Un nonce para el pedido de autorización: 32 bytes aleatorios en base64url. oidc-client-ts lo guarda en el estado y
 * rechaza el ID token que no lo traiga (OIDC Core 3.1.2.1); suma a PKCE una defensa contra la reinyección de tokens.
 */
function nuevoNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export type ConfiguracionOidc = {
  /** URL del realm (el `iss` de sus tokens). */
  emisor: string;
  cliente: string;
  /** Origen de la web: las rutas de retorno se arman con él. */
  origen: string;
};

/** Configuración por entorno (VITE_OIDC_EMISOR y VITE_OIDC_CLIENTE); por omisión, el Keycloak de `pnpm infra`. */
export function configuracionDelEntorno(origen = window.location.origin): ConfiguracionOidc {
  return {
    emisor: import.meta.env.VITE_OIDC_EMISOR || "http://localhost:8080/realms/crm",
    cliente: import.meta.env.VITE_OIDC_CLIENTE || "crm-web",
    origen,
  };
}

export function crearGestor({ emisor, cliente, origen }: ConfiguracionOidc): UserManager {
  const almacen = new WebStorageStateStore({ store: window.sessionStorage });
  return new UserManager({
    authority: emisor,
    client_id: cliente,
    redirect_uri: `${origen}/acceso/retorno`,
    post_logout_redirect_uri: `${origen}/acceso?motivo=salida`,
    response_type: "code",
    scope: "openid",
    userStore: almacen,
    stateStore: almacen,
    // Renueva con el token de refresco un minuto antes de que venza el de acceso.
    automaticSilentRenew: true,
    loadUserInfo: false,
    monitorSession: false,
  });
}

type EstadoDeIngreso = { volver?: unknown };

export class Sesion {
  private oidc: User | null = null;
  private usuarioWeb: UsuarioWeb | null = null;
  private alcance: AlcancePermitido = SIN_ALCANCE;
  private motivo: MotivoDeAcceso | undefined;
  private readonly oyentes = new Set<(evento: EventoDeSesion) => void>();
  private renovacion: Promise<boolean> | null = null;
  private ingreso: { url: string; promesa: Promise<string> } | null = null;
  /** El ID token de una sesión cuyo cierre en Keycloak falló: el reintento se lo manda como `id_token_hint`. */
  private pistaDeCierre: string | undefined;

  private constructor(private readonly gestor: GestorOidc) {}

  /** Arranca con el usuario guardado en la pestaña; si su token ya venció, intenta renovarlo antes de seguir. */
  static async crear(gestor: GestorOidc): Promise<Sesion> {
    const sesion = new Sesion(gestor);
    gestor.events.addUserLoaded((usuario) => sesion.fijar(usuario));
    gestor.events.addUserUnloaded(() => sesion.fijar(null));
    gestor.events.addAccessTokenExpired(() => sesion.alVencerElToken());
    const guardado = await gestor.getUser();
    sesion.fijar(guardado, false);
    if (guardado?.expired && !(await sesion.renovar())) {
      await sesion.olvidar();
      sesion.motivo = "vencida";
    }
    return sesion;
  }

  usuario(): UsuarioWeb | null {
    return this.usuarioWeb;
  }

  /** Las líneas y los ramales que permite el token (REQ-PLA-006); sin sesión, ninguno. */
  alcancePermitido(): AlcancePermitido {
    return this.alcance;
  }

  tokenDeAcceso(): string | null {
    return this.oidc?.access_token ?? null;
  }

  /** El motivo pendiente para la pantalla de acceso (una sola vez). */
  tomarMotivo(): MotivoDeAcceso | undefined {
    const motivo = this.motivo;
    this.motivo = undefined;
    return motivo;
  }

  suscribir(oyente: (evento: EventoDeSesion) => void): () => void {
    this.oyentes.add(oyente);
    return () => this.oyentes.delete(oyente);
  }

  /** Va a Keycloak; al volver, `completarIngreso` devuelve la ruta interna guardada acá. */
  async ingresar(volver: unknown): Promise<void> {
    const estado: EstadoDeIngreso = { volver: rutaDeRetorno(volver) };
    await this.gestor.signinRedirect({ state: estado, nonce: nuevoNonce() });
  }

  /**
   * Canjea el código (con el verificador PKCE) y devuelve la ruta a la que se vuelve. Comparte el canje si se llama
   * dos veces con la misma URL (StrictMode monta los efectos dos veces y el código sirve una sola).
   */
  completarIngreso(url: string): Promise<string> {
    if (this.ingreso?.url !== url) {
      const promesa = this.gestor.signinRedirectCallback(url).then((usuario) => {
        this.fijar(usuario);
        return rutaDeRetorno((usuario.state as EstadoDeIngreso | undefined)?.volver);
      });
      this.ingreso = { url, promesa };
    }
    return this.ingreso.promesa;
  }

  /** Renueva el token con el de refresco. Varios pedidos a la vez comparten uno solo. */
  renovar(): Promise<boolean> {
    this.renovacion ??= this.gestor
      .signinSilent()
      .then((usuario) => {
        if (usuario) this.fijar(usuario);
        return usuario !== null;
      })
      .catch(() => false)
      .finally(() => {
        this.renovacion = null;
      });
    return this.renovacion;
  }

  /** La sesión venció del todo: se olvida el usuario y la web vuelve a la pantalla de acceso. */
  async vencer(): Promise<void> {
    if (!this.oidc) return;
    await this.olvidar();
    this.avisar("vencida");
  }

  /**
   * Cierra la sesión en Keycloak (vuelve a /acceso?motivo=salida). Si Keycloak no responde, la cierra igual en este
   * navegador y devuelve «local»: la pantalla va a /acceso?motivo=cierre-incompleto, porque el acceso único puede
   * seguir abierto. El ID token queda en memoria (no en el almacenamiento) para que el reintento, ya sin sesión
   * local, le diga a Keycloak qué sesión cerrar sin que pida confirmación.
   */
  async salir(): Promise<"redirigiendo" | "local"> {
    const pista = this.oidc?.id_token ?? this.pistaDeCierre;
    try {
      await this.gestor.signoutRedirect(pista ? { id_token_hint: pista } : {});
      return "redirigiendo";
    } catch {
      this.pistaDeCierre = pista;
      await this.olvidar();
      return "local";
    }
  }

  private async alVencerElToken(): Promise<void> {
    if (!(await this.renovar())) await this.vencer();
  }

  private async olvidar(): Promise<void> {
    await this.gestor.removeUser().catch(() => {});
    this.fijar(null);
  }

  private fijar(usuario: User | null, avisar = true): void {
    const antes = this.oidc?.access_token;
    this.oidc = usuario;
    // Con una sesión nueva, la pista de un cierre anterior ya no corresponde.
    if (usuario) this.pistaDeCierre = undefined;
    if (usuario?.access_token === antes && avisar) return;
    this.usuarioWeb = usuario ? usuarioDesdeToken(usuario.access_token) : null;
    this.alcance = usuario ? alcanceDesdeToken(usuario.access_token) : SIN_ALCANCE;
    if (avisar) this.avisar("cambio");
  }

  private avisar(evento: EventoDeSesion): void {
    for (const oyente of this.oyentes) oyente(evento);
  }
}
