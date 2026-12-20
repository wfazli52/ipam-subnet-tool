import { useMemo } from 'react';
import { Badge, Button, Card, ErrorBox, Field, PageHeader, Stat, Table, TextInput, cx, td, tdMono } from '../components/ui';
import { downloadFile, useLocalStorage } from '../hooks';
import { vlsmToCsv } from '../lib/csv';
import { blockSize, cidrToString, formatIPv4, planVlsm, type VlsmPlan } from '../lib/ipv4';

interface Row {
  id: number;
  name: string;
  hosts: string;
}

const DEFAULT_ROWS: Row[] = [
  { id: 1, name: 'Engineering', hosts: '100' },
  { id: 2, name: 'Sales', hosts: '50' },
  { id: 3, name: 'Management', hosts: '10' },
  { id: 4, name: 'WAN link R1-R2', hosts: '2' },
];

const PALETTE = ['bg-cyan-500', 'bg-violet-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500', 'bg-sky-500', 'bg-lime-500', 'bg-fuchsia-500'];

export default function Vlsm() {
  const [block, setBlock] = useLocalStorage('subnetlab:vlsm:block', '192.168.1.0/24');
  const [rows, setRows] = useLocalStorage<Row[]>('subnetlab:vlsm:rows', DEFAULT_ROWS);
  const [allow31, setAllow31] = useLocalStorage('subnetlab:vlsm:allow31', false);

  const result = useMemo((): { plan: VlsmPlan } | { error: string } => {
    try {
      const requests = rows.map((r, i) => {
        const hosts = r.hosts.trim() === '' ? NaN : Number(r.hosts);
        if (!Number.isInteger(hosts) || hosts < 1) throw new Error(`Row ${i + 1}: enter a whole number of hosts (1 or more)`);
        return { name: r.name, hosts };
      });
      return { plan: planVlsm(block, requests, { allowSlash31: allow31 }) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [block, rows, allow31]);

  const update = (id: number, patch: Partial<Row>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const addRow = () => setRows([...rows, { id: Math.max(0, ...rows.map((r) => r.id)) + 1, name: '', hosts: '' }]);
  const plan = 'plan' in result ? result.plan : null;

  return (
    <>
      <PageHeader
        title="VLSM Planner"
        description="Variable Length Subnet Masking: give each network only the space it needs. Requirements are sorted largest-first and carved out of the block so every subnet lands on its own boundary."
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
        <Card title="Requirements" className="xl:self-start">
          <Field label="Address block" hint="The network you're dividing up, e.g. 10.0.0.0/22">
            <TextInput value={block} onChange={(e) => setBlock(e.target.value)} className="font-mono" aria-label="Address block" />
          </Field>
          <div className="mt-4 space-y-2">
            <div className="grid grid-cols-[1fr_5.5rem_2rem] gap-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <span>Subnet name</span>
              <span>Hosts</span>
              <span />
            </div>
            {rows.map((r, i) => (
              <div key={r.id} className="grid grid-cols-[1fr_5.5rem_2rem] gap-2">
                <TextInput value={r.name} placeholder={`Subnet ${i + 1}`} onChange={(e) => update(r.id, { name: e.target.value })} aria-label={`Name for row ${i + 1}`} />
                <TextInput
                  value={r.hosts}
                  inputMode="numeric"
                  onChange={(e) => update(r.id, { hosts: e.target.value.replace(/[^\d]/g, '') })}
                  className="font-mono"
                  aria-label={`Hosts for row ${i + 1}`}
                />
                <button
                  onClick={() => setRows(rows.filter((x) => x.id !== r.id))}
                  disabled={rows.length === 1}
                  className="rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:hover:bg-rose-500/10"
                  aria-label={`Remove row ${i + 1}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button onClick={addRow}>+ Add subnet</Button>
            <Button variant="ghost" onClick={() => { setRows(DEFAULT_ROWS); setBlock('192.168.1.0/24'); }}>
              Reset example
            </Button>
          </div>
          <label className="mt-4 flex items-start gap-2 text-sm text-slate-600 dark:text-slate-400">
            <input type="checkbox" checked={allow31} onChange={(e) => setAllow31(e.target.checked)} className="mt-0.5 accent-cyan-600" />
            <span>
              Use <b>/31</b> for 2-host point-to-point links (RFC 3021) instead of /30
            </span>
          </label>
        </Card>

        <div className="min-w-0 space-y-6">
          {'error' in result && <ErrorBox>{result.error}</ErrorBox>}
          {plan && <PlanView plan={plan} />}
        </div>
      </div>
    </>
  );
}

function PlanView({ plan }: { plan: VlsmPlan }) {
  const total = blockSize(plan.block.prefix);
  const wasted = plan.allocations.reduce((s, a) => s + a.spare, 0);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Block" value={cidrToString(plan.block)} accent />
        <Stat label="Subnets" value={plan.allocations.length} />
        <Stat label="Allocated" value={`${plan.allocatedAddresses.toLocaleString()} / ${total.toLocaleString()}`} />
        <Stat label="Utilization" value={`${plan.utilization.toFixed(1)}%`} />
      </div>

      <Card title="Address space map" subtitle="Each bar segment is one allocation, drawn to scale. Hatched space is still free.">
        <div
          className="flex h-10 w-full overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
          style={{ backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 6px, rgba(148,163,184,.18) 6px 12px)' }}
        >
          {plan.allocations.map((a, i) => (
            <div
              key={a.network}
              className={cx(PALETTE[i % PALETTE.length], 'h-full border-r border-white/60 last:border-r-0 dark:border-slate-900/60')}
              style={{ width: `${(blockSize(a.prefix) / total) * 100}%` }}
              title={`${a.name}: ${formatIPv4(a.network)}/${a.prefix}`}
            />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
          {plan.allocations.map((a, i) => (
            <span key={a.network} className="inline-flex items-center gap-1.5">
              <span className={cx('h-2.5 w-2.5 rounded-sm', PALETTE[i % PALETTE.length])} />
              {a.name} <span className="font-mono text-slate-500">/{a.prefix}</span>
            </span>
          ))}
        </div>
      </Card>

      <Card
        title="Allocation table"
        subtitle={`${wasted.toLocaleString()} spare host addresses across all subnets (room to grow).`}
        actions={
          <Button
            variant="primary"
            onClick={() => downloadFile(`vlsm-${cidrToString(plan.block).replace(/[./]/g, '_')}.csv`, vlsmToCsv(plan), 'text/csv;charset=utf-8')}
          >
            ↓ Export CSV
          </Button>
        }
      >
        <Table head={['Name', 'Needed', 'Usable', 'Network', 'Mask', 'First usable', 'Last usable', 'Broadcast']}>
          {plan.allocations.map((a, i) => (
            <tr key={a.network} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
              <td className={td}>
                <span className="inline-flex items-center gap-2 font-medium">
                  <span className={cx('h-2.5 w-2.5 rounded-sm', PALETTE[i % PALETTE.length])} />
                  {a.name}
                </span>
              </td>
              <td className={tdMono}>{a.hostsRequested}</td>
              <td className={tdMono}>
                {a.usableHosts} <span className="text-xs text-slate-400">(+{a.spare})</span>
              </td>
              <td className={tdMono + ' font-semibold'}>
                {formatIPv4(a.network)}/{a.prefix}
              </td>
              <td className={tdMono}>{formatIPv4(a.mask)}</td>
              <td className={tdMono}>{formatIPv4(a.firstHost)}</td>
              <td className={tdMono}>{formatIPv4(a.lastHost)}</td>
              <td className={tdMono}>{a.broadcast === null ? 'N/A' : formatIPv4(a.broadcast)}</td>
            </tr>
          ))}
        </Table>
        {plan.free.length > 0 && (
          <div className="mt-4 text-sm">
            <span className="mr-2 text-slate-500 dark:text-slate-400">Free space:</span>
            <span className="inline-flex flex-wrap gap-1.5">
              {plan.free.map((f) => (
                <Badge key={f.network} tone="emerald">
                  <span className="font-mono">{cidrToString(f)}</span>
                </Badge>
              ))}
            </span>
          </div>
        )}
      </Card>
    </>
  );
}
