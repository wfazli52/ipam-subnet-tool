import { useEffect, useRef, useState } from 'react';
import { Button, Card, PageHeader, Stat, TextInput, cx } from '../components/ui';
import { useLocalStorage } from '../hooks';
import { QUESTION_KINDS, checkAnswer, generateQuestion, mulberry32, type Question, type QuestionKind } from '../lib/quiz';

const rng = mulberry32((Date.now() ^ (Math.random() * 2 ** 32)) >>> 0);

const PLACEHOLDER: Record<Question['format'], string> = {
  ipv4: 'e.g. 192.168.1.64',
  number: 'e.g. 62',
  prefix: 'e.g. /26',
  mask: 'e.g. 255.255.255.192',
};

interface Stats {
  answered: number;
  correct: number;
  streak: number;
  best: number;
  byKind: Partial<Record<QuestionKind, { answered: number; correct: number }>>;
}
const EMPTY: Stats = { answered: 0, correct: 0, streak: 0, best: 0, byKind: {} };

export default function Quiz() {
  const [kinds, setKinds] = useLocalStorage<QuestionKind[]>('subnetlab:quiz:kinds', QUESTION_KINDS.map((k) => k.kind));
  const [stats, setStats] = useLocalStorage<Stats>('subnetlab:quiz:stats', EMPTY);
  const [q, setQ] = useState<Question>(() => generateQuestion(rng, kinds.length ? kinds : ['network']));
  const [answer, setAnswer] = useState('');
  const [verdict, setVerdict] = useState<null | boolean>(null);
  const [showHint, setShowHint] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (verdict === null) inputRef.current?.focus();
    else nextRef.current?.focus();
  }, [verdict, q]);

  const next = (k = kinds) => {
    setQ(generateQuestion(rng, k.length ? k : ['network']));
    setAnswer('');
    setVerdict(null);
    setShowHint(false);
  };

  const submit = () => {
    if (verdict !== null || !answer.trim()) return;
    const ok = checkAnswer(q, answer);
    setVerdict(ok);
    setStats((s) => {
      const streak = ok ? s.streak + 1 : 0;
      const k = s.byKind[q.kind] ?? { answered: 0, correct: 0 };
      return {
        answered: s.answered + 1,
        correct: s.correct + (ok ? 1 : 0),
        streak,
        best: Math.max(s.best, streak),
        byKind: { ...s.byKind, [q.kind]: { answered: k.answered + 1, correct: k.correct + (ok ? 1 : 0) } },
      };
    });
  };

  const toggleKind = (k: QuestionKind) => {
    const nextKinds = kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k];
    if (nextKinds.length === 0) return;
    setKinds(nextKinds);
    if (!nextKinds.includes(q.kind)) next(nextKinds);
  };

  const accuracy = stats.answered ? (stats.correct / stats.answered) * 100 : 0;

  return (
    <>
      <PageHeader
        title="Subnetting Practice"
        description="CCNA-style drills with unlimited random questions. Answer, then read the worked explanation using the block-size ('magic number') method. Press Enter to submit and Enter again for the next question."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Score" value={`${stats.correct} / ${stats.answered}`} accent />
            <Stat label="Accuracy" value={stats.answered ? `${accuracy.toFixed(0)}%` : '–'} />
            <Stat label="Streak" value={stats.streak > 0 ? `${stats.streak} 🔥` : '0'} />
            <Stat label="Best streak" value={stats.best} />
          </div>

          <Card>
            <div className="mb-2 text-xs font-medium uppercase tracking-wide text-cyan-700 dark:text-cyan-400">
              {QUESTION_KINDS.find((k) => k.kind === q.kind)?.label}
            </div>
            <p className="text-lg font-semibold sm:text-xl">{q.prompt}</p>
            <form
              className="mt-5 flex flex-col gap-2 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <TextInput
                ref={inputRef}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder={PLACEHOLDER[q.format]}
                disabled={verdict !== null}
                className="font-mono text-base"
                aria-label="Your answer"
                invalid={verdict === false}
              />
              {verdict === null ? (
                <Button type="submit" variant="primary" disabled={!answer.trim()} className="sm:w-32">
                  Check
                </Button>
              ) : (
                <Button ref={nextRef} variant="primary" onClick={() => next()} className="sm:w-32">
                  Next →
                </Button>
              )}
            </form>

            {verdict === null && (
              <div className="mt-3 flex gap-2">
                <Button variant="ghost" onClick={() => setShowHint(!showHint)} className="px-2 py-1 text-xs">
                  {showHint ? 'Hide hint' : 'Show hint'}
                </Button>
                <Button
                  variant="ghost"
                  className="px-2 py-1 text-xs"
                  onClick={() => {
                    setStats((s) => ({ ...s, streak: 0 }));
                    next();
                  }}
                >
                  Skip
                </Button>
              </div>
            )}
            {showHint && verdict === null && (
              <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-slate-950/50 dark:text-slate-400">
                {hintFor(q)}
              </p>
            )}

            {verdict !== null && (
              <div
                className={cx(
                  'mt-5 rounded-xl border px-4 py-3',
                  verdict
                    ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                    : 'border-rose-200 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10',
                )}
                role="status"
              >
                <div className={cx('font-semibold', verdict ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300')}>
                  {verdict ? '✓ Correct!' : <>✗ Not quite. The answer is <span className="font-mono">{q.answer}</span></>}
                </div>
                <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{q.explanation}</p>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Question types" subtitle="Pick what to drill.">
            <div className="space-y-1.5">
              {QUESTION_KINDS.map(({ kind, label }) => {
                const k = stats.byKind[kind];
                return (
                  <label key={kind} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <input type="checkbox" checked={kinds.includes(kind)} onChange={() => toggleKind(kind)} className="accent-cyan-600" />
                    <span className="flex-1">{label}</span>
                    {k && (
                      <span className="font-mono text-xs text-slate-500 tabular">
                        {k.correct}/{k.answered}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            <div className="mt-3 flex gap-2">
              <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setKinds(QUESTION_KINDS.map((k) => k.kind))}>
                Select all
              </Button>
              <Button
                variant="danger"
                className="px-2 py-1 text-xs"
                onClick={() => {
                  if (confirm('Reset your score and streaks?')) setStats(EMPTY);
                }}
              >
                Reset score
              </Button>
            </div>
          </Card>
          <Card title="Exam tips">
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-600 dark:text-slate-400">
              <li>Memorise the mask octets: 128, 192, 224, 240, 248, 252, 254, 255.</li>
              <li>Block size = 256 − interesting mask octet. Networks start at multiples of it.</li>
              <li>Usable hosts = 2<sup>h</sup> − 2, where h is the number of host bits.</li>
              <li>Wildcard = 255.255.255.255 − mask.</li>
              <li>Broadcast = next network − 1. First host = network + 1.</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

function hintFor(q: Question): string {
  switch (q.kind) {
    case 'network':
    case 'broadcast':
    case 'firstHost':
    case 'lastHost':
      return 'Find the interesting octet (where the mask is not 255 or 0), compute the block size (256 − mask octet) and find which multiple of it the address falls into.';
    case 'usableHosts':
      return 'Host bits = 32 − prefix. Usable = 2^hosts − 2.';
    case 'mask':
    case 'wildcard':
      return 'Each full 8 bits is 255. The leftover bits map to 128, 192, 224, 240, 248, 252, 254. Wildcard is the inverse.';
    case 'prefixForHosts':
      return 'Find the smallest h where 2^h − 2 ≥ hosts. The prefix is 32 − h.';
    case 'subnetCount':
      return 'Borrowed bits = new prefix − old prefix. Subnets = 2^borrowed.';
  }
}
