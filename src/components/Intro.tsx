import { useEffect, useRef } from 'react';
import { Logo } from './Logo';
import './intro.css';

const root = document.documentElement;
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
const visible = () => new Promise<void>(done => {
  if (!document.hidden) return done();
  document.addEventListener('visibilitychange', () => done(), { once: true });
});
const HOLD = 260;
/** How much larger the mark is while it stands alone, before the name joins it. */
const SOLO = 1.45;

/** index.html decides, before first paint, whether the opening should play. */
export const introPending = () => root.dataset.intro === 'hold';
export const cancelIntro = () => { delete root.dataset.intro; };

/**
 * The mandap is built piece by piece, marigold petals burst around it, the name slides out,
 * then the backdrop parts like drapes while the lockup travels to its place in the header.
 */
export function Intro({ onDone }: { onDone: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const el = stage.current!;
    const brand = el.querySelector<HTMLElement>('.brand')!;
    const [left, right] = el.querySelectorAll<HTMLElement>('.intro-drape');
    let live = true;
    let leaving = false;
    // Paced by the animation clock, not timers: a background tab freezes one but not the other.
    const beat = (ms: number) => el.animate(null, ms).finished;

    const leave = () => {
      if (!live || leaving) return;
      leaving = true;
      root.dataset.intro = 'open';
      el.classList.add('leave');

      const timing = { duration: 1050, easing: 'cubic-bezier(.72,0,.18,1)', fill: 'forwards' } as const;
      const target = document.querySelector('.customer-site > header .brand')?.getBoundingClientRect();
      if (target?.width) {
        const from = brand.getBoundingClientRect();
        brand.animate({ transform: ['none',
          `translate(${target.left - from.left}px, ${target.top - from.top}px) scale(${target.height / from.height})`] }, timing);
      }
      left.animate({ transform: ['none', 'translateX(-103%)'], borderBottomRightRadius: ['0% 0%', '100% 92%'] }, timing);
      const last = right.animate({ transform: ['none', 'translateX(103%)'], borderBottomLeftRadius: ['0% 0%', '100% 92%'] }, timing);

      beat(430).then(() => { if (live) root.dataset.intro = 'reveal'; }, () => {});
      last.finished.then(() => {
        if (!live) return;
        cancelIntro();
        done.current();
      }, () => {});
    };

    const skip = () => {
      if (leaving) return;
      el.classList.add('play');
      brand.getAnimations({ subtree: true }).forEach(animation => animation.finish());
      leave();
    };

    const play = async () => {
      await visible();
      // Measure once the typeface is in, so the mark starts exactly centred.
      await Promise.race([document.fonts.load('600 40px "Figtree Variable"'), wait(500)]).catch(() => {});
      if (!live || leaving) return;
      const mark = brand.querySelector<HTMLElement>('.brand-mark')!;
      brand.style.setProperty('--centre', `${(brand.offsetWidth - mark.offsetWidth * SOLO) / 2}px ${brand.offsetHeight * (1 - SOLO) / 2}px`);
      brand.style.setProperty('--solo', String(SOLO));
      el.classList.add('play');
      await Promise.all(brand.getAnimations({ subtree: true }).map(animation => animation.finished));
      await beat(HOLD);
      // Never open onto a blank hero, but never keep a slow connection waiting either.
      const hero = document.querySelector<HTMLImageElement>('.scenes img');
      await Promise.race([hero?.decode(), wait(1500)]).catch(() => {});
      leave();
    };
    play().catch(() => {});

    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    events.forEach(name => window.addEventListener(name, skip, { passive: true }));
    return () => {
      live = false;
      el.classList.remove('play');
      events.forEach(name => window.removeEventListener(name, skip));
    };
  }, []);

  return (
    <div ref={stage} className="intro" aria-hidden="true">
      <div className="intro-drape intro-left" />
      <div className="intro-drape intro-right" />
      <Logo dark>
        <svg className="petals" viewBox="-100 -100 200 200">
          {Array.from({ length: 12 }, (_, i) => (
            <g key={i} transform={`rotate(${i * 30}) translate(0 -62)`}>
              <path style={{ '--i': i } as React.CSSProperties}
                d="M0 0C5-5 8.5-12 7.5-20.5 7.2-22.5 3.5-23.5 0-23.5S-7.2-22.5-7.5-20.5C-8.5-12-5-5 0 0Z" />
            </g>
          ))}
        </svg>
      </Logo>
    </div>
  );
}
