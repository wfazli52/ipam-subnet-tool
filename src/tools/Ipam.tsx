import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Badge, Button, Card, Field, PageHeader, ProgressBar, Select, Table, TextInput, cx, td, tdMono } from '../components/ui';
import { downloadFile, useLocalStorage } from '../hooks';
import {
  addAssignment,
  addSite,
  addSubnet,
  addVlan,
  emptyIpam,
  exportIpam,
  importIpam,
  nextFreeIp,
  removeAssignment,
  removeSite,
  removeSubnet,
  removeVlan,
  sampleIpam,
  utilization,
  type IpamData,
} from '../lib/ipam';
import { parseIPv4 } from '../lib/ipv4';

export default function Ipam() {
  const [data, setData] = useLocalStorage<IpamData>('subnetlab:ipam', sampleIpam);
  const [siteId, setSiteId] = useState<string | null>(data.sites[0]?.id ?? null);
  const [subnetId, setSubnetId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const site = data.sites.find((s) => s.id === siteId) ?? data.sites[0] ?? null;
  const subnet = data.subnets.find((s) => s.id === subnetId && s.siteId === site?.id) ?? null;

  /** Apply a pure mutation; surface validation errors instead of throwing. */
  const apply = (fn: (d: IpamData) => IpamData): boolean => {
    try {
      setData(fn(data));
      setNotice(null);
      return true;
    } catch (e) {
      setNotice({ tone: 'err', text: (e as Error).message });
      return false;
    }
  };

  const onImport = async (file: File) => {
    try {
      const imported = importIpam(await file.text());
      setData(imported);
      setSiteId(imported.sites[0]?.id ?? null);
      setSubnetId(null);
      setNotice({
        tone: 'ok',
        text: `Imported ${imported.sites.length} sites, ${imported.vlans.length} VLANs, ${imported.subnets.length} subnets, ${imported.assignments.length} IPs.`,
      });
    } catch (e) {
      setNotice({ tone: 'err', text: `Import failed. Nothing was changed. ${(e as Error).message}` });
    }
  };

  const totals = useMemo(
    () => ({ sites: data.sites.length, vlans: data.vlans.length, subnets: data.subnets.length, ips: data.assignments.length }),
    [data],
  );

  return (
    <>
      <PageHeader
        title="Mini IPAM"
        description="Track sites, VLANs, subnets and IP assignments like a real IP Address Management system. Overlaps, duplicates and out-of-range addresses are rejected. Data is saved in your browser; export to JSON for backup."
      />

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => downloadFile(`ipam-${new Date().toISOString().slice(0, 10)}.json`, exportIpam(data), 'application/json')}>
          ↓ Export JSON
        </Button>
        <Button onClick={() => fileRef.current?.click()}>↑ Import JSON</Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImport(f);
            e.target.value = '';
          }}
        />
        <Button
          variant="ghost"
          onClick={() => {
            if (!data.sites.length || confirm('Replace current data with the sample dataset?')) {
              const s = sampleIpam();
              setData(s);
              setSiteId(s.sites[0].id);
              setSubnetId(null);
            }
          }}
        >
          Load sample
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            if (confirm('Delete all IPAM data in this browser? Export first if you want a backup.')) {
              setData(emptyIpam());
              setSiteId(null);
              setSubnetId(null);
            }
          }}
        >
          Clear all
        </Button>
        <div className="ml-auto flex flex-wrap gap-1.5 text-xs">
          <Badge>{totals.sites} sites</Badge>
          <Badge>{totals.vlans} VLANs</Badge>
          <Badge>{totals.subnets} subnets</Badge>
          <Badge>{totals.ips} IPs</Badge>
        </div>
      </div>

      {notice && (
        <div className="fixed right-4 bottom-4 left-4 z-30 flex items-start gap-2 sm:left-auto sm:max-w-md">
          <div
            role={notice.tone === 'err' ? 'alert' : 'status'}
            className={cx(
              'flex flex-1 items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg',
              notice.tone === 'err'
                ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-950 dark:text-rose-200'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950 dark:text-emerald-200',
            )}
          >
            <span className="flex-1">{notice.text}</span>
            <button onClick={() => setNotice(null)} className="opacity-60 hover:opacity-100" aria-label="Dismiss">
              ×
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[15rem_minmax(0,1fr)]">
        <Card title="Sites" className="xl:self-start">
          <div className="space-y-1">
            {data.sites.length === 0 && <p className="text-sm text-slate-500">No sites yet. Add one below.</p>}
            {data.sites.map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  setSiteId(s.id);
                  setSubnetId(null);
                }}
                className={cx(
                  'w-full rounded-lg px-3 py-2 text-left transition',
                  site?.id === s.id
                    ? 'bg-cyan-50 text-cyan-800 dark:bg-cyan-500/10 dark:text-cyan-200'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50',
                )}
              >
                <div className="text-sm font-medium">{s.name}</div>
                {s.location && <div className="truncate text-xs text-slate-500">{s.location}</div>}
              </button>
            ))}
          </div>
          <InlineForm
            className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800"
            fields={[
              { name: 'name', label: 'New site', placeholder: 'e.g. Branch-01' },
              { name: 'location', label: 'Location', placeholder: 'optional' },
            ]}
            submitLabel="+ Add site"
            onSubmit={(v) => {
              let newId = '';
              const ok = apply((d) => {
                const next = addSite(d, { name: v.name, location: v.location });
                newId = next.sites[next.sites.length - 1].id;
                return next;
              });
              if (ok) setSiteId(newId);
              return ok;
            }}
          />
        </Card>

        <div className="min-w-0 space-y-6">
          {!site ? (
            <Card>
              <p className="text-sm text-slate-500">Create a site to start adding VLANs and subnets, or load the sample data.</p>
            </Card>
          ) : (
            <>
              <SiteView
                key={site.id}
                data={data}
                siteId={site.id}
                selectedSubnet={subnet?.id ?? null}
                onSelectSubnet={setSubnetId}
                apply={apply}
                onRemoveSite={() => {
                  if (confirm(`Delete site "${site.name}" with all its VLANs, subnets and IPs?`)) {
                    apply((d) => removeSite(d, site.id));
                    setSiteId(null);
                    setSubnetId(null);
                  }
                }}
                title={site.name}
                location={site.location}
              />
              {subnet && <SubnetView key={subnet.id} data={data} subnetId={subnet.id} apply={apply} />}
            </>
          )}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------

function SiteView({
  data,
  siteId,
  title,
  location,
  selectedSubnet,
  onSelectSubnet,
  apply,
  onRemoveSite,
}: {
  data: IpamData;
  siteId: string;
  title: string;
  location: string;
  selectedSubnet: string | null;
  onSelectSubnet: (id: string | null) => void;
  apply: (fn: (d: IpamData) => IpamData) => boolean;
  onRemoveSite: () => void;
}) {
  const vlans = data.vlans.filter((v) => v.siteId === siteId).sort((a, b) => a.vlanId - b.vlanId);
  const subnets = data.subnets
    .filter((s) => s.siteId === siteId)
    .sort((a, b) => parseIPv4(a.cidr.split('/')[0]) - parseIPv4(b.cidr.split('/')[0]));
  const [vlanRef, setVlanRef] = useState('');

  return (
    <>
      <Card
        title={title}
        subtitle={location || 'Site'}
        actions={
          <Button variant="danger" onClick={onRemoveSite}>
            Delete site
          </Button>
        }
      >
        <h3 className="mb-2 text-sm font-semibold">VLANs</h3>
        <div className="flex flex-wrap gap-2">
          {vlans.length === 0 && <span className="text-sm text-slate-500">No VLANs.</span>}
          {vlans.map((v) => (
            <span
              key={v.id}
              className="group inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 py-1 pr-1 pl-2.5 text-sm dark:border-slate-700 dark:bg-slate-950/50"
            >
              <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">{v.vlanId}</span>
              <span>{v.name}</span>
              <button
                onClick={() => apply((d) => removeVlan(d, v.id))}
                className="rounded px-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                aria-label={`Remove VLAN ${v.vlanId}`}
                title="Remove VLAN (subnets are kept)"
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <InlineForm
          className="mt-3"
          inline
          fields={[
            { name: 'vlanId', label: 'VLAN ID', placeholder: '1-4094', width: 'w-28', mono: true },
            { name: 'name', label: 'Name', placeholder: 'e.g. USERS' },
          ]}
          submitLabel="+ Add VLAN"
          onSubmit={(v) => apply((d) => addVlan(d, { siteId, vlanId: Number(v.vlanId), name: v.name }))}
        />
      </Card>

      <Card title="Subnets" subtitle="Click a subnet to manage its IP assignments.">
        {subnets.length === 0 ? (
          <p className="mb-4 text-sm text-slate-500">No subnets at this site yet.</p>
        ) : (
          <Table head={['Subnet', 'VLAN', 'Gateway', 'Description', 'Utilization', '']} className="mb-4">
            {subnets.map((s) => {
              const u = utilization(data, s.id);
              const vlan = data.vlans.find((v) => v.id === s.vlanRef);
              return (
                <tr
                  key={s.id}
                  onClick={() => onSelectSubnet(s.id)}
                  className={cx(
                    'cursor-pointer transition',
                    selectedSubnet === s.id ? 'bg-cyan-50 dark:bg-cyan-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40',
                  )}
                >
                  <td className={tdMono + ' font-semibold'}>{s.cidr}</td>
                  <td className={td}>{vlan ? <Badge tone="cyan">{vlan.vlanId} {vlan.name}</Badge> : <span className="text-slate-400">–</span>}</td>
                  <td className={tdMono}>{s.gateway ?? <span className="text-slate-400">–</span>}</td>
                  <td className={td + ' max-w-48 truncate text-slate-600 dark:text-slate-400'}>{s.description}</td>
                  <td className={td + ' w-40'}>
                    <ProgressBar percent={u.percent} label={`${u.used} of ${u.usable} usable addresses in use`} />
                  </td>
                  <td className={td + ' text-right'}>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm(`Delete ${s.cidr} and its IP assignments?`)) {
                          apply((d) => removeSubnet(d, s.id));
                          if (selectedSubnet === s.id) onSelectSubnet(null);
                        }
                      }}
                      className="rounded px-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                      aria-label={`Delete subnet ${s.cidr}`}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
        <InlineForm
          inline
          fields={[
            { name: 'cidr', label: 'Network', placeholder: '10.0.0.0/24', width: 'w-40', mono: true },
            { name: 'gateway', label: 'Gateway', placeholder: 'optional', width: 'w-36', mono: true },
            { name: 'description', label: 'Description', placeholder: 'optional' },
          ]}
          extra={
            <Field label="VLAN" className="w-36">
              <Select value={vlanRef} onChange={(e) => setVlanRef(e.target.value)} aria-label="VLAN for new subnet">
                <option value="">None</option>
                {vlans.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.vlanId} {v.name}
                  </option>
                ))}
              </Select>
            </Field>
          }
          submitLabel="+ Add subnet"
          onSubmit={(v) => apply((d) => addSubnet(d, { siteId, cidr: v.cidr, gateway: v.gateway, description: v.description, vlanRef: vlanRef || undefined }))}
        />
      </Card>
    </>
  );
}

function SubnetView({ data, subnetId, apply }: { data: IpamData; subnetId: string; apply: (fn: (d: IpamData) => IpamData) => boolean }) {
  const subnet = data.subnets.find((s) => s.id === subnetId)!;
  const rows = data.assignments.filter((a) => a.subnetId === subnetId).sort((a, b) => parseIPv4(a.ip) - parseIPv4(b.ip));
  const free = nextFreeIp(data, subnetId);
  const u = utilization(data, subnetId);
  const [prefill, setPrefill] = useState<{ ip: string; n: number } | null>(null);

  return (
    <Card
      title={<span className="font-mono">{subnet.cidr}</span>}
      subtitle={`${u.used} of ${u.usable} usable addresses in use${subnet.gateway ? ' (including gateway)' : ''} · next free: ${free ?? 'none, subnet is full'}`}
    >
      <Table head={['IP address', 'Hostname', 'MAC', 'Description', '']} className="mb-4">
        {subnet.gateway && (
          <tr className="bg-slate-50/70 dark:bg-slate-950/30">
            <td className={tdMono}>{subnet.gateway}</td>
            <td className={td}>
              <Badge tone="amber">Gateway</Badge>
            </td>
            <td className={td} />
            <td className={td + ' text-slate-500'}>Default gateway (reserved)</td>
            <td className={td} />
          </tr>
        )}
        {rows.map((a) => (
          <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td className={tdMono + ' font-semibold'}>{a.ip}</td>
            <td className={td}>{a.hostname}</td>
            <td className={tdMono + ' text-slate-500'}>{a.mac ?? ''}</td>
            <td className={td + ' text-slate-600 dark:text-slate-400'}>{a.description}</td>
            <td className={td + ' text-right'}>
              <button
                onClick={() => apply((d) => removeAssignment(d, a.id))}
                className="rounded px-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10"
                aria-label={`Release ${a.ip}`}
                title="Release IP"
              >
                ×
              </button>
            </td>
          </tr>
        ))}
        {rows.length === 0 && !subnet.gateway && (
          <tr>
            <td className={td + ' text-slate-500'} colSpan={5}>
              No addresses assigned yet.
            </td>
          </tr>
        )}
      </Table>
      <InlineForm
        key={prefill?.n ?? 0}
        inline
        initial={prefill ? { ip: prefill.ip } : undefined}
        fields={[
          { name: 'ip', label: 'IP address', placeholder: free ?? '', width: 'w-36', mono: true },
          { name: 'hostname', label: 'Hostname', placeholder: 'e.g. srv-web01' },
          { name: 'mac', label: 'MAC', placeholder: 'optional', width: 'w-40', mono: true },
          { name: 'description', label: 'Description', placeholder: 'optional' },
        ]}
        extra={
          free && (
            <Button variant="ghost" onClick={() => setPrefill({ ip: free, n: (prefill?.n ?? 0) + 1 })} title="Fill in the next free address">
              Next free
            </Button>
          )
        }
        submitLabel="+ Assign IP"
        onSubmit={(v) => {
          const ok = apply((d) => addAssignment(d, { subnetId, ip: v.ip, hostname: v.hostname, mac: v.mac, description: v.description }));
          // Drop the prefilled IP so the reset form doesn't offer an address that's now taken.
          if (ok && prefill) setPrefill(null);
          return ok;
        }}
      />
    </Card>
  );
}

// ---------------------------------------------------------------------------

interface FieldDef {
  name: string;
  label: string;
  placeholder?: string;
  width?: string;
  mono?: boolean;
}

/** Small uncontrolled form: clears on successful submit, keeps values on validation error. */
function InlineForm({
  fields,
  submitLabel,
  onSubmit,
  inline,
  extra,
  className,
  initial,
}: {
  fields: FieldDef[];
  submitLabel: string;
  onSubmit: (values: Record<string, string>) => boolean;
  inline?: boolean;
  extra?: ReactNode;
  className?: string;
  initial?: Record<string, string>;
}) {
  const handle = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(fields.map((f) => [f.name, String(new FormData(form).get(f.name) ?? '')]));
    if (onSubmit(values)) form.reset();
  };
  return (
    <form onSubmit={handle} className={cx(inline ? 'flex flex-wrap items-end gap-2' : 'space-y-3', className)}>
      {fields.map((f) => (
        <Field key={f.name} label={f.label} className={inline ? cx(f.width ?? 'min-w-32 flex-1') : undefined}>
          <TextInput name={f.name} placeholder={f.placeholder} defaultValue={initial?.[f.name]} className={f.mono ? 'font-mono' : undefined} />
        </Field>
      ))}
      {extra}
      <Button type="submit" variant="primary" className={inline ? '' : 'w-full'}>
        {submitLabel}
      </Button>
    </form>
  );
}
