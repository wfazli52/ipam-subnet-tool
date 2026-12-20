import { describe, expect, it } from 'vitest';
import {
  addAssignment,
  addSite,
  addSubnet,
  addVlan,
  emptyIpam,
  exportIpam,
  importIpam,
  nextFreeIp,
  removeSite,
  removeSubnet,
  removeVlan,
  sampleIpam,
  utilization,
  type IpamData,
} from './ipam';

function base(): IpamData {
  let d = addSite(emptyIpam(), { id: 's1', name: 'HQ', location: 'Floor 1' });
  d = addVlan(d, { id: 'v10', siteId: 's1', vlanId: 10, name: 'USERS' });
  d = addSubnet(d, { id: 'n1', siteId: 's1', vlanRef: 'v10', cidr: '10.0.0.0/29', gateway: '10.0.0.1', description: 'users' });
  return d;
}

describe('sites and VLANs', () => {
  it('rejects empty and duplicate site names (case-insensitive)', () => {
    expect(() => addSite(emptyIpam(), { name: '  ' })).toThrow(/required/);
    expect(() => addSite(base(), { name: 'hq' })).toThrow(/already exists/);
  });

  it('validates VLAN ids 1-4094 and uniqueness per site', () => {
    const d = base();
    expect(() => addVlan(d, { siteId: 's1', vlanId: 0, name: 'x' })).toThrow(/1 and 4094/);
    expect(() => addVlan(d, { siteId: 's1', vlanId: 4095, name: 'x' })).toThrow(/1 and 4094/);
    expect(() => addVlan(d, { siteId: 's1', vlanId: 10, name: 'dup' })).toThrow(/already exists/);
    expect(() => addVlan(d, { siteId: 'nope', vlanId: 20, name: 'x' })).toThrow(/Site not found/);
    expect(addVlan(d, { siteId: 's1', vlanId: 4094, name: 'max' }).vlans).toHaveLength(2);

    const d2 = addSite(d, { id: 's2', name: 'Branch' });
    expect(addVlan(d2, { siteId: 's2', vlanId: 10, name: 'USERS' }).vlans).toHaveLength(2);
  });

  it('does not mutate the input', () => {
    const d = base();
    const snapshot = JSON.stringify(d);
    addSite(d, { name: 'Other' });
    addVlan(d, { siteId: 's1', vlanId: 20, name: 'x' });
    expect(JSON.stringify(d)).toBe(snapshot);
  });
});

describe('subnets', () => {
  it('rejects overlaps, host bits and bad gateways', () => {
    const d = base();
    expect(() => addSubnet(d, { siteId: 's1', cidr: '10.0.0.0/24' })).toThrow(/overlaps existing subnet 10\.0\.0\.0\/29/);
    expect(() => addSubnet(d, { siteId: 's1', cidr: '10.0.0.4/30' })).toThrow(/overlaps/);
    expect(() => addSubnet(d, { siteId: 's1', cidr: '10.0.1.5/24' })).toThrow(/host bits/);
    expect(() => addSubnet(d, { siteId: 's1', cidr: '10.0.1.0/24', gateway: '10.0.1.0' })).toThrow(/not a usable/);
    expect(() => addSubnet(d, { siteId: 's1', cidr: '10.0.1.0/24', gateway: '10.0.1.255' })).toThrow(/not a usable/);
    expect(() => addSubnet(d, { siteId: 's1', cidr: '10.0.1.0/24', gateway: '10.0.2.1' })).toThrow(/not a usable/);
    expect(() => addSubnet(d, { siteId: 's1', cidr: '10.0.1.0/24', vlanRef: 'missing' })).toThrow(/VLAN not found/);
  });

  it('allows adjacent subnets and VLANs only from the same site', () => {
    let d = addSubnet(base(), { siteId: 's1', cidr: '10.0.0.8/29' });
    expect(d.subnets).toHaveLength(2);
    d = addSite(d, { id: 's2', name: 'DC' });
    expect(() => addSubnet(d, { siteId: 's2', cidr: '10.9.0.0/24', vlanRef: 'v10' })).toThrow(/different site/);
  });

  it('accepts /31 and /32 subnets with a gateway on a usable address', () => {
    let d = addSubnet(base(), { siteId: 's1', cidr: '10.1.0.0/31', gateway: '10.1.0.0' });
    d = addSubnet(d, { siteId: 's1', cidr: '10.2.0.1/32' });
    expect(d.subnets.map((s) => s.cidr)).toContain('10.2.0.1/32');
  });
});

describe('assignments', () => {
  it('only allows usable, unique, non-gateway addresses inside the subnet', () => {
    const d = addAssignment(base(), { subnetId: 'n1', ip: '10.0.0.2', hostname: 'pc1' });
    expect(() => addAssignment(d, { subnetId: 'n1', ip: '10.0.0.2', hostname: 'pc2' })).toThrow(/already assigned/);
    expect(() => addAssignment(d, { subnetId: 'n1', ip: '10.0.0.1', hostname: 'x' })).toThrow(/gateway/);
    expect(() => addAssignment(d, { subnetId: 'n1', ip: '10.0.0.0', hostname: 'x' })).toThrow(/not a usable/);
    expect(() => addAssignment(d, { subnetId: 'n1', ip: '10.0.0.7', hostname: 'x' })).toThrow(/not a usable/);
    expect(() => addAssignment(d, { subnetId: 'n1', ip: '10.0.0.9', hostname: 'x' })).toThrow(/not a usable/);
    expect(() => addAssignment(d, { subnetId: 'n1', ip: 'bad', hostname: 'x' })).toThrow();
    expect(() => addAssignment(d, { subnetId: 'n1', ip: '10.0.0.3', hostname: '' })).toThrow(/Hostname/);
    expect(() => addAssignment(d, { subnetId: 'n1', ip: '10.0.0.3', hostname: 'x', mac: 'zz' })).toThrow(/MAC/);
    expect(() => addAssignment(d, { subnetId: 'nope', ip: '10.0.0.3', hostname: 'x' })).toThrow(/Subnet not found/);
  });

  it('normalises the IP and accepts all three MAC notations', () => {
    let d = base();
    d = addAssignment(d, { subnetId: 'n1', ip: ' 10.0.0.3 ', hostname: 'a', mac: '00:11:22:33:44:55' });
    d = addAssignment(d, { subnetId: 'n1', ip: '10.0.0.4', hostname: 'b', mac: '00-11-22-33-44-56' });
    d = addAssignment(d, { subnetId: 'n1', ip: '10.0.0.5', hostname: 'c', mac: '0011.2233.4457' });
    expect(d.assignments[0].ip).toBe('10.0.0.3');
  });

  it('allows both addresses of a /31', () => {
    let d = addSubnet(base(), { id: 'p2p', siteId: 's1', cidr: '10.1.0.0/31' });
    d = addAssignment(d, { subnetId: 'p2p', ip: '10.1.0.0', hostname: 'r1' });
    d = addAssignment(d, { subnetId: 'p2p', ip: '10.1.0.1', hostname: 'r2' });
    expect(nextFreeIp(d, 'p2p')).toBeNull();
    expect(utilization(d, 'p2p').percent).toBe(100);
  });

  it('finds the next free IP skipping gateway and used addresses', () => {
    let d = base();
    expect(nextFreeIp(d, 'n1')).toBe('10.0.0.2');
    d = addAssignment(d, { subnetId: 'n1', ip: '10.0.0.2', hostname: 'a' });
    d = addAssignment(d, { subnetId: 'n1', ip: '10.0.0.4', hostname: 'b' });
    expect(nextFreeIp(d, 'n1')).toBe('10.0.0.3');
    for (const ip of ['10.0.0.3', '10.0.0.5', '10.0.0.6']) d = addAssignment(d, { subnetId: 'n1', ip, hostname: ip });
    expect(nextFreeIp(d, 'n1')).toBeNull();
  });

  it('reports utilization including the gateway', () => {
    const d = addAssignment(base(), { subnetId: 'n1', ip: '10.0.0.2', hostname: 'a' });
    expect(utilization(d, 'n1')).toEqual({ used: 2, usable: 6, percent: (2 / 6) * 100 });
  });
});

describe('removal cascades', () => {
  it('removing a site removes its VLANs, subnets and assignments', () => {
    let d = addAssignment(base(), { subnetId: 'n1', ip: '10.0.0.2', hostname: 'a' });
    d = addSite(d, { id: 's2', name: 'Other' });
    d = removeSite(d, 's1');
    expect(d.sites.map((s) => s.id)).toEqual(['s2']);
    expect(d.vlans).toEqual([]);
    expect(d.subnets).toEqual([]);
    expect(d.assignments).toEqual([]);
  });

  it('removing a subnet removes its assignments', () => {
    const d = removeSubnet(addAssignment(base(), { subnetId: 'n1', ip: '10.0.0.2', hostname: 'a' }), 'n1');
    expect(d.assignments).toEqual([]);
  });

  it('removing a VLAN unbinds but keeps its subnets', () => {
    const d = removeVlan(base(), 'v10');
    expect(d.vlans).toEqual([]);
    expect(d.subnets[0].vlanRef).toBeUndefined();
  });
});

describe('import / export', () => {
  it('round-trips the sample dataset', () => {
    const sample = sampleIpam();
    expect(sample.sites.length).toBe(2);
    expect(sample.assignments.length).toBeGreaterThan(5);
    expect(importIpam(exportIpam(sample))).toEqual(sample);
  });

  it('treats missing arrays as empty', () => {
    expect(importIpam('{"sites":[{"id":"a","name":"A"}]}').sites).toHaveLength(1);
    expect(importIpam('{}')).toEqual(emptyIpam());
  });

  it('rejects malformed files with a message naming the bad record', () => {
    expect(() => importIpam('not json')).toThrow(/not valid JSON/);
    expect(() => importIpam('[]')).toThrow(/Expected a JSON object/);
    expect(() => importIpam('{"version":2}')).toThrow(/version/);
    expect(() => importIpam('{"sites":"nope"}')).toThrow(/must be an array/);
    expect(() => importIpam('{"sites":[1,2]}')).toThrow(/must be an array of objects/);

    const bad = JSON.parse(exportIpam(sampleIpam()));
    bad.subnets.push({ id: 'evil', siteId: 'site_hq', cidr: '10.10.1.0/24', description: '' });
    expect(() => importIpam(JSON.stringify(bad))).toThrow(/Subnet 10\.10\.1\.0\/24: .*overlaps/);

    const orphan = JSON.parse(exportIpam(sampleIpam()));
    orphan.assignments.push({ id: 'x', subnetId: 'ghost', ip: '1.1.1.1', hostname: 'x' });
    expect(() => importIpam(JSON.stringify(orphan))).toThrow(/Subnet not found/);
  });

  it('rejects duplicate ids', () => {
    const dup = {
      sites: [{ id: 'a', name: 'A' }],
      vlans: [{ id: 'a', siteId: 'a', vlanId: 1, name: 'v' }],
    };
    expect(() => importIpam(JSON.stringify(dup))).toThrow(/duplicate ids/);
  });
});
