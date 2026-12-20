/**
 * Mini-IPAM data model and pure operations. Every mutation returns a new
 * IpamData object (immutable updates) and enforces the same rules a real
 * IPAM would: no overlapping subnets, VLAN IDs 1-4094, assignments must be
 * usable addresses inside their subnet, no duplicates.
 */
import {
  IpError,
  calculateSubnet,
  cidrContainsAddress,
  cidrToString,
  cidrsOverlap,
  formatIPv4,
  parseCidr,
  parseIPv4,
  type Cidr,
} from './ipv4';

export interface Site {
  id: string;
  name: string;
  location: string;
}

export interface Vlan {
  id: string;
  siteId: string;
  vlanId: number;
  name: string;
}

export interface Subnet {
  id: string;
  siteId: string;
  /** Internal id of the Vlan this subnet is bound to, if any. */
  vlanRef?: string;
  cidr: string;
  description: string;
  gateway?: string;
}

export interface Assignment {
  id: string;
  subnetId: string;
  ip: string;
  hostname: string;
  mac?: string;
  description: string;
}

export interface IpamData {
  version: 1;
  sites: Site[];
  vlans: Vlan[];
  subnets: Subnet[];
  assignments: Assignment[];
}

export function emptyIpam(): IpamData {
  return { version: 1, sites: [], vlans: [], subnets: [], assignments: [] };
}

let counter = 0;
export function newId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rand}${(counter++).toString(36)}`;
}

function required(value: string | undefined, field: string): string {
  const v = (value ?? '').trim();
  if (!v) throw new IpError(`${field} is required`);
  return v;
}

function findSite(data: IpamData, siteId: string): Site {
  const site = data.sites.find((s) => s.id === siteId);
  if (!site) throw new IpError('Site not found');
  return site;
}

function findSubnet(data: IpamData, subnetId: string): Subnet {
  const subnet = data.subnets.find((s) => s.id === subnetId);
  if (!subnet) throw new IpError('Subnet not found');
  return subnet;
}

export function subnetCidr(subnet: Subnet): Cidr {
  return parseCidr(subnet.cidr);
}

/** Is the address a usable host address (not network/broadcast) in the block? */
function isUsable(c: Cidr, address: number): boolean {
  if (!cidrContainsAddress(c, address)) return false;
  const info = calculateSubnet(c.network, c.prefix);
  return address >= info.firstHost && address <= info.lastHost;
}

// ---------------------------------------------------------------------------
// Sites
// ---------------------------------------------------------------------------

export function addSite(data: IpamData, input: { name: string; location?: string; id?: string }): IpamData {
  const name = required(input.name, 'Site name');
  if (data.sites.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
    throw new IpError(`A site named "${name}" already exists`);
  }
  const site: Site = { id: input.id ?? newId('site'), name, location: (input.location ?? '').trim() };
  return { ...data, sites: [...data.sites, site] };
}

/** Removing a site removes its VLANs, subnets and their assignments. */
export function removeSite(data: IpamData, siteId: string): IpamData {
  const subnetIds = new Set(data.subnets.filter((s) => s.siteId === siteId).map((s) => s.id));
  return {
    ...data,
    sites: data.sites.filter((s) => s.id !== siteId),
    vlans: data.vlans.filter((v) => v.siteId !== siteId),
    subnets: data.subnets.filter((s) => s.siteId !== siteId),
    assignments: data.assignments.filter((a) => !subnetIds.has(a.subnetId)),
  };
}

// ---------------------------------------------------------------------------
// VLANs
// ---------------------------------------------------------------------------

export function addVlan(data: IpamData, input: { siteId: string; vlanId: number; name: string; id?: string }): IpamData {
  findSite(data, input.siteId);
  const vlanId = Number(input.vlanId);
  if (!Number.isInteger(vlanId) || vlanId < 1 || vlanId > 4094) {
    throw new IpError(`VLAN ID must be between 1 and 4094 (got ${input.vlanId})`);
  }
  const name = required(input.name, 'VLAN name');
  if (data.vlans.some((v) => v.siteId === input.siteId && v.vlanId === vlanId)) {
    throw new IpError(`VLAN ${vlanId} already exists at this site`);
  }
  const vlan: Vlan = { id: input.id ?? newId('vlan'), siteId: input.siteId, vlanId, name };
  return { ...data, vlans: [...data.vlans, vlan] };
}

/** Removing a VLAN keeps its subnets but unbinds them. */
export function removeVlan(data: IpamData, vlanRef: string): IpamData {
  return {
    ...data,
    vlans: data.vlans.filter((v) => v.id !== vlanRef),
    subnets: data.subnets.map((s) => (s.vlanRef === vlanRef ? { ...s, vlanRef: undefined } : s)),
  };
}

// ---------------------------------------------------------------------------
// Subnets
// ---------------------------------------------------------------------------

export function addSubnet(
  data: IpamData,
  input: { siteId: string; cidr: string; description?: string; vlanRef?: string; gateway?: string; id?: string },
): IpamData {
  findSite(data, input.siteId);
  const cidr = parseCidr(required(input.cidr, 'Subnet'));
  const clash = data.subnets.find((s) => cidrsOverlap(subnetCidr(s), cidr));
  if (clash) throw new IpError(`${cidrToString(cidr)} overlaps existing subnet ${clash.cidr}`);

  if (input.vlanRef) {
    const vlan = data.vlans.find((v) => v.id === input.vlanRef);
    if (!vlan) throw new IpError('VLAN not found');
    if (vlan.siteId !== input.siteId) throw new IpError('VLAN belongs to a different site');
  }

  let gateway: string | undefined;
  if (input.gateway?.trim()) {
    const gw = parseIPv4(input.gateway);
    if (!isUsable(cidr, gw)) throw new IpError(`Gateway ${formatIPv4(gw)} is not a usable address in ${cidrToString(cidr)}`);
    gateway = formatIPv4(gw);
  }

  const subnet: Subnet = {
    id: input.id ?? newId('net'),
    siteId: input.siteId,
    vlanRef: input.vlanRef || undefined,
    cidr: cidrToString(cidr),
    description: (input.description ?? '').trim(),
    gateway,
  };
  return { ...data, subnets: [...data.subnets, subnet] };
}

export function removeSubnet(data: IpamData, subnetId: string): IpamData {
  return {
    ...data,
    subnets: data.subnets.filter((s) => s.id !== subnetId),
    assignments: data.assignments.filter((a) => a.subnetId !== subnetId),
  };
}

// ---------------------------------------------------------------------------
// Assignments
// ---------------------------------------------------------------------------

const MAC_RE = /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$|^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/i;

export function addAssignment(
  data: IpamData,
  input: { subnetId: string; ip: string; hostname: string; mac?: string; description?: string; id?: string },
): IpamData {
  const subnet = findSubnet(data, input.subnetId);
  const cidr = subnetCidr(subnet);
  const address = parseIPv4(required(input.ip, 'IP address'));
  const ip = formatIPv4(address);
  if (!isUsable(cidr, address)) throw new IpError(`${ip} is not a usable host address in ${subnet.cidr}`);
  if (subnet.gateway === ip) throw new IpError(`${ip} is reserved as the gateway for ${subnet.cidr}`);
  if (data.assignments.some((a) => a.subnetId === subnet.id && a.ip === ip)) {
    throw new IpError(`${ip} is already assigned`);
  }
  const mac = input.mac?.trim();
  if (mac && !MAC_RE.test(mac)) throw new IpError(`"${mac}" is not a valid MAC address`);

  const assignment: Assignment = {
    id: input.id ?? newId('ip'),
    subnetId: subnet.id,
    ip,
    hostname: required(input.hostname, 'Hostname'),
    mac: mac || undefined,
    description: (input.description ?? '').trim(),
  };
  return { ...data, assignments: [...data.assignments, assignment] };
}

export function removeAssignment(data: IpamData, assignmentId: string): IpamData {
  return { ...data, assignments: data.assignments.filter((a) => a.id !== assignmentId) };
}

/** Lowest usable address that is neither assigned nor the gateway. */
export function nextFreeIp(data: IpamData, subnetId: string): string | null {
  const subnet = findSubnet(data, subnetId);
  const c = subnetCidr(subnet);
  const info = calculateSubnet(c.network, c.prefix);
  const taken = new Set(data.assignments.filter((a) => a.subnetId === subnetId).map((a) => parseIPv4(a.ip)));
  if (subnet.gateway) taken.add(parseIPv4(subnet.gateway));
  for (let a = info.firstHost; a <= info.lastHost; a++) {
    if (!taken.has(a)) return formatIPv4(a);
  }
  return null;
}

export function utilization(data: IpamData, subnetId: string): { used: number; usable: number; percent: number } {
  const subnet = findSubnet(data, subnetId);
  const c = subnetCidr(subnet);
  const usable = calculateSubnet(c.network, c.prefix).usableHosts;
  const used = data.assignments.filter((a) => a.subnetId === subnetId).length + (subnet.gateway ? 1 : 0);
  return { used, usable, percent: usable === 0 ? 0 : (used / usable) * 100 };
}

// ---------------------------------------------------------------------------
// Import / export
// ---------------------------------------------------------------------------

export function exportIpam(data: IpamData): string {
  return JSON.stringify(data, null, 2);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function arr(v: unknown, field: string): Record<string, unknown>[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every(isObj)) throw new IpError(`"${field}" must be an array of objects`);
  return v;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const optStr = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

/**
 * Parse and fully re-validate an exported JSON file by replaying every entity
 * through the same add* functions the UI uses. Bad files fail with a message
 * that names the offending record; nothing partial is returned.
 */
export function importIpam(json: string): IpamData {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new IpError('File is not valid JSON');
  }
  if (!isObj(raw)) throw new IpError('Expected a JSON object with sites, vlans, subnets and assignments');
  if (raw.version !== undefined && raw.version !== 1) throw new IpError(`Unsupported IPAM file version ${String(raw.version)}`);

  let data = emptyIpam();
  const step = (label: string, fn: () => IpamData) => {
    try {
      data = fn();
    } catch (e) {
      throw new IpError(`${label}: ${(e as Error).message}`);
    }
  };

  for (const s of arr(raw.sites, 'sites')) {
    step(`Site "${str(s.name)}"`, () => addSite(data, { id: optStr(s.id), name: str(s.name), location: str(s.location) }));
  }
  for (const v of arr(raw.vlans, 'vlans')) {
    step(`VLAN ${str(v.vlanId)}`, () =>
      addVlan(data, { id: optStr(v.id), siteId: str(v.siteId), vlanId: Number(v.vlanId), name: str(v.name) }),
    );
  }
  for (const n of arr(raw.subnets, 'subnets')) {
    step(`Subnet ${str(n.cidr)}`, () =>
      addSubnet(data, {
        id: optStr(n.id),
        siteId: str(n.siteId),
        cidr: str(n.cidr),
        description: str(n.description),
        vlanRef: optStr(n.vlanRef),
        gateway: optStr(n.gateway),
      }),
    );
  }
  for (const a of arr(raw.assignments, 'assignments')) {
    step(`Assignment ${str(a.ip)}`, () =>
      addAssignment(data, {
        id: optStr(a.id),
        subnetId: str(a.subnetId),
        ip: str(a.ip),
        hostname: str(a.hostname),
        mac: optStr(a.mac),
        description: str(a.description),
      }),
    );
  }

  const ids = [...data.sites, ...data.vlans, ...data.subnets, ...data.assignments].map((x) => x.id);
  if (new Set(ids).size !== ids.length) throw new IpError('File contains duplicate ids');
  return data;
}

/** A small, realistic two-site dataset for demos and screenshots. */
export function sampleIpam(): IpamData {
  let d = emptyIpam();
  d = addSite(d, { id: 'site_hq', name: 'HQ', location: 'Main campus, Building A' });
  d = addSite(d, { id: 'site_dc1', name: 'DC1', location: 'Colocation, Row 4' });
  d = addVlan(d, { id: 'vlan_hq10', siteId: 'site_hq', vlanId: 10, name: 'USERS' });
  d = addVlan(d, { id: 'vlan_hq20', siteId: 'site_hq', vlanId: 20, name: 'VOICE' });
  d = addVlan(d, { id: 'vlan_hq99', siteId: 'site_hq', vlanId: 99, name: 'MGMT' });
  d = addVlan(d, { id: 'vlan_dc100', siteId: 'site_dc1', vlanId: 100, name: 'SERVERS' });
  d = addVlan(d, { id: 'vlan_dc200', siteId: 'site_dc1', vlanId: 200, name: 'OOB-MGMT' });
  d = addSubnet(d, { id: 'net_users', siteId: 'site_hq', vlanRef: 'vlan_hq10', cidr: '10.10.0.0/23', gateway: '10.10.0.1', description: 'Wired + wireless users' });
  d = addSubnet(d, { id: 'net_voice', siteId: 'site_hq', vlanRef: 'vlan_hq20', cidr: '10.10.2.0/24', gateway: '10.10.2.1', description: 'IP phones' });
  d = addSubnet(d, { id: 'net_mgmt', siteId: 'site_hq', vlanRef: 'vlan_hq99', cidr: '10.10.99.0/27', gateway: '10.10.99.1', description: 'Switch/AP management' });
  d = addSubnet(d, { id: 'net_wan', siteId: 'site_hq', cidr: '172.31.255.0/31', description: 'HQ ↔ DC1 point-to-point (RFC 3021)' });
  d = addSubnet(d, { id: 'net_srv', siteId: 'site_dc1', vlanRef: 'vlan_dc100', cidr: '10.20.100.0/24', gateway: '10.20.100.1', description: 'Production servers' });
  d = addSubnet(d, { id: 'net_oob', siteId: 'site_dc1', vlanRef: 'vlan_dc200', cidr: '10.20.200.0/26', gateway: '10.20.200.1', description: 'iDRAC / iLO / PDU out-of-band' });
  const hosts: [string, string, string, string?][] = [
    ['net_mgmt', '10.10.99.2', 'hq-core-sw1', '0011.2233.4401'],
    ['net_mgmt', '10.10.99.3', 'hq-access-sw1', '0011.2233.4402'],
    ['net_mgmt', '10.10.99.10', 'hq-wlc1'],
    ['net_wan', '172.31.255.0', 'hq-rtr1 Gi0/0/0'],
    ['net_wan', '172.31.255.1', 'dc1-rtr1 Gi0/0/0'],
    ['net_srv', '10.20.100.10', 'dc1-esxi01', '00:50:56:aa:01:01'],
    ['net_srv', '10.20.100.11', 'dc1-esxi02', '00:50:56:aa:01:02'],
    ['net_srv', '10.20.100.20', 'dc1-nas01'],
    ['net_oob', '10.20.200.10', 'dc1-esxi01-idrac'],
    ['net_oob', '10.20.200.11', 'dc1-esxi02-idrac'],
    ['net_oob', '10.20.200.50', 'dc1-r4-pdu-a'],
    ['net_oob', '10.20.200.51', 'dc1-r4-pdu-b'],
  ];
  for (const [subnetId, ip, hostname, mac] of hosts) d = addAssignment(d, { subnetId, ip, hostname, mac });
  return d;
}
