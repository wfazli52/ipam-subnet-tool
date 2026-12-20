import { useMemo, useState } from 'react';
import { Badge, Card, CopyButton, ErrorBox, Field, PageHeader, Stat, Table, td, tdMono } from '../components/ui';
import { cidrToString, formatIPv4, parseCidrList, prefixToMask, prefixToWildcard, toBinary, type Cidr, type SummaryResult, summarize } from '../lib/ipv4';

const EXAMPLES: { label: string; text: string }[] = [
  { label: 'Four contiguous /24s', text: '172.16.0.0/24\n172.16.1.0/24\n172.16.2.0/24\n172.16.3.0/24' },
  { label: 'Gap (over-summarised)', text: '192.168.1.0/24\n192.168.3.0/24' },
  { label: 'Misaligned run', text: '10.0.1.0/24\n10.0.2.0/24\n10.0.3.0/24\n10.0.4.0/24' },
  { label: 'Mixed sizes', text: '10.10.0.0/23\n10.10.2.0/24\n10.10.3.0/25\n10.10.3.128/25' },
];

export default function Summarize() {
  const [text, setText] = useState(EXAMPLES[0].text);
  const [strict, setStrict] = useState(true);

  const result = useMemo((): { inputs: Cidr[]; r: SummaryResult } | { error: string } => {
    try {
      const inputs = parseCidrList(text, strict);
      return { inputs, r: summarize(inputs) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [text, strict]);

  return (
    <>
      <PageHeader
        title="Route Summarization / Supernetting"
        description="Combine many networks into fewer routes to shrink routing tables. See the single summary route, whether it over-covers, and the exact minimal set of prefixes."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <Card title="Networks" className="lg:self-start">
          <Field label="One network per line (or comma separated)">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={9}
              spellCheck={false}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm shadow-sm outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-200 dark:border-slate-700 dark:bg-slate-950 dark:focus:ring-cyan-500/30"
              aria-label="Networks to summarize"
            />
          </Field>
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
            <input type="checkbox" checked={!strict} onChange={(e) => setStrict(!e.target.checked)} className="accent-cyan-600" />
            Auto-correct entries with host bits set
          </label>
          <div className="mt-4 mb-2 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">Examples</div>
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                onClick={() => setText(ex.text)}
                className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700 transition hover:bg-cyan-100 hover:text-cyan-800 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-cyan-500/15 dark:hover:text-cyan-300"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </Card>

        <div className="min-w-0 space-y-6">
          {'error' in result ? <ErrorBox>{result.error}</ErrorBox> : <SummaryView inputs={result.inputs} r={result.r} />}
        </div>
      </div>
    </>
  );
}

function SummaryView({ inputs, r }: { inputs: Cidr[]; r: SummaryResult }) {
  const s = r.summary;
  const net = formatIPv4(s.network);
  const mask = formatIPv4(prefixToMask(s.prefix));
  const config = [
    `! Static summary toward the networks (discard route prevents loops)`,
    `ip route ${net} ${mask} Null0`,
    `! OSPF inter-area summary on an ABR`,
    `router ospf 1`,
    ` area 1 range ${net} ${mask}`,
    `! EIGRP interface summary`,
    `interface GigabitEthernet0/0`,
    ` ip summary-address eigrp 100 ${net} ${mask}`,
  ].join('\n');

  const sorted = [...inputs].sort((a, b) => a.network - b.network);

  return (
    <>
      <Card
        title="Summary route"
        subtitle="The smallest single prefix that contains every input network."
        actions={r.exact ? <Badge tone="emerald">Exact: no extra space</Badge> : <Badge tone="amber">Over-summarised</Badge>}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Summary" value={cidrToString(s)} copy={cidrToString(s)} accent />
          <Stat label="Mask" value={mask} copy={mask} />
          <Stat label="Wildcard" value={formatIPv4(prefixToWildcard(s.prefix))} />
          <Stat label="Input addresses" value={r.inputAddresses.toLocaleString()} />
        </div>
        {!r.exact && (
          <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            This summary also covers <b>{r.extraAddresses.toLocaleString()}</b> addresses that are not in your list. Advertising it
            could attract traffic for networks you don't have. Use the exact aggregation below if that matters.
          </p>
        )}
      </Card>

      <Card title="Exact aggregation" subtitle="Fewest prefixes that cover exactly the same addresses (overlaps and duplicates merged).">
        <div className="flex flex-wrap gap-2">
          {r.aggregated.map((c) => (
            <span key={c.network} className="group inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-sm dark:border-slate-700 dark:bg-slate-950/50">
              {cidrToString(c)}
              <CopyButton text={cidrToString(c)} />
            </span>
          ))}
        </div>
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
          {inputs.length} input{inputs.length === 1 ? '' : 's'} → {r.aggregated.length} route{r.aggregated.length === 1 ? '' : 's'}
        </p>
      </Card>

      <Card title="How it works" subtitle="Write the networks in binary and count the matching leading bits. That count is the summary prefix.">
        <Table head={['Network', 'Binary (matching bits highlighted)']}>
          {[...sorted, s].map((c, i) => {
            const bits = toBinary(c.network);
            let seen = 0;
            const isSummary = i === sorted.length;
            return (
              <tr key={i} className={isSummary ? 'bg-cyan-50 font-semibold dark:bg-cyan-500/10' : ''}>
                <td className={tdMono}>{isSummary ? `= ${cidrToString(c)}` : cidrToString(c)}</td>
                <td className={td + ' font-mono text-[13px] tracking-wider'}>
                  {bits.split('').map((ch, j) => {
                    if (ch === '.') return <span key={j} className="text-slate-400">.</span>;
                    const inPrefix = seen++ < s.prefix;
                    return (
                      <span key={j} className={inPrefix ? 'text-cyan-700 dark:text-cyan-300' : 'text-slate-400 dark:text-slate-600'}>
                        {ch}
                      </span>
                    );
                  })}
                </td>
              </tr>
            );
          })}
        </Table>
      </Card>

      <Card title="Cisco IOS examples" actions={<CopyButton text={config} label="Copy config" />} className="group">
        <pre className="overflow-x-auto rounded-lg bg-slate-950 p-4 font-mono text-[13px] leading-relaxed text-slate-200">
          {config.split('\n').map((l, i) => (
            <div key={i} className={l.startsWith('!') ? 'text-slate-500' : ''}>
              {l}
            </div>
          ))}
        </pre>
      </Card>
    </>
  );
}
