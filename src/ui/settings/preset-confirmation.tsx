import type { ReactNode } from 'react';

import { copy } from '@/copy';
import { Confirmation } from '@/ui/confirmation';

type PresetConfirmationProps = {
  // The stored values the upload erases, and the sheets it deletes.
  count: number;
  sheets: number;
  onConfirm: () => void;
  onCancel: () => void;
};

// FR8, UX-DR25: one block for the whole upload, at the top of the content area, as the delete
// block is. It names the erased values and the deleted sheets, each only when there are some. The
// focus starts on "Отменить", and the caller remounts the block to move it there again for a new
// count.
export function PresetConfirmation({
  count,
  sheets,
  onConfirm,
  onCancel,
}: PresetConfirmationProps): ReactNode {
  return (
    <Confirmation
      text={presetConfirmationText(count, sheets)}
      confirmLabel={copy.command.loadPreset}
      cancelLabel={copy.command.cancel}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

// AD-14: one message from the parts that apply, then the question.
export function presetConfirmationText(count: number, sheets: number): string {
  return [
    count > 0 ? copy.presetUploadErasesValues(count) : null,
    sheets > 0 ? copy.presetUploadDeletesSheets(sheets) : null,
    copy.presetUploadQuestion,
  ]
    .filter((part) => part !== null)
    .join(' ');
}
