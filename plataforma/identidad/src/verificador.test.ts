import { ErrorDeDominio, relojFijo } from "@crm/nucleo";
import { errors } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { ocupaCargo } from "./cargos.ts";
import { type Rol, SIN_RESTRICCION, type Usuario } from "./permisos.ts";
import { claimsDe, crearEmisorDePrueba, type EmisorDePrueba, USUARIOS_DE_EJEMPLO } from "./pruebas.ts";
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

  it("un ID token (typ ID) no autoriza llamadas a la API", async () => {
    const token = await emisor.firmar({ ...claimsDe(USUARIOS_DE_EJEMPLO.concesionario), typ: "ID" });
    await expect(verificador()(token)).rejects.toMatchObject({ estado: 401, codigo: "no-autenticado" });
  });

  it("acepta el access token de Keycloak (typ Bearer)", async () => {
    const token = await emisor.firmar({ ...claimsDe(USUARIOS_DE_EJEMPLO.cnrt), typ: "Bearer" });
    await expect(verificador()(token)).resolves.toEqual(USUARIOS_DE_EJEMPLO.cnrt);
  });

  it("sin claves explícitas pide el JWKS al realm, y si el realm no responde no lo disfraza de 401", async () => {
    // Puerto 9 (discard) en localhost: nadie escucha, la conexión se rechaza enseguida.
    const emisorCaido = "http://127.0.0.1:9/realms/crm";
    const verificar = crearVerificador({ emisor: emisorCaido, audiencia: emisor.audiencia });
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario, { emisor: emisorCaido });
    const error = await verificar(token).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ErrorDeDominio);
  });

  it("una clave que el JWKS no tiene es culpa del token: 401", async () => {
    const verificar = crearVerificador({
      emisor: EMISOR,
      audiencia: emisor.audiencia,
      claves: async () => {
        throw new errors.JWKSNoMatchingKey();
      },
    });
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
    await expect(verificar(token)).rejects.toMatchObject({ estado: 401 });
  });

  it("un JWKS que no responde a tiempo sale como falla de infraestructura", async () => {
    const verificar = crearVerificador({
      emisor: EMISOR,
      audiencia: emisor.audiencia,
      claves: async () => {
        throw new errors.JWKSTimeout();
      },
    });
    const token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
    await expect(verificar(token)).rejects.toBeInstanceOf(errors.JWKSTimeout);
  });
});

describe("roles reservados: administración y datos reservados", () => {
  // Contrato 7.2.10.2 y Ley 25.326: la exportación completa y los datos personales protegidos son del concesionario.
  const conEmpresa = () =>
    crearVerificador({
      emisor: EMISOR,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      empresaConcesionaria: "concesionaria",
    });
  const concesionario = USUARIOS_DE_EJEMPLO.concesionario;
  const con = (base: Usuario, ...roles: Rol[]): Usuario => ({ ...base, roles: [...base.roles, ...roles] });

  it("un usuario del concesionario con administración y datos reservados se acepta", async () => {
    const usuario = con(concesionario, "administracion", "datos_reservados");
    await expect(conEmpresa()(await emisor.tokenDe(usuario))).resolves.toEqual(usuario);
  });

  // T1-112: el token es válido pero la asignación de roles está mal. 403 propio, no 401: no es una sesión vencida
  // (contrato que fija el consumidor en plataforma/ui/SPEC.md, T1-113).
  const rolNoHabilitado = { estado: 403, codigo: "rol-reservado-no-habilitado" };

  for (const reservado of ["administracion", "datos_reservados"] as const) {
    for (const vedado of ["subcontratista", "operador", "cnrt"] as const) {
      it(`un token que combina ${reservado} con ${vedado} se rechaza con 403 rol-reservado-no-habilitado`, async () => {
        const usuario = con(concesionario, reservado, vedado);
        const rechazo = conEmpresa()(await emisor.tokenDe(usuario));
        await expect(rechazo).rejects.toBeInstanceOf(ErrorDeDominio);
        await expect(rechazo).rejects.toMatchObject(rolNoHabilitado);
      });

      it(`${reservado} en un usuario de ${vedado} (otra empresa) se rechaza con 403 rol-reservado-no-habilitado`, async () => {
        const usuario = con(USUARIOS_DE_EJEMPLO[vedado], reservado);
        await expect(conEmpresa()(await emisor.tokenDe(usuario))).rejects.toMatchObject(rolNoHabilitado);
      });
    }

    it(`${reservado} en un usuario de una empresa que no es la del concesionario se rechaza con 403, aunque no tenga otro rol`, async () => {
      const usuario: Usuario = { ...concesionario, empresa: "via-norte", roles: [reservado] };
      await expect(conEmpresa()(await emisor.tokenDe(usuario))).rejects.toMatchObject(rolNoHabilitado);
    });

    it(`sin la empresa del concesionario configurada, un token con ${reservado} se rechaza con 403 (se cierra, no se abre)`, async () => {
      const usuario = con(concesionario, reservado);
      await expect(verificador()(await emisor.tokenDe(usuario))).rejects.toMatchObject(rolNoHabilitado);
    });

    it(`un token con ${reservado} que no pasa la verificación sigue en 401 no-autenticado, no en 403`, async () => {
      // El 403 solo después de verificar firma, emisor, audiencia, typ y claims: si no, un token falsificado con un
      // rol reservado confirmaría que la firma no importa para llegar a ese chequeo.
      const conRolVedado = con(concesionario, reservado, "subcontratista");
      const deOtraEmpresa: Usuario = { ...concesionario, empresa: "via-norte", roles: [reservado] };
      for (const usuario of [conRolVedado, deOtraEmpresa]) {
        const invalidos = [
          await otroEmisor.tokenDe(usuario),
          await emisor.tokenDe(usuario, { emisor: "http://otro/realms/crm" }),
          await emisor.tokenDe(usuario, { audiencia: "otra-api" }),
          await emisor.firmar({ ...claimsDe(usuario), typ: "ID" }),
          await emisor.firmar({ ...claimsDe(usuario), empresa: undefined }),
          await emisor.firmar({ ...claimsDe(usuario), lineas: 7 }),
        ];
        for (const token of invalidos) {
          await expect(conEmpresa()(token)).rejects.toMatchObject({ estado: 401, codigo: "no-autenticado" });
        }
        const [cabecera, cuerpo] = (await emisor.tokenDe(usuario)).split(".");
        await expect(conEmpresa()(`${cabecera}.${cuerpo}.firma-rota`)).rejects.toMatchObject({
          estado: 401,
          codigo: "no-autenticado",
        });
      }
    });

    it(`un token vencido con ${reservado} sigue en 401 token-vencido, no en 403`, async () => {
      const usuario = con(concesionario, reservado, "operador");
      const token = await emisor.tokenDe(usuario, { expiraEn: "5m" });
      const verificar = crearVerificador({
        emisor: EMISOR,
        audiencia: emisor.audiencia,
        claves: emisor.claves,
        empresaConcesionaria: "concesionaria",
        reloj: relojFijo(new Date(Date.now() + 10 * 60 * 1000)),
      });
      await expect(verificar(token)).rejects.toMatchObject({ estado: 401, codigo: "token-vencido" });
    });
  }

  it("los tokens sin roles reservados no cambian, con o sin la empresa del concesionario configurada", async () => {
    for (const usuario of Object.values(USUARIOS_DE_EJEMPLO)) {
      const token = await emisor.tokenDe(usuario);
      await expect(conEmpresa()(token)).resolves.toEqual(usuario);
      await expect(verificador()(token)).resolves.toEqual(usuario);
    }
  });
});

describe("roles combinados del concesionario (T1-197)", () => {
  // Contrato 7.2.10.2: el concesionario se separa del operador vinculado y de sus subcontratistas. Un token que suma
  // `concesionario` a otro de esos roles pasaría los controles que piden «concesionario de la empresa del suceso»
  // (`exigirConcesionarioDelSuceso`, `validarDifusion`): se rechaza entero con el mismo 403 de los roles reservados.
  const conEmpresa = () =>
    crearVerificador({
      emisor: EMISOR,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      empresaConcesionaria: "concesionaria",
    });
  const concesionario = USUARIOS_DE_EJEMPLO.concesionario;
  const con = (base: Usuario, ...roles: Rol[]): Usuario => ({ ...base, roles: [...base.roles, ...roles] });
  const rolNoHabilitado = { estado: 403, codigo: "rol-reservado-no-habilitado" };

  for (const incompatible of ["operador", "subcontratista", "cnrt"] as const) {
    it(`REQ-PLA-006: concesionario + ${incompatible} se rechaza con 403 rol-reservado-no-habilitado, con o sin la empresa del concesionario configurada`, async () => {
      for (const usuario of [
        con(concesionario, incompatible),
        con(USUARIOS_DE_EJEMPLO[incompatible], "concesionario"),
      ]) {
        const token = await emisor.tokenDe(usuario);
        await expect(conEmpresa()(token)).rejects.toBeInstanceOf(ErrorDeDominio);
        await expect(conEmpresa()(token)).rejects.toMatchObject(rolNoHabilitado);
        await expect(verificador()(token)).rejects.toMatchObject(rolNoHabilitado);
      }
    });

    it(`REQ-PLA-006: un token con concesionario + ${incompatible} que no pasa la verificación sigue en 401, no en 403`, async () => {
      const usuario = con(concesionario, incompatible);
      const invalidos = [
        await otroEmisor.tokenDe(usuario),
        await emisor.tokenDe(usuario, { emisor: "http://otro/realms/crm" }),
        await emisor.tokenDe(usuario, { audiencia: "otra-api" }),
        await emisor.firmar({ ...claimsDe(usuario), typ: "ID" }),
        await emisor.firmar({ ...claimsDe(usuario), empresa: undefined }),
      ];
      const [cabecera, cuerpo] = (await emisor.tokenDe(usuario)).split(".");
      invalidos.push(`${cabecera}.${cuerpo}.firma-rota`);
      for (const token of invalidos) {
        await expect(conEmpresa()(token)).rejects.toMatchObject({ estado: 401, codigo: "no-autenticado" });
      }
      const vencido = await emisor.tokenDe(usuario, { expiraEn: "5m" });
      const verificarMasTarde = crearVerificador({
        emisor: EMISOR,
        audiencia: emisor.audiencia,
        claves: emisor.claves,
        empresaConcesionaria: "concesionaria",
        reloj: relojFijo(new Date(Date.now() + 10 * 60 * 1000)),
      });
      await expect(verificarMasTarde(vencido)).rejects.toMatchObject({ estado: 401, codigo: "token-vencido" });
    });
  }

  it("REQ-PLA-006: concesionario solo, subcontratista solo, operador solo y CNRT sola siguen pasando", async () => {
    for (const rol of ["concesionario", "subcontratista", "operador", "cnrt"] as const) {
      const usuario = USUARIOS_DE_EJEMPLO[rol];
      await expect(conEmpresa()(await emisor.tokenDe(usuario))).resolves.toEqual(usuario);
    }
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

describe("cargos funcionales en el token (ADR 0013)", () => {
  const jefe: Usuario = {
    ...USUARIOS_DE_EJEMPLO.concesionario,
    cargos: [{ cargo: "jefe_via_y_obras", linea: "belgrano" }, { cargo: "referente_so" }],
  };

  it("lee los cargos de su propio claim, aparte de los roles", async () => {
    const usuario = await verificador()(await emisor.tokenDe(jefe));
    expect(usuario.cargos).toEqual(jefe.cargos);
    expect(usuario.roles).toEqual(["concesionario"]);
  });

  it("un cargo en realm_access no es un cargo: los cargos salen solo del claim cargos", async () => {
    const token = await emisor.firmar({
      ...claimsDe(USUARIOS_DE_EJEMPLO.concesionario),
      realm_access: { roles: ["concesionario", "jefe_up"] },
    });
    const usuario = await verificador()(token);
    expect(usuario.cargos).toEqual([]);
    expect(usuario.roles).toEqual(["concesionario"]);
  });

  it("un cargo desconocido o mal formado se descarta y no rompe el login", async () => {
    const token = await emisor.firmar({
      ...claimsDe(USUARIOS_DE_EJEMPLO.concesionario),
      cargos: ["jefe_up@belgrano", "gerente", "jefe_up@", 3, { cargo: "jefe_mecanica" }],
    });
    const usuario = await verificador()(token);
    expect(usuario.cargos).toEqual([{ cargo: "jefe_up", linea: "belgrano" }]);
    expect(usuario).toMatchObject({ id: USUARIOS_DE_EJEMPLO.concesionario.id, roles: ["concesionario"] });
  });

  it("un claim de cargos que no es lista ni texto no rompe el login: el usuario queda sin cargos", async () => {
    const token = await emisor.firmar({ ...claimsDe(USUARIOS_DE_EJEMPLO.concesionario), cargos: { jefe_up: true } });
    await expect(verificador()(token)).resolves.toMatchObject({ cargos: [], roles: ["concesionario"] });
  });

  it("sin el claim de cargos el usuario no ocupa ningún cargo", () => {
    expect(usuarioDesdeClaims({ sub: "u-1", empresa: "concesionaria" }).cargos).toEqual([]);
  });

  it("un cargo de un ramal sigue limitado a ese ramal después de pasar por el emisor de prueba", async () => {
    const jefeDeRamal: Usuario = {
      ...USUARIOS_DE_EJEMPLO.concesionario,
      cargos: [{ cargo: "jefe_up", linea: "belgrano", ramal: "C3" }],
    };
    const usuario = await verificador()(await emisor.tokenDe(jefeDeRamal));
    expect(usuario.cargos).toEqual([{ cargo: "jefe_up", linea: "belgrano", ramal: "C3" }]);
    expect(ocupaCargo(usuario, "jefe_up", { linea: "belgrano", ramal: "C3" })).toBe(true);
    expect(ocupaCargo(usuario, "jefe_up", { linea: "belgrano", ramal: "C14" })).toBe(false);
    expect(ocupaCargo(usuario, "jefe_up", { linea: "belgrano" })).toBe(false);
    expect(ocupaCargo(usuario, "jefe_up", { linea: "urquiza", ramal: "C3" })).toBe(false);
  });

  it("el emisor de prueba no firma un cargo con ramal y sin línea: lo rechaza en vez de ampliarlo", async () => {
    const malArmado = {
      ...USUARIOS_DE_EJEMPLO.concesionario,
      cargos: [{ cargo: "jefe_up", ramal: "C3" }],
    } as unknown as Usuario;
    expect(() => claimsDe(malArmado)).toThrow(ErrorDeDominio);
    await expect(emisor.tokenDe(malArmado)).rejects.toThrow(ErrorDeDominio);
  });

  it("un cargo no da alcance: el usuario conserva el alcance de sus atributos", async () => {
    const usuario = await verificador()(
      await emisor.tokenDe({
        ...USUARIOS_DE_EJEMPLO.subcontratista,
        cargos: [{ cargo: "jefe_via_y_obras", linea: "urquiza" }],
      }),
    );
    expect(usuario.alcance).toEqual(USUARIOS_DE_EJEMPLO.subcontratista.alcance);
  });
});
