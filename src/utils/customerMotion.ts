import { useEffect } from 'react';
import { flushSync } from 'react-dom';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Keep the old screen visible until the next screen has rendered at its starting position.
export function changePage(update: () => void) {
  const render = () => {
    flushSync(update);
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.querySelector<HTMLElement>('main.customer-page')?.focus({ preventScroll: true });
  };

  if (reducedMotion()) return render();
  if (typeof document.startViewTransition === 'function') {
    // The new screen still renders if the browser skips the animation, so a skipped one is not an error.
    const transition = document.startViewTransition(render);
    transition.ready.catch(() => {});
    transition.finished.catch(() => {});
    return;
  }
  render();
  document.querySelector('.customer-page')?.animate?.(
    [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
    { duration: 260, easing: 'ease-out' }
  );
}

// Only animate newly encountered content. Above-the-fold content enters with the page.
export function useScrollReveals(screen: string, group = 'page') {
  useEffect(() => {
    if (reducedMotion() || typeof window.IntersectionObserver !== 'function') return;

    const observer = new IntersectionObserver(entries => {
      let order = 0;
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        if (!entry.isIntersecting) {
          if (entry.boundingClientRect.top >= window.innerHeight) element.classList.add('awaiting-reveal');
          continue;
        }
        observer.unobserve(element);
        if (element.classList.contains('awaiting-reveal')) {
          element.style.setProperty('--reveal-delay', Math.min(order++, 5) * 38 + 'ms');
          element.classList.replace('awaiting-reveal', 'revealed');
        }
      }
    });

    const elements = document.querySelectorAll<HTMLElement>('.customer-site [data-reveal="' + group + '"]');
    elements.forEach(element => {
      if (!element.classList.contains('revealed')) observer.observe(element);
    });
    return () => {
      observer.disconnect();
      elements.forEach(element => element.classList.remove('awaiting-reveal'));
    };
  }, [screen, group]);
}
