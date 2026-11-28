import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const PRIVATE_TARGET_OVERRIDE = "MCP_ALLOW_PRIVATE_NETWORK_TARGETS";

const LOCAL_HOSTNAMES = new Set([
  "localhost",
  "ip6-localhost",
  "ip6-loopback",
  "host.docker.internal",
]);

const LOCAL_SUFFIXES = [".localhost", ".local", ".internal"];

function allowsPrivateNetworkTargets() {
  return process.env[PRIVATE_TARGET_OVERRIDE] === "true";
}

function isPrivateIpv4(address: string) {
  const octets = address.split(".").map((part) => Number.parseInt(part, 10));
  if (octets.length !== 4 || octets.some(Number.isNaN)) return true;

  const [a, b] = octets;

  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function expandIpv6(address: string) {
  const [head, tail] = address.toLowerCase().split("::");
  const headParts = head ? head.split(":").filter(Boolean) : [];
  const tailParts = tail ? tail.split(":").filter(Boolean) : [];

  if (tailParts.length > 0 && tailParts[tailParts.length - 1].includes(".")) {
    return null;
  }

  const missingParts = 8 - (headParts.length + tailParts.length);
  if (missingParts < 0) return null;

  return [
    ...headParts,
    ...Array.from({ length: missingParts }, () => "0"),
    ...tailParts,
  ].map((part) => part.padStart(4, "0"));
}

function isPrivateIpv6(address: string) {
  const normalized = address.toLowerCase();
  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("fe80:")) return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("ff")) return true;

  const expanded = expandIpv6(normalized);
  if (!expanded) return true;

  const firstBlock = Number.parseInt(expanded[0], 16);
  return Number.isNaN(firstBlock);
}

function isPrivateIpAddress(address: string) {
  const version = isIP(address);
  if (version === 4) return isPrivateIpv4(address);
  if (version === 6) return isPrivateIpv6(address);
  return true;
}

async function assertHostnameIsPublic(hostname: string, label: string) {
  const normalizedHostname = hostname.trim().toLowerCase();
  if (!normalizedHostname) {
    throw new Error(`${label} hostname is required.`);
  }

  if (
    LOCAL_HOSTNAMES.has(normalizedHostname) ||
    LOCAL_SUFFIXES.some((suffix) => normalizedHostname.endsWith(suffix))
  ) {
    throw new Error(
      `${label} must not target localhost or a private network hostname.`
    );
  }

  const ipVersion = isIP(normalizedHostname);
  if (ipVersion !== 0) {
    if (isPrivateIpAddress(normalizedHostname)) {
      throw new Error(
        `${label} must not target a loopback or private network IP address.`
      );
    }
    return;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(normalizedHostname, {
      all: true,
      verbatim: true,
    });
  } catch (error) {
    const cause = error instanceof Error ? error.message : "DNS lookup failed";
    throw new Error(`${label} hostname lookup failed: ${cause}`);
  }
  if (!records.length) {
    throw new Error(`${label} hostname did not resolve to an address.`);
  }

  if (records.some((record) => isPrivateIpAddress(record.address))) {
    throw new Error(
      `${label} must not resolve to a loopback or private network address.`
    );
  }
}

export async function assertSafeMcpUrl(rawUrl: string, label: string) {
  if (allowsPrivateNetworkTargets()) {
    return new URL(rawUrl);
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error(`${label} must be a valid absolute URL.`);
  }

  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error(`${label} must use http or https.`);
  }

  if (parsedUrl.username || parsedUrl.password) {
    throw new Error(`${label} must not include embedded credentials.`);
  }

  await assertHostnameIsPublic(parsedUrl.hostname, label);
  return parsedUrl;
}

export function getMcpPrivateNetworkOverrideEnvVar() {
  return PRIVATE_TARGET_OVERRIDE;
}
