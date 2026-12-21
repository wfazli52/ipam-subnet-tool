# SubnetLab: IP Planning Toolkit

[![CI](https://github.com/wfazli52/ipam-subnet-tool/actions/workflows/ci.yml/badge.svg)](https://github.com/wfazli52/ipam-subnet-tool/actions/workflows/ci.yml)

A fast, fully client-side toolkit for IPv4/IPv6 subnetting, VLSM design, route summarization and lightweight IP address management (IPAM), plus a CCNA-style subnetting practice quiz.

Built with **React + TypeScript + Vite + Tailwind CSS**. All the IP math lives in a pure, framework-free TypeScript module covered by **202 Vitest unit tests (~99% line coverage)**. No backend: it runs entirely in the browser and deploys free on Vercel.

**Live demo:** [ipam-subnet-tool.vercel.app](https://ipam-subnet-tool.vercel.app)

![Subnet calculator](docs/screenshots/calculator.jpg)

---

## Features

| Tool | What it does |
| --- | --- |
| **IPv4 Subnet Calculator** | Network, broadcast, first/last usable, mask, wildcard, host counts, class, address type (RFC 1918, CGNAT, APIPA, loopback, documentation…), hex, and a colour-coded **binary view** of network vs host bits. Accepts `/prefix` or a dotted mask. Handles **/31 (RFC 3021)** and **/32** correctly. Includes an equal-size **subnet splitter**. |
| **VLSM Planner** | Enter a block and host requirements; get an aligned, largest-first allocation table with spare capacity, a to-scale **address-space map**, the leftover free blocks, and **CSV export**. Optional /31 for point-to-point links. |
| **Route Summarization** | Finds the single summary route, flags **over-summarisation** (extra address space), computes the exact minimal aggregation, explains the matching-bits method in binary, and shows example Cisco IOS config (static to Null0, OSPF `area range`, EIGRP `summary-address`). |
| **IPv6 Calculator** | RFC 5952 compression and full expansion, address-type detection (GUA, ULA, link-local, multicast, documentation, IPv4-mapped…), prefix ranges with BigInt maths, paginated **/64 splitting**, and **EUI-64** interface-ID generation from a MAC. |
| **Mini IPAM** | Sites → VLANs → Subnets → IP assignments, saved in `localStorage`. Rejects overlapping subnets, invalid VLAN IDs (1–4094), out-of-range, network/broadcast, duplicate or gateway addresses. Shows per-subnet utilization and the **next free IP**. **JSON import/export**; imports are fully re-validated. Ships with a two-site sample dataset. |
| **Practice Quiz** | Unlimited CCNA-style questions (network/broadcast/host range, usable hosts, masks, wildcards, prefix-for-N-hosts, subnet counts) with lenient answer checking, worked explanations using the block-size ("magic number") method, per-topic stats and streaks. |

Also included: dark/light mode (follows the OS by default), a responsive layout from phone to desktop, linkable tabs (`#/vlsm`), and copy-to-clipboard on every result.

## Screenshots

| | |
| --- | --- |
| ![VLSM planner](docs/screenshots/vlsm.jpg) **VLSM planner**: allocation map, table, CSV export | ![Route summarization](docs/screenshots/summarization.jpg) **Route summarization** with exact/over-summarised detection |
| ![IPv6 calculator](docs/screenshots/ipv6.jpg) **IPv6**: RFC 5952 compression, /64 splitting, EUI-64 | ![Mini IPAM](docs/screenshots/ipam.jpg) **Mini IPAM**: sites, VLANs, subnets, utilization |
| ![Practice quiz](docs/screenshots/quiz.jpg) **Practice quiz** with worked explanations | |

## Getting started

Requires Node 20+.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # run the unit tests
npm run coverage   # tests + coverage report
npm run build      # type-check and production build to dist/
```

## Project structure

```
src/
  lib/                 Pure TypeScript, no React. This is the tested core.
    ipv4.ts            parsing, masks, subnet calc, splitting, VLSM, aggregation, summarization
    ipv6.ts            BigInt IPv6 parse/expand/compress, types, prefix split, EUI-64
    ipam.ts            immutable IPAM data model, validation, import/export
    quiz.ts            seeded question generator and answer checker
    csv.ts             RFC 4180 CSV export
    *.test.ts          Vitest suites (202 tests)
  components/ui.tsx    small Tailwind component kit (Card, Stat, Table, …)
  tools/               one screen per tool
  App.tsx              shell, navigation, theme toggle
```

### Design notes

- **Pure core, thin UI.** Every calculation is a deterministic function in `src/lib`, so it can be tested without a browser and reused elsewhere (a CLI, an API, a network-automation script).
- **Unsigned 32-bit correctness.** JavaScript bitwise operators are signed, so results are normalised with `>>> 0` and `/0` is special-cased (`x << 32` is a no-op in JS). Tests cover `0.0.0.0/0`, `255.255.255.255`, /31, /32 and blocks that straddle `128.0.0.0`.
- **IPv6 uses BigInt** for 128-bit addresses, so `/0`→`/64` counts (2^64) are exact.
- **Validation over trust.** Strict parsing rejects leading-zero octets, non-contiguous masks and host bits in network addresses (with a "did you mean…" suggestion). IPAM imports are replayed through the same validators the UI uses, so a hand-edited file can't corrupt state.
- **VLSM correctness.** Allocating largest-first keeps every block naturally aligned; tests assert alignment and non-overlap for random mixes.

## Testing

```
 Test Files  5 passed (5)
      Tests  202 passed (202)

File      | % Stmts | % Branch | % Funcs | % Lines
ipam.ts   |   98.81 |    96.22 |   96.07 |   99.24
ipv4.ts   |     100 |     98.30 |     100 |     100
ipv6.ts   |   99.27 |     98.80 |     100 |     100
```

Edge cases covered include /0, /31, /32, the top and bottom of the address space, invalid octets, leading zeros, non-contiguous masks, misaligned summarisation, overlapping inputs, out-of-space VLSM plans, RFC 5952 tie-breaking, embedded IPv4 in IPv6, EUI-64 U/L bit flipping, and malformed IPAM imports.

## Deploying to Vercel (free)

1. Push this repo to GitHub.
2. In Vercel, choose **Add New → Project** and import the repository.
3. Vercel detects Vite automatically (`vercel.json` pins it): build command `npm run build`, output directory `dist`.
4. Click **Deploy**, then paste the URL into the "Live demo" line above.

Or from the CLI: `npm i -g vercel`, then `vercel` (preview) and `vercel --prod`.

## Skills demonstrated

**Networking (CCNA / data center)**
- IPv4 addressing and subnetting: CIDR, masks, wildcard masks, classful vs classless, RFC 1918 / RFC 6598 / RFC 3021 special cases
- VLSM design and address-space planning with growth headroom
- Route summarization and supernetting; trade-offs of over-summarisation; OSPF/EIGRP/static summary config
- IPv6 addressing: RFC 5952 notation, address types, /48 → /64 site design, SLAAC and modified EUI-64
- IPAM practices: site/VLAN/subnet hierarchy, gateway reservation, overlap prevention, utilization tracking, documentation export

**Software engineering**
- TypeScript (strict mode) with a pure, framework-independent domain module
- Test-driven verification with Vitest: 202 tests, ~99% line coverage, table-driven edge cases
- BigInt and unsigned 32-bit bitwise arithmetic
- React 19 hooks, controlled/uncontrolled forms, localStorage persistence, file import/export
- Tailwind CSS v4 design system, dark mode, responsive and accessible UI (labels, `aria-*`, keyboard flow)
- Vite build tooling and static deployment to Vercel

## License

MIT
