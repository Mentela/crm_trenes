import { describe, expect, it } from "vitest";
import { direccionPermitida } from "./destinos.ts";

describe("destinos de las entregas externas", () => {
  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "100.127.255.254",
    "127.0.0.1",
    "127.255.255.254",
    "169.254.169.254",
    "169.254.0.1",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.8",
    "192.0.2.10",
    "192.168.0.1",
    "198.18.0.1",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "240.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:8.8.8.8",
    "64:ff9b::7f00:1",
    "fc00::1",
    "fd00::1",
    "fd00:ec2::254",
    "fe80::1",
    "fec0::1",
    "ff02::1",
    "2001:db8::1",
    "2001::1",
    "2002:7f00:1::1",
    "3fff::1",
  ])("REQ-PLA-004: %s es privada, loopback, link-local, de metadatos o reservada", (ip) => {
    expect(direccionPermitida(ip)).toBe(false);
  });

  it.each([
    "8.8.8.8",
    "93.184.216.34",
    "200.45.191.35",
    "172.32.0.1",
    "100.128.0.1",
    "2800:810:4ef:1::1",
    "2606:4700:4700::1111",
  ])("REQ-PLA-004: %s es una dirección pública", (ip) => {
    expect(direccionPermitida(ip)).toBe(true);
  });

  it("lo que no es una dirección IP no se permite", () => {
    expect(direccionPermitida("ejemplo.com.ar")).toBe(false);
    expect(direccionPermitida("")).toBe(false);
    expect(direccionPermitida("999.1.1.1")).toBe(false);
  });
});
