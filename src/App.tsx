import { useEffect, useState } from 'react';
import { cx } from './components/ui';
import { useHashRoute } from './hooks';
import Calculator from './tools/Calculator';
import Ipam from './tools/Ipam';
import Ipv6Tool from './tools/Ipv6Tool';
import Quiz from './tools/Quiz';
import Summarize from './tools/Summarize';
import Vlsm from './tools/Vlsm';

const TABS = [
  { id: 'calculator', label: 'Subnet Calculator', short: 'Calc', el: <Calculator /> },
  { id: 'vlsm', label: 'VLSM Planner', short: 'VLSM', el: <Vlsm /> },
  { id: 'summarize', label: 'Summarization', short: 'Summary', el: <Summarize /> },
  { id: 'ipv6', label: 'IPv6', short: 'IPv6', el: <Ipv6Tool /> },
  { id: 'ipam', label: 'IPAM', short: 'IPAM', el: <Ipam /> },
  { id: 'quiz', label: 'Practice Quiz', short: 'Quiz', el: <Quiz /> },
] as const;

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('subnetlab:theme', dark ? 'dark' : 'light');
    } catch {
      /* ignore */
    }
  }, [dark]);
  return [dark, setDark] as const;
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="h-8 w-8" aria-hidden>
      <rect width="32" height="32" rx="7" className="fill-cyan-600" />
      <g fill="#fff">
        <rect x="6" y="7" width="20" height="4" rx="1" />
        <rect x="6" y="14" width="9" height="4" rx="1" />
        <rect x="17" y="14" width="9" height="4" rx="1" />
        <rect x="6" y="21" width="4" height="4" rx="1" />
        <rect x="11.3" y="21" width="4" height="4" rx="1" />
        <rect x="16.7" y="21" width="4" height="4" rx="1" />
        <rect x="22" y="21" width="4" height="4" rx="1" />
      </g>
    </svg>
  );
}

export default function App() {
  const [route, go] = useHashRoute('calculator');
  const [dark, setDark] = useTheme();
  const active = TABS.find((t) => t.id === route) ?? TABS[0];

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/85 backdrop-blur dark:border-slate-800 dark:bg-slate-950/85">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3 sm:px-6">
          <a href="#/calculator" className="flex items-center gap-2.5" aria-label="SubnetLab home">
            <Logo />
            <div className="leading-tight">
              <div className="font-bold tracking-tight">SubnetLab</div>
              <div className="hidden text-xs text-slate-500 sm:block dark:text-slate-400">IP planning toolkit</div>
            </div>
          </a>
          <nav className="ml-auto hidden gap-1 lg:flex" aria-label="Tools">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => go(t.id)}
                aria-current={active.id === t.id ? 'page' : undefined}
                className={cx(
                  'rounded-lg px-3 py-2 text-sm font-medium transition',
                  active.id === t.id
                    ? 'bg-cyan-50 text-cyan-700 dark:bg-cyan-500/10 dark:text-cyan-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                )}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <button
            onClick={() => setDark(!dark)}
            className="ml-auto rounded-lg p-2 text-slate-600 transition hover:bg-slate-100 lg:ml-2 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Light mode' : 'Dark mode'}
          >
            {dark ? (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
              </svg>
            )}
          </button>
        </div>
        {/* Mobile / tablet tab strip */}
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2 lg:hidden" aria-label="Tools">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => go(t.id)}
              aria-current={active.id === t.id ? 'page' : undefined}
              className={cx(
                'shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition',
                active.id === t.id
                  ? 'bg-cyan-600 text-white'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
              )}
            >
              <span className="sm:hidden">{t.short}</span>
              <span className="hidden sm:inline">{t.label}</span>
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">{active.el}</main>

      <footer className="mx-auto max-w-7xl px-4 pb-8 text-xs text-slate-500 sm:px-6 dark:text-slate-500">
        Runs 100% in your browser: no server, no tracking. IPAM data is stored in this browser's localStorage.
      </footer>
    </div>
  );
}
