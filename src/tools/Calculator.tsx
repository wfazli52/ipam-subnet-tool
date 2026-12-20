import { useMemo, useState } from 'react';
import { Card, ErrorBox, Field, PageHeader, Select, Stat, Table, TextInput, cx, tdMono } from '../components/ui';
import {
  calculateSubnet,
  cidrToString,
  formatIPv4,
  parseAddressWithPrefix,
  splitSubnet,
  toBinary,
  toHex,
  type SubnetInfo,
} from '../lib/ipv4';

const EXAMPLES = ['192.168.10.77/26', '172.16.45.200/21', '10.0.0.1/31', '8.8.8.8/32', '10.1.2.3 255.255.240.0'];

export default function Calculator() {
  const [input, setInput] = useState('192.168.10.77/26');
  const [splitPrefix, setSplitPrefix] = useState<number | null>(null);

  const result = useMemo((): { info: SubnetInfo } | { error: string } => {
    try {
      const { address, prefix } = parseAddressWithPrefix(input, 24);
      return { info: calculateSubnet(address, prefix) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [input]);

  const info = 'info' in result ? result.info : null;

  const setPrefix = (p: number) => {
    const addr = input.trim().split(/[\s/]/)[0];
    setInput(`${addr}/${p}`);
  };

  return (
    <>
      <PageHeader
        title="IPv4 Subnet Calculator"
        description="Enter an address with a prefix (/26) or a dotted mask. Results update as you type, including RFC 3021 /31 point-to-point links and /32 host routes."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Card title="Input" className="lg:self-start">
          <Field label="IP address / prefix" error={'error' in result ? result.error : null} hint="e.g. 10.1.2.3/20 or 10.1.2.3 255.255.240.0">
            <TextInput
              value={input}
              onChange={(e) => setInput(e.target.value)}
              invalid={'error' in result}
              className="font-mono text-base"
              aria-label="IP address with prefix"
              autoFocus
            />
          </Field>
          <div className="mt-5">
            <div className="mb-1 flex items-center justify-between text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <span>Prefix length</span>
              <span className="font-mono text-sm text-cyan-700 dark:text-cyan-300">/{info?.prefix ?? '–'}</span>
            </div>
            <input
              type="range"
              min={0}
              max={32}
              value={info?.prefix ?? 24}
              onChange={(e) => setPrefix(Number(e.target.value))}
              className="w-full accent-cyan-600"
              aria-label="Prefix length"
            />
          </div>
          <div className="mt-5">
            <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Try</div>
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => setInput(ex)}
                  className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700 transition hover:bg-cyan-100 hover:text-cyan-800 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-cyan-500/15 dark:hover:text-cyan-300"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        </Card>

        {info ? <Results info={info} /> : <ErrorBox>{'error' in result && result.error}</ErrorBox>}
      </div>

      {info && <BinaryView info={info} />}
      {info && <SplitView info={info} splitPrefix={splitPrefix} setSplitPrefix={setSplitPrefix} />}
    </>
  );
}

function Results({ info }: { info: SubnetInfo }) {
  const noBroadcast = info.broadcast === null;
  return (
    <Card
      title={<span className="font-mono">{info.cidr}</span>}
      subtitle={
        info.prefix === 31
          ? 'Point-to-point link (RFC 3021): both addresses are usable, no network/broadcast.'
          : info.prefix === 32
            ? 'Host route: a single address.'
            : `${info.addressType} · Class ${info.ipClass}`
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Stat label="Network address" value={formatIPv4(info.network)} copy={formatIPv4(info.network)} accent />
        <Stat
          label="Broadcast address"
          value={noBroadcast ? <span className="text-slate-400">N/A</span> : formatIPv4(info.broadcast!)}
          copy={noBroadcast ? undefined : formatIPv4(info.broadcast!)}
          accent
        />
        <Stat label="Usable hosts" value={info.usableHosts.toLocaleString()} />
        <Stat label="First usable" value={formatIPv4(info.firstHost)} copy={formatIPv4(info.firstHost)} />
        <Stat label="Last usable" value={formatIPv4(info.lastHost)} copy={formatIPv4(info.lastHost)} />
        <Stat label="Total addresses" value={info.totalAddresses.toLocaleString()} />
        <Stat label="Subnet mask" value={formatIPv4(info.mask)} copy={formatIPv4(info.mask)} />
        <Stat label="Wildcard mask" value={formatIPv4(info.wildcard)} copy={formatIPv4(info.wildcard)} />
        <Stat label="CIDR" value={`/${info.prefix}`} />
        <Stat label="Address type" value={info.addressType} mono={false} />
        <Stat label="Class" value={info.ipClass} mono={false} />
        <Stat label="Hex address" value={toHex(info.address)} />
      </div>
    </Card>
  );
}

function BinaryRow({ label, value, prefix }: { label: string; value: number | null; prefix: number }) {
  if (value === null) return null;
  const bits = toBinary(value).replace(/\./g, '');
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
      <div className="w-28 shrink-0 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</div>
      <div className="font-mono text-[13px] tracking-wider sm:text-sm">
        {bits.split('').map((b, i) => (
          <span key={i}>
            <span
              className={cx(
                i < prefix ? 'text-cyan-700 dark:text-cyan-300' : 'text-amber-600 dark:text-amber-400',
                i < prefix && 'font-semibold',
              )}
            >
              {b}
            </span>
            {i % 8 === 7 && i < 31 && <span className="text-slate-400">.</span>}
          </span>
        ))}
      </div>
      <div className="font-mono text-xs text-slate-500 sm:ml-auto">{formatIPv4(value)}</div>
    </div>
  );
}

function BinaryView({ info }: { info: SubnetInfo }) {
  return (
    <Card
      className="mt-6"
      title="Binary view"
      subtitle={
        <>
          <span className="font-semibold text-cyan-700 dark:text-cyan-300">{info.prefix} network bits</span> ·{' '}
          <span className="font-semibold text-amber-600 dark:text-amber-400">{32 - info.prefix} host bits</span>. The network address
          is the IP AND the mask; the broadcast sets every host bit to 1.
        </>
      }
    >
      <div className="space-y-2 overflow-x-auto">
        <BinaryRow label="Address" value={info.address} prefix={info.prefix} />
        <BinaryRow label="Mask" value={info.mask} prefix={info.prefix} />
        <BinaryRow label="Wildcard" value={info.wildcard} prefix={info.prefix} />
        <div className="my-1 border-t border-dashed border-slate-200 dark:border-slate-800" />
        <BinaryRow label="Network" value={info.network} prefix={info.prefix} />
        <BinaryRow label="Broadcast" value={info.broadcast} prefix={info.prefix} />
      </div>
    </Card>
  );
}

function SplitView({
  info,
  splitPrefix,
  setSplitPrefix,
}: {
  info: SubnetInfo;
  splitPrefix: number | null;
  setSplitPrefix: (p: number | null) => void;
}) {
  const options = Array.from({ length: 32 - info.prefix }, (_, i) => info.prefix + 1 + i);
  const target = splitPrefix !== null && splitPrefix > info.prefix ? splitPrefix : Math.min(32, info.prefix + 2);
  const LIMIT = 64;
  const split = info.prefix < 32 ? splitSubnet({ network: info.network, prefix: info.prefix }, target, LIMIT) : null;

  return (
    <Card
      className="mt-6"
      title="Split into smaller subnets"
      subtitle="Equal-size subnetting: borrow host bits to create more, smaller networks."
      actions={
        info.prefix < 32 && (
          <Field label="New prefix" className="w-36">
            <Select value={target} onChange={(e) => setSplitPrefix(Number(e.target.value))} aria-label="New prefix">
              {options.map((p) => (
                <option key={p} value={p}>
                  /{p} ({(2 ** (p - info.prefix)).toLocaleString()} nets)
                </option>
              ))}
            </Select>
          </Field>
        )
      }
    >
      {!split ? (
        <p className="text-sm text-slate-500">A /32 cannot be split further.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
            Borrowing <b>{target - info.prefix}</b> bit{target - info.prefix === 1 ? '' : 's'} gives{' '}
            <b>{split.count.toLocaleString()}</b> subnets of /{target}, each with{' '}
            <b>{calculateSubnet(info.network, target).usableHosts.toLocaleString()}</b> usable hosts.
            {split.count > LIMIT && ` Showing the first ${LIMIT}.`}
          </p>
          <Table head={['#', 'Subnet', 'First usable', 'Last usable', 'Broadcast']} className="max-h-96 overflow-y-auto">
            {split.subnets.map((s, i) => {
              const si = calculateSubnet(s.network, s.prefix);
              const mine = info.address >= s.network && info.address <= s.network + si.totalAddresses - 1;
              return (
                <tr key={s.network} className={cx(mine && 'bg-cyan-50 dark:bg-cyan-500/10')}>
                  <td className={tdMono + ' text-slate-400'}>{i}</td>
                  <td className={tdMono + ' font-semibold'}>{cidrToString(s)}</td>
                  <td className={tdMono}>{formatIPv4(si.firstHost)}</td>
                  <td className={tdMono}>{formatIPv4(si.lastHost)}</td>
                  <td className={tdMono}>{si.broadcast === null ? 'N/A' : formatIPv4(si.broadcast)}</td>
                </tr>
              );
            })}
          </Table>
        </>
      )}
    </Card>
  );
}
