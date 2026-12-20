import { formatIPv4, prefixToMask, type VlsmPlan } from './ipv4';

/** RFC 4180 field escaping: quote when the value has a comma, quote or newline. */
export function csvEscape(value: string | number): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: (string | number)[][]): string {
  return [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n';
}

export const VLSM_CSV_HEADERS = [
  'Name',
  'Hosts Needed',
  'Usable Hosts',
  'Spare',
  'Network',
  'Prefix',
  'Subnet Mask',
  'First Usable',
  'Last Usable',
  'Broadcast',
];

export function vlsmToCsv(plan: VlsmPlan): string {
  const rows = plan.allocations.map((a) => [
    a.name,
    a.hostsRequested,
    a.usableHosts,
    a.spare,
    formatIPv4(a.network),
    `/${a.prefix}`,
    formatIPv4(a.mask),
    formatIPv4(a.firstHost),
    formatIPv4(a.lastHost),
    a.broadcast === null ? 'N/A' : formatIPv4(a.broadcast),
  ]);
  for (const f of plan.free) {
    rows.push(['(unallocated)', '', '', '', formatIPv4(f.network), `/${f.prefix}`, formatIPv4(prefixToMask(f.prefix)), '', '', '']);
  }
  return toCsv(VLSM_CSV_HEADERS, rows);
}
