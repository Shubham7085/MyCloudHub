import { useEffect, useRef, useState } from 'react';

/** Number roll: when the value changes, only the changed digits roll
 *  vertically (odometer style, 450ms). Unchanged digits stay still.
 *  Screen readers always get the plain final value. */
export function RollingNumber({ value, className }: { value: string; className?: string }) {
  const prev = useRef(value);
  const [from, setFrom] = useState(value);
  const [animKey, setAnimKey] = useState(0);

  useEffect(() => {
    if (prev.current !== value) {
      setFrom(prev.current);
      prev.current = value;
      setAnimKey((k) => k + 1);
    }
  }, [value]);

  // Align from the right so units line up when length changes.
  const len = Math.max(from.length, value.length);
  const fromPadded = from.padStart(len, ' ');
  const valuePadded = value.padStart(len, ' ');

  return (
    <span className={className} aria-label={value} role="text">
      <span aria-hidden className="inline-flex overflow-hidden align-baseline">
        {valuePadded.split('').map((ch, i) => {
          const old = fromPadded[i];
          const changed = animKey > 0 && old !== ch && /\d/.test(ch) && /\d/.test(old);
          if (!changed) return <span key={i} className="inline-block whitespace-pre">{ch}</span>;
          const dir = Number(ch) > Number(old) ? 1 : -1;
          return (
            <span key={`${i}-${animKey}`} className={`mi-roll-digit ${dir > 0 ? 'roll-up' : 'roll-down'}`}>
              <span>{dir > 0 ? <><span>{old}</span><span>{ch}</span></> : <><span>{ch}</span><span>{old}</span></>}</span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
