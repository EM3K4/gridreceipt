import { useEffect, useRef, type RefObject } from "react";
import { nextTrapFocusIndex } from "../lib/focusTrap";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keyboard behaviour for a modal dialog: moves focus into it when it opens, keeps Tab inside it,
 * closes on Escape, and returns focus to the control that opened it.
 */
export function useDialogFocus(active: boolean, container: RefObject<HTMLElement | null>, onEscape: () => void) {
  const escapeRef = useRef(onEscape);
  useEffect(() => { escapeRef.current = onEscape; });

  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const items = () => Array.from(container.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);

    const first = items();
    // Prefer the first form field over the close button so people can start typing straight away.
    (first.find((element) => /^(INPUT|SELECT|TEXTAREA)$/.test(element.tagName)) ?? first[0])?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); escapeRef.current(); return; }
      if (event.key !== "Tab") return;
      const list = items();
      const target = nextTrapFocusIndex(list.length, list.indexOf(document.activeElement as HTMLElement), event.shiftKey);
      if (target === null) return;
      event.preventDefault();
      list[target]?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previous?.isConnected) previous.focus();
    };
  }, [active, container]);
}
