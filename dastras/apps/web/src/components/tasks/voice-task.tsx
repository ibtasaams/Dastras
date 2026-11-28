'use client';

import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, Wand2 } from 'lucide-react';
import { parseSpokenTask, type CategoryNode, type SpokenTask } from '@dastras/shared';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';

/* Minimal typing for the browser Speech Recognition API (Chrome/Edge: webkitSpeechRecognition). */
interface SR {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult:
    | ((e: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
type SRCtor = new () => SR;

function recognizer(): SRCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * S10 · Voice-to-Task: speak (Urdu, Roman Urdu or English) or type one sentence, and the wizard
 * is filled in: title, category, area, day, time and budget. Pure rules on our own data, so it
 * works without any AI service; the user checks every field before posting.
 */
export function VoiceTask({
  categories,
  onFill,
}: {
  categories: CategoryNode[];
  onFill: (t: SpokenTask) => void;
}) {
  const [lang, setLang] = useState<'ur-PK' | 'en-PK'>('ur-PK');
  const [listening, setListening] = useState(false);
  const [text, setText] = useState('');
  const [filled, setFilled] = useState<SpokenTask | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<SR | null>(null);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    // Feature detection after mount (the server can't know the browser).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(!!recognizer());
    return () => rec.current?.stop();
  }, []);

  function apply(sentence: string) {
    if (!sentence.trim()) return;
    const t = parseSpokenTask(sentence, categories);
    setFilled(t);
    onFill(t);
  }

  function toggle() {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const Ctor = recognizer();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    let finalText = '';
    r.onresult = (e) => {
      let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) finalText += res[0]!.transcript;
        else interim += res[0]!.transcript;
      }
      setText(finalText || interim);
    };
    r.onerror = (e) =>
      setError(
        e.error === 'not-allowed'
          ? 'Allow the microphone to use voice.'
          : 'Didn’t catch that. Try again.',
      );
    r.onend = () => {
      setListening(false);
      if (finalText) apply(finalText);
    };
    setError(null);
    setText('');
    rec.current = r;
    setListening(true);
    r.start();
  }

  return (
    <div className="rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50 to-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-semibold text-navy-700">
          <Sparkles className="size-4 text-brand-600" aria-hidden /> Just say it
          <span className="font-urdu text-sm font-normal text-brand-700" lang="ur">
            بول کر بتائیں
          </span>
        </p>
        {supported && (
          <div
            className="flex rounded-full border border-line bg-white p-0.5 text-xs"
            role="group"
            aria-label="Voice language"
          >
            {(
              [
                ['ur-PK', 'اردو'],
                ['en-PK', 'English'],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                aria-pressed={lang === v}
                onClick={() => setLang(v)}
                className={cn(
                  'rounded-full px-2.5 py-1 font-semibold',
                  lang === v ? 'bg-navy-700 text-white' : 'text-navy-700',
                  v === 'ur-PK' && 'font-urdu',
                )}
              >
                {l}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">
        e.g. “kal subah G-11 mein nalka theek karna hai, 2000 tak”. We fill in the task for you to
        check.
      </p>
      <div className="mt-3 flex gap-2">
        {supported && (
          <button
            type="button"
            onClick={toggle}
            aria-label={listening ? 'Stop listening' : 'Speak your task'}
            className={cn(
              'flex size-12 shrink-0 items-center justify-center rounded-full text-white shadow-md transition',
              listening ? 'animate-pulse bg-danger-700' : 'bg-brand-600 hover:bg-brand-700',
            )}
          >
            {listening ? <MicOff className="size-5" /> : <Mic className="size-5" />}
          </button>
        )}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              apply(text);
            }
          }}
          placeholder={listening ? 'Listening…' : 'Or type it in one line'}
          aria-label="Describe your task in one sentence"
          className="min-w-0 flex-1 rounded-xl border border-line bg-white px-3 text-navy-700 outline-none focus:border-brand-600"
        />
        <Button type="button" variant="navy" onClick={() => apply(text)} disabled={!text.trim()}>
          <Wand2 className="size-4" aria-hidden /> Fill
        </Button>
      </div>
      {error && <p className="mt-2 text-sm text-danger-700">{error}</p>}
      {filled && (
        <ul className="mt-3 flex flex-wrap gap-1.5 text-xs" aria-label="What we understood">
          {[
            filled.categoryId &&
              `Category: ${categories.find((c) => c.id === filled.categoryId)?.nameEn ?? categories.flatMap((c) => c.children).find((c) => c.id === filled.categoryId)?.nameEn ?? '✓'}`,
            filled.area && `Area: ${filled.area.name}`,
            filled.dueDate && `Date: ${filled.dueDate}`,
            filled.timeOfDay && `Time: ${filled.timeOfDay}`,
            filled.budget && `Budget: Rs ${filled.budget.toLocaleString('en-PK')}`,
          ]
            .filter(Boolean)
            .map((x) => (
              <li
                key={String(x)}
                className="rounded-full bg-success-50 px-2.5 py-1 font-semibold text-success-700"
              >
                ✓ {x}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
