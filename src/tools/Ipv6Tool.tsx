import { useMemo, useState } from 'react';
import { Button, Card, ErrorBox, Field, PageHeader, Select, Stat, Table, TextInput, tdMono } from '../components/ui';
import { calculateIPv6, compressIPv6, eui64, expandIPv6, ipv6CidrToString, splitIPv6, type Ipv6Info } from '../lib/ipv6';

const EXAMPLES = ['2001:db8:abcd:12::1/48', '2001:0DB8:0000:0000:0000:FF00:0042:8329/64', 'fe80::202:b3ff:fe1e:8329/64', 'fd00:10:20::/56', '::ffff:192.0.2.1/128'];

/** 1208925819614629174706176 -> "1,208,925,819,614,629,174,706,176" */
function fmtBig(n: bigint): string {
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function pow2(n: bigint): string {
  let bits = 0;
  let x = n;
  while (x > 1n) {
    x >>= 1n;
    bits++;
  }
  return `2^${bits}`;
}

export default function Ipv6Tool() {
  const [input, setInput] = useState(EXAMPLES[0]);

  const result = useMemo((): { info: Ipv6Info } | { error: string } => {
    try {
      const s = input.trim();
      return { info: calculateIPv6(s.includes('/') ? s : `${s}/64`) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [input]);

  return (
    <>
      <PageHeader
        title="IPv6 Calculator"
        description="Expand and compress addresses (RFC 5952), identify the address type, split prefixes into /64 LANs, and build SLAAC EUI-64 interface IDs."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <Card title="Input" className="lg:self-start">
          <Field label="IPv6 address / prefix" error={'error' in result ? result.error : null} hint="Prefix defaults to /64 if omitted">
            <TextInput value={input} onChange={(e) => setInput(e.target.value)} invalid={'error' in result} className="font-mono" aria-label="IPv6 address" />
          </Field>
          <div className="mt-4 mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Try</div>
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                onClick={() => setInput(ex)}
                className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs break-all text-slate-700 transition hover:bg-cyan-100 hover:text-cyan-800 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-cyan-500/15 dark:hover:text-cyan-300"
              >
                {ex}
              </button>
            ))}
          </div>
        </Card>
        <div className="min-w-0">{'info' in result ? <Info info={result.info} /> : <ErrorBox>{result.error}</ErrorBox>}</div>
      </div>
      {'info' in result && <SplitCard info={result.info} />}
      <Eui64Card />
    </>
  );
}

function Info({ info }: { info: Ipv6Info }) {
  return (
    <Card title={<span className="font-mono break-all">{info.cidr}</span>} subtitle={info.type}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Stat label="Compressed (RFC 5952)" value={info.compressed} copy={info.compressed} accent />
        <Stat label="Expanded" value={info.expanded} copy={info.expanded} />
        <Stat label="Network (prefix)" value={info.networkCompressed} copy={info.networkCompressed} />
        <Stat label="Last address" value={info.lastCompressed} copy={info.lastCompressed} />
        <Stat label="Addresses in prefix" value={<>{fmtBig(info.totalAddresses)} <span className="text-xs font-normal text-slate-500">({pow2(info.totalAddresses)})</span></>} />
        <Stat
          label="/64 subnets available"
          value={info.slash64Count === null ? <span className="text-slate-400">Longer than /64</span> : fmtBig(info.slash64Count)}
        />
      </div>
    </Card>
  );
}

const PAGE = 16;

function SplitCard({ info }: { info: Ipv6Info }) {
  const [target, setTarget] = useState(64);
  const [page, setPage] = useState(0n);
  const newPrefix = Math.max(target, info.prefix);
  const options = [48, 52, 56, 60, 64, 80, 96, 112, 120, 124, 126, 127, 128].filter((p) => p >= info.prefix);

  const P = BigInt(PAGE);
  const pages = ((1n << BigInt(newPrefix - info.prefix)) + P - 1n) / P;
  // The input may have changed since the page was chosen: clamp it.
  const curPage = page < pages ? page : 0n;
  let split: ReturnType<typeof splitIPv6> | null = null;
  let error: string | null = null;
  try {
    split = splitIPv6({ network: info.network, prefix: info.prefix }, newPrefix, PAGE, curPage * P);
  } catch (e) {
    error = (e as Error).message;
  }

  return (
    <Card
      className="mt-6"
      title="Split prefix"
      subtitle="Every IPv6 LAN should be a /64 (SLAAC needs a 64-bit interface ID). A /48 site gives 65,536 of them."
      actions={
        <Field label="Into" className="w-28">
          <Select value={newPrefix} onChange={(e) => { setTarget(Number(e.target.value)); setPage(0n); }} aria-label="Split into prefix">
            {options.map((p) => (
              <option key={p} value={p}>
                /{p}
              </option>
            ))}
          </Select>
        </Field>
      }
    >
      {error && <ErrorBox>{error}</ErrorBox>}
      {split && (
        <>
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
            <b>{fmtBig(split.count)}</b> subnet{split.count === 1n ? '' : 's'} of /{newPrefix} in {info.cidr}.
          </p>
          <Table head={['#', 'Subnet']}>
            {split.subnets.map((s, i) => (
              <tr key={s.network.toString()}>
                <td className={tdMono + ' text-slate-400'}>{fmtBig(curPage * BigInt(PAGE) + BigInt(i))}</td>
                <td className={tdMono + ' font-semibold'}>{ipv6CidrToString(s)}</td>
              </tr>
            ))}
          </Table>
          {pages > 1n && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <Button onClick={() => setPage(0n)} disabled={curPage === 0n}>« First</Button>
              <Button onClick={() => setPage(curPage - 1n)} disabled={curPage === 0n}>‹ Prev</Button>
              <span className="px-2 text-slate-500">
                Page {fmtBig(curPage + 1n)} of {fmtBig(pages)}
              </span>
              <Button onClick={() => setPage(curPage + 1n)} disabled={curPage + 1n >= pages}>Next ›</Button>
              <Button onClick={() => setPage(pages - 1n)} disabled={curPage + 1n >= pages}>Last »</Button>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function Eui64Card() {
  const [mac, setMac] = useState('00:1A:2B:3C:4D:5E');
  const [prefix, setPrefix] = useState('2001:db8:acad:1::/64');
  let out: { interfaceId: string; address?: string } | null = null;
  let error: string | null = null;
  try {
    out = eui64(mac, prefix.trim() ? prefix : undefined);
  } catch (e) {
    error = (e as Error).message;
  }
  return (
    <Card className="mt-6" title="EUI-64 interface ID" subtitle="Split the MAC in half, insert FFFE, and flip the 7th bit (universal/local) of the first byte.">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="MAC address" hint="aa:bb:cc:dd:ee:ff, aa-bb-…, or Cisco aabb.ccdd.eeff">
          <TextInput value={mac} onChange={(e) => setMac(e.target.value)} className="font-mono" aria-label="MAC address" />
        </Field>
        <Field label="/64 prefix (optional)">
          <TextInput value={prefix} onChange={(e) => setPrefix(e.target.value)} className="font-mono" aria-label="IPv6 /64 prefix" />
        </Field>
      </div>
      <div className="mt-4">
        {error ? (
          <ErrorBox>{error}</ErrorBox>
        ) : (
          out && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Stat label="Interface ID" value={out.interfaceId} copy={out.interfaceId} />
              {out.address && <Stat label="SLAAC address" value={out.address} copy={out.address} accent />}
              {out.address && <Stat label="Expanded" value={expandIPv6(out.address)} />}
              {out.address && <Stat label="Link-local" value={compressIPv6(`fe80::${out.interfaceId}`)} />}
            </div>
          )
        )}
      </div>
    </Card>
  );
}
