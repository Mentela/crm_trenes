import { relojFijo } from "@crm/nucleo";
import { beforeAll, describe, expect, it } from "vitest";
import { SIN_RESTRICCION } from "./permisos.ts";
import { crearEmisorDePrueba, type EmisorDePrueba, USUARIOS_DE_EJEMPLO } from "./pruebas.ts";
import { crearVerificador, usuarioDesdeClaims } from "./verificador.ts";

const EMISOR = "http://localhost:8080/realms/crm";
let emisor: EmisorDePrueba;
let otroEmisor: EmisorDePrueba;

beforeAll(async () => {
  emisor = await crearEmisorDePrueba({ emisor: EMISOR });
  otroEmisor = await crearEmisorDePrueba({ emisor: EMISOR });
});

const verificador = () => crearVerificador({ emisor: EMISOR, audiencia: emisor.audiencia, claves: emisor.claves });

describe("verificación del token del realm crm", () => {
  it("un token válido se convierte en el usuario con su empresa, roles y alcance", async () => {
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.subcontratista);
    await expect(verificador()(token)).resolves.toEqual(USUARIOS_DE_EJEMPLO.subcontratista);
  });

  it("un token vencido se rechaza con 401 y código token-vencido", async () => {
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario, { expiraEn: "5m" });
    const reloj = relojFijo(new Date(Date.now() + 10 * 60 * 1000));
    const verificar = crearVerificador({ emisor: EMISOR, audiencia: emisor.audiencia, claves: emisor.claves, reloj });
    await expect(verificar(token)).rejects.toMatchObject({ estado: 401, codigo: "token-vencido" });
  });

  it("un token firmado con otra clave se rechaza con 401", async () => {
    const token = await otroEmisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
    await expect(verificador()(token)).rejects.toMatchObject({ estado: 401, codigo: "no-autenticado" });
  });

  it("un token de otro emisor se rechaza con 401", async () => {
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario, { emisor: "http://otro/realms/crm" });
    await expect(verificador()(token)).rejects.toMatchObject({ estado: 401, codigo: "no-autenticado" });
  });

  it("un token para otra audiencia se rechaza con 401", async () => {
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario, { audiencia: "otra-api" });
    await expect(verificador()(token)).rejects.toMatchObject({ estado: 401 });
  });

  it("algo que no es un JWT se rechaza con 401", async () => {
    await expect(verificador()("no-es-un-jwt")).rejects.toMatchObject({ estado: 401, codigo: "no-autenticado" });
  });

  it("un token sin empresa se rechaza con 401 aunque la firma sea válida", async () => {
    const token = await emisor.firmar({ sub: "u-1", realm_access: { roles: ["concesionario"] } });
    await expect(verificador()(token)).rejects.toMatchObject({ estado: 401, codigo: "no-autenticado" });
  });

  it("sin claves explícitas usa el JWKS del realm", () => {
    expect(typeof crearVerificador({ emisor: EMISOR })).toBe("function");
  });
});

describe("claims de Keycloak a usuario", () => {
  it("REQ-PLA-006: sin alcance declarado no ve ninguna línea ni ramal, solo su propia empresa", () => {
    const usuario = usuarioDesdeClaims({
      sub: "u-1",
      empresa: "via-norte",
      realm_access: { roles: ["subcontratista"] },
    });
    expect(usuario.alcance).toEqual({ empresas: ["via-norte"], lineas: [], ramales: [] });
  });

  it("el valor * en un atributo significa sin restricción y acepta un solo valor como texto", () => {
    const usuario = usuarioDesdeClaims({ sub: "u-1", empresa: "cnrt", empresas: "*", lineas: ["*"], ramales: "C3" });
    expect(usuario.alcance).toEqual({ empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: ["C3"] });
  });

  it("ignora los roles que no son del catálogo y toma el nombre visible", () => {
    const usuario = usuarioDesdeClaims({
      sub: "u-1",
      preferred_username: "inspector",
      empresa: "cnrt",
      realm_access: { roles: ["offline_access", "cnrt", "uma_authorization"] },
    });
    expect(usuario).toMatchObject({ nombre: "inspector", roles: ["cnrt"] });
  });

  it("rechaza claims de alcance con tipos inesperados", () => {
    expect(() => usuarioDesdeClaims({ sub: "u-1", empresa: "x", ramales: [1, 2] })).toThrow();
    expect(() => usuarioDesdeClaims({ empresa: "x" })).toThrow();
  });
});
