import { useEffect, useRef, useState, type ReactNode } from "react";
import { animate, useReducedMotion } from "framer-motion";

/**
 * Counts from the previously shown value to the new one. Only whole numbers
 * animate; the final value is always the real one passed in.
 */
export function AnimatedCount({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const fromRef = useRef(reduce ? value : 0);
  useEffect(() => {
    if (reduce || !Number.isFinite(value)) { fromRef.current = value; setShown(value); return; }
    const controls = animate(fromRef.current, value, {
      duration: 0.7,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setShown(Math.round(latest)),
      onComplete: () => { fromRef.current = value; },
    });
    return () => { fromRef.current = value; controls.stop(); };
  }, [value, reduce]);
  return <>{shown}</>;
}

/**
 * Seven-segment readout for a numeric value. The unlit "8" segments behind the
 * digits are decorative and hidden from assistive technology.
 */
export function Digits({ children, ghost }: { children: ReactNode; ghost: string }) {
  return <span className="digits"><span className="digits__ghost" aria-hidden="true">{ghost}</span><span className="digits__lit">{children}</span></span>;
}

function ghostFor(text: string) {
  return text.replace(/\d/g, "8");
}

/** A whole-number readout that animates between real values. */
export function CountReadout({ value }: { value: number }) {
  return <Digits ghost={ghostFor(String(value))}><AnimatedCount value={value} /></Digits>;
}

/**
 * Renders a formatted string (e.g. "3h 18m" or "₦24,500") with its digit runs
 * in the seven-segment face and everything else in the interface font.
 */
export function MixedReadout({ text }: { text: string }) {
  const parts = text.split(/(\d[\d.:]*)/).filter(Boolean);
  return <span className="mixed-readout"><span className="sr-only">{text}</span><span aria-hidden="true">{parts.map((part, index) => /^\d/.test(part)
    ? <Digits key={index} ghost={ghostFor(part)}>{part}</Digits>
    : <span key={index} className="mixed-readout__unit">{part}</span>)}</span></span>;
}
