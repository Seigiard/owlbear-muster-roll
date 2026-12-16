import { useId } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { Button } from '@/ui/primitives/button';

export function Confirmation({
  text,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  text: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}): ReactNode {
  const textId = useId();

  function handleKeyDown(event: KeyboardEvent<HTMLFieldSetElement>): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onCancel();
    }
  }

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape cancels from any focused control in this confirmation.
    <fieldset
      aria-labelledby={textId}
      onKeyDown={handleKeyDown}
      className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-hairline bg-surface-raised p-2"
    >
      <p id={textId} className="min-w-0 flex-1 text-text">
        {text}
      </p>
      <div className="flex gap-2">
        <Button variant="primary" onPress={onConfirm}>
          {confirmLabel}
        </Button>
        <Button focusOnMount onPress={onCancel}>
          {cancelLabel}
        </Button>
      </div>
    </fieldset>
  );
}
