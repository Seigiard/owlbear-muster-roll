import { useCallback, useEffect, useRef } from 'react';

// The confirmation closed while the button was disabled (a wait or a catch-up), so the focus fell to
// the page. It goes back once the button is idle and enabled, unless the GM has put it somewhere since.
export function useRefocusButton(idle: boolean, enabled: boolean) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (!idle || !refocus.current || !enabled) return;

    refocus.current = false;

    if (document.activeElement === null || document.activeElement === document.body) {
      buttonRef.current?.focus();
    }
  }, [idle, enabled]);

  const requestRefocus = useCallback(() => {
    refocus.current = true;
  }, []);

  return { buttonRef, requestRefocus };
}
