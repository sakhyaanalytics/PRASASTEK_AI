import {useEffect, useRef, useState, type ReactNode} from 'react';

// QUICKWIN-03: horizontal-scroll wrapper for wide tables. When the table is wider than its
// container (e.g. tablet widths) it shows a visible "scroll sideways" cue and becomes a labelled,
// keyboard-focusable region so keyboard users can scroll it with the arrow keys (WCAG 2.1.1).
// When it fits, it renders exactly like the previous plain `.cc-table-scroll` wrapper.
export default function ScrollRegion({label, children}: {label: string; children: ReactNode}) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setOverflowing(el.scrollWidth > el.clientWidth + 1);
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);
  return <>
    {overflowing && <p className="cc-scroll-hint" aria-hidden="true">Scroll sideways to see all columns →</p>}
    <div ref={ref} className={'cc-table-scroll' + (overflowing ? ' is-overflowing' : '')}
      {...(overflowing ? {tabIndex: 0, role: 'region', 'aria-label': label + ' (scrolls horizontally)'} : {})}>
      {children}
    </div>
  </>;
}
