import { useEffect, useReducer, useState } from 'react';
import type { ReactNode } from 'react';

import { copy } from '@/copy';
import { Confirmation } from '@/ui/confirmation';
import { Button } from '@/ui/primitives/button';
import type { ReplicaClient } from '@/ui/replica-client';

import { initialWipeState, wipeReducer } from './wipe-actions-reducer';
import { useRefocusButton } from './use-refocus-button';

export { wipeRejectionText } from './wipe-actions-reducer';

type WipeActionsOptions = {
  catchingUp: boolean;
  client: Pick<ReplicaClient, 'sendCommand'>;
};

type WipeActionsParts = {
  // The confirmation block, for the top of the content area, or `null` while none is open.
  confirmation: ReactNode;
  // "Очистить всё" with its message under it.
  action: ReactNode;
};

// CAP-31: "Очистить всё" asks one confirmation, then erases all room data in a new generation. It
// works with or without a preset, also in a room whose data has an older format. Cancel, Escape,
// leaving Settings, closing the window and the start of catch-up close the block, and nothing is
// written. During catch-up the button waits, and the replica refuses a wipe as well.
export function useWipeActions({ catchingUp, client }: WipeActionsOptions): WipeActionsParts {
  const [state, dispatch] = useReducer(wipeReducer, initialWipeState);
  const { sendCommand } = client;
  const waiting = state.phase === 'wiping';
  const reason = catchingUp || waiting ? copy.loading : undefined;
  const message = state.phase === 'idle' ? state.message : null;
  const buttonEnabled = reason === undefined;
  const { buttonRef, requestRefocus } = useRefocusButton(state.phase === 'idle', buttonEnabled);

  // The catch-up state this render last saw, so its end clears a message that only held during it.
  const [seenCatchingUp, setSeenCatchingUp] = useState(catchingUp);

  if (catchingUp && state.phase === 'asking') {
    dispatch({ type: 'catch-up-started' });
  }

  if (catchingUp !== seenCatchingUp) {
    setSeenCatchingUp(catchingUp);

    if (!catchingUp && state.phase === 'idle' && state.untilCatchUpEnds) {
      dispatch({ type: 'catch-up-ended' });
    }
  }

  useEffect(() => {
    if (!waiting) {
      return;
    }

    const current = state;

    void current.outcome
      .then((outcome) => {
        dispatch({ type: 'outcome', request: current.outcome, result: outcome });
      })
      .catch((error) => {
        console.error('Muster Roll could not settle a wipe', error);
      });
  }, [state, waiting]);

  function backToButton(): void {
    buttonRef.current?.focus();
  }

  const confirmation =
    state.phase === 'asking' ? (
      <WipeConfirmation
        key={state.ask}
        onConfirm={() => {
          const sent = sendCommand({ type: 'wipe' });

          // Set on confirm: the button waits while the wipe does, so it takes the focus again after.
          requestRefocus();
          dispatch({ type: 'confirm', outcome: sent });
          backToButton();
        }}
        onCancel={() => {
          dispatch({ type: 'cancel' });
          backToButton();
        }}
      />
    ) : null;

  return {
    confirmation,
    action: (
      <div className="flex flex-col items-start gap-1">
        <Button
          ref={buttonRef}
          disabledReason={reason}
          onPress={() => {
            dispatch({ type: 'ask', catchingUp });
          }}
        >
          {copy.command.wipe}
        </Button>
        <div aria-live="polite" className="text-label-sm text-danger-text">
          {message}
        </div>
      </div>
    ),
  };
}

// UX-DR25: one block for the whole wipe, at the top of the content area, as the delete block is.
// The focus starts on "Отменить".
function WipeConfirmation({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}): ReactNode {
  return (
    <Confirmation
      text={copy.wipeConfirmation}
      confirmLabel={copy.command.wipe}
      cancelLabel={copy.command.cancel}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
