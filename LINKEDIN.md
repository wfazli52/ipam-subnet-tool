# LinkedIn and resume copy

## LinkedIn: Projects section

**Project name:** SubnetLab: IP Planning & Subnetting Toolkit

**Project URL:** https://ipam-subnet-tool.vercel.app (add the GitHub repo link in the description or as media)

**Skills to tag:** Subnetting · IP Addressing · IPv6 · VLSM · Route Summarization · IP Address Management (IPAM) · TypeScript · React.js · Unit Testing

**Description (paste as is):**

> Built SubnetLab, a browser-based IP planning toolkit for network engineers and CCNA students. It includes an IPv4 subnet calculator with binary breakdowns, a VLSM planner with CSV export, route summarization with over-summarisation detection and sample Cisco IOS config, an IPv6 calculator (RFC 5952 compression, /64 splitting, EUI-64), and a mini-IPAM to track sites, VLANs, subnets and IP assignments with JSON import/export.
>
> All the networking math is a pure TypeScript module verified by 202 automated unit tests (~99% coverage), including edge cases like /31 point-to-point links, /32 host routes, /0, and invalid input. There's also a CCNA-style practice quiz with worked "magic number" explanations.
>
> Stack: React, TypeScript, Tailwind CSS, Vite, Vitest. It runs fully client-side and is deployed on Vercel.

## LinkedIn post (optional, for sharing the launch)

> I just shipped SubnetLab, a free subnetting and IP planning toolkit I built while studying for the CCNA. 🧮🌐
>
> ✅ IPv4 calculator with binary view (handles /31 and /32 properly)
> ✅ VLSM planner with CSV export
> ✅ Route summarization that warns when a summary over-covers
> ✅ IPv6: RFC 5952 compression, /64 splits, EUI-64
> ✅ Mini-IPAM for sites, VLANs, subnets and IPs
> ✅ Practice quiz with worked explanations
>
> Under the hood, the IP math is a pure TypeScript library backed by 202 unit tests. Try it: https://ipam-subnet-tool.vercel.app
>
> #CCNA #Networking #Subnetting #IPv6 #DataCenter #TypeScript

## Resume bullets (pick 2–3)

- Built **SubnetLab**, a client-side IP planning web app (React, TypeScript, Tailwind) with IPv4/IPv6 subnet calculators, a VLSM planner with CSV export, route summarization, and a mini-IPAM for sites, VLANs, subnets and IP assignments; deployed on Vercel.
- Wrote a pure TypeScript IP-math library (CIDR, VLSM, supernetting, RFC 5952 IPv6 compression, EUI-64) verified by **202 Vitest unit tests at ~99% coverage**, including /31, /32, /0 and invalid-input edge cases.
- Designed IPAM validation that blocks overlapping subnets, out-of-range or duplicate IPs and invalid VLAN IDs (1–4094), with utilization tracking, next-free-IP lookup and validated JSON import/export, mirroring production IPAM workflows used in data center operations.
