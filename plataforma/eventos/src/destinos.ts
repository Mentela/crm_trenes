// Destinos de las entregas externas (REQ-PLA-004; técnico 9.2.3, ciberseguridad con «medidas razonables»): el
// despachador no puede usarse para sondear la red interna (SSRF). Solo se entrega a direcciones públicas: se
// bloquean las privadas, loopback, link-local (con el servicio de metadatos 169.254.169.254), las compartidas,
// las de documentación, multicast y reservadas. Funciones puras; la resolución vive en el despachador.
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

// RFC 6890 y registro de IANA de direcciones IPv4 de propósito especial.
const IPV4_BLOQUEADAS: [string, number][] = [
  ["0.0.0.0", 8], // «esta red»: 0.0.0.0 llega al propio equipo
  ["10.0.0.0", 8], // privada
  ["100.64.0.0", 10], // compartida (CGNAT)
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local y metadatos de la nube
  ["172.16.0.0", 12], // privada
  ["192.0.0.0", 24], // asignaciones de protocolo
  ["192.0.2.0", 24], // documentación
  ["192.168.0.0", 16], // privada
  ["198.18.0.0", 15], // pruebas de rendimiento
  ["198.51.100.0", 24], // documentación
  ["203.0.113.0", 24], // documentación
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reservada y broadcast
];

// En IPv6 solo se permite unicast global (2000::/3). Así quedan afuera ::, ::1, las IPv4 mapeadas (::ffff:0:0/96)
// y NAT64 (64:ff9b::/96), las locales únicas fc00::/7 (fd00::/8, donde está fd00:ec2::254), link-local fe80::/10,
// site-local fec0::/10 y multicast ff00::/8. Dentro de 2000::/3 se excluyen además:
const IPV6_GLOBAL: [string, number] = ["2000::", 3];
const IPV6_BLOQUEADAS: [string, number][] = [
  ["2001::", 23], // asignaciones de protocolo de la IETF (Teredo incluido), que pueden llevar una IPv4 adentro
  ["2001:db8::", 32], // documentación
  ["2002::", 16], // 6to4: lleva una IPv4 adentro
  ["3fff::", 20], // documentación
];

const bloqueadasV4 = new BlockList();
for (const [red, prefijo] of IPV4_BLOQUEADAS) bloqueadasV4.addSubnet(red, prefijo, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet(IPV6_GLOBAL[0], IPV6_GLOBAL[1], "ipv6");
const bloqueadasV6 = new BlockList();
for (const [red, prefijo] of IPV6_BLOQUEADAS) bloqueadasV6.addSubnet(red, prefijo, "ipv6");

/** ¿Se puede entregar a esta dirección IP? Lo que no es una IP no se permite. */
export function direccionPermitida(ip: string): boolean {
  const familia = isIP(ip);
  if (familia === 4) return !bloqueadasV4.check(ip, "ipv4");
  if (familia === 6) return globalV6.check(ip, "ipv6") && !bloqueadasV6.check(ip, "ipv6");
  return false;
}

export type Direccion = { address: string; family: 4 | 6 };

/** Resuelve un host a todas sus direcciones, como lo haría la conexión. */
export type Resolver = (host: string) => Promise<readonly Direccion[]>;

export const resolverDelSistema: Resolver = async (host) =>
  (await lookup(host, { all: true, order: "verbatim" })).map((d) => ({
    address: d.address,
    family: d.family === 6 ? 6 : 4,
  }));
