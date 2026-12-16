import type { ReactNode } from 'react';

import { copy } from '@/copy';
import { Confirmation } from '@/ui/confirmation';

type DeleteConfirmationProps = {
  name: string;
  onConfirm: () => void;
  onCancel: () => void;
};

// One block for the whole deletion, at the top of the content area. It knows no sheet kind, so the
// NPC tab can ask with it too.
export function DeleteConfirmation({
  name,
  onConfirm,
  onCancel,
}: DeleteConfirmationProps): ReactNode {
  return (
    <Confirmation
      text={copy.deleteConfirmation(name)}
      confirmLabel={copy.command.delete}
      cancelLabel={copy.command.cancel}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
