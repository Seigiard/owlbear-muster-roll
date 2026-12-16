import type { JsonValue } from '@/core/json';
import type { Timing } from '@/core/timing';
import { SendFailure, type BroadcastOptions, type SendResult } from '@/platform/ports';

export type Wait = (milliseconds: number) => Promise<void>;

export type SendQueue = {
  setReporter: (report: (failure: SendFailure) => void) => void;
  // Resolves once this message was sent or given up on. It never rejects.
  enqueue: (channel: string, data: JsonValue, options: BroadcastOptions) => Promise<void>;
  // As `enqueue`, and resolves `true` once the message was sent, `false` once it was given up on.
  enqueueReported: (
    channel: string,
    data: JsonValue,
    options: BroadcastOptions,
  ) => Promise<boolean>;
  // Calls `compose` when the queue takes the message, so a caller can fold later changes into a
  // message that is still waiting. `null` sends nothing. Resolves as `enqueue` does.
  enqueueComposed: (
    channel: string,
    compose: () => JsonValue | null,
    options: BroadcastOptions,
  ) => Promise<void>;
  // Sends at once, ahead of the spacing pause and of every waiting message, with one attempt and
  // no backoff, because a closing page cannot outlive one. Resolves as `enqueue` does.
  sendNow: (channel: string, data: JsonValue, options: BroadcastOptions) => Promise<void>;
  // Sends the message in its backoff and every waiting one at once, in order, one attempt each,
  // for a page that is about to close. Call it before `sendNow`, so a newer value goes last.
  flushNow: () => void;
};

type MutableBroadcastPort = {
  sendMessage: (channel: string, data: JsonValue, options: BroadcastOptions) => Promise<SendResult>;
  report?: (failure: SendFailure) => void;
};

type Message = { channel: string; data: JsonValue; options: BroadcastOptions };

type Composer = () => JsonValue | null;

// `flushed` stops the drain from sending a message again that `flushNow` already sent.
type QueuedSend = {
  channel: string;
  compose: Composer;
  options: BroadcastOptions;
  settle: (sent: boolean) => void;
  flushed: boolean;
};

// The message the drain composed and is sending now, until it is answered.
type InFlight = { item: QueuedSend; message: Message };

export function createSendQueue(
  broadcast: MutableBroadcastPort,
  timing: Timing,
  wait: Wait = waitWithTimer,
  onFailure?: (failure: SendFailure) => void,
): SendQueue {
  let report = broadcast.report ?? onFailure ?? (() => undefined);
  const queued: QueuedSend[] = [];
  let draining = false;
  let inFlight: InFlight | null = null;

  // `false` for a message given up on, or taken over by `flushNow`.
  async function sendUntilAnswered({ item, message }: InFlight): Promise<boolean> {
    let backoff = timing.rateLimitBackoffStartMs;

    while (!item.flushed) {
      // oxlint-disable-next-line no-await-in-loop -- Retrying in parallel would duplicate a message send.
      const result = await broadcast.sendMessage(message.channel, message.data, message.options);

      if (result.isOk()) {
        return true;
      }

      if (result.error.kind !== 'rate-limited') {
        report(taggedSendFailure(result.error));

        return false;
      }

      // oxlint-disable-next-line no-await-in-loop -- Wait before retrying the same rate-limited message.
      await wait(backoff);
      backoff = Math.min(backoff * 2, timing.rateLimitBackoffMaxMs);
    }

    return false;
  }

  async function drain(): Promise<void> {
    draining = true;

    // The pause after the last send stays inside the loop, so a message queued
    // right after it is spaced too.
    for (let item = queued.shift(); item !== undefined; item = queued.shift()) {
      const message = composed(item, report);

      // Nothing to send needs no spacing either.
      if (message === null) {
        item.settle(false);
        continue;
      }

      inFlight = { item, message };

      let sent = false;

      try {
        // oxlint-disable-next-line no-await-in-loop -- The queue serializes sends to preserve order and spacing.
        sent = await sendUntilAnswered(inFlight);
      } catch (error) {
        report(sendFailure(message.channel, error));
      }

      inFlight = null;

      // A flushed message settles with the answer to its flush.
      if (!item.flushed || sent) {
        item.settle(sent);
      }

      // oxlint-disable-next-line no-await-in-loop -- Preserve spacing between consecutive queue sends.
      await wait(timing.sendSpacingMs);
    }

    draining = false;
  }

  async function sendOnce(item: Message): Promise<boolean> {
    try {
      const result = await broadcast.sendMessage(item.channel, item.data, item.options);

      if (!result.isOk()) {
        report(taggedSendFailure(result.error));
      }

      return result.isOk();
    } catch (error) {
      report(sendFailure(item.channel, error));

      return false;
    }
  }

  function push(channel: string, compose: Composer, options: BroadcastOptions): Promise<boolean> {
    return new Promise((resolve) => {
      queued.push({ channel, compose, options, settle: resolve, flushed: false });

      if (!draining) {
        drain().catch((error) => {
          draining = false;
          report(sendFailure('queue', error));
        });
      }
    });
  }

  return {
    setReporter: (nextReport) => {
      report = nextReport;
    },
    sendNow: async (channel, data, options) => {
      await sendOnce({ channel, data, options });
    },
    flushNow: () => {
      const sends: InFlight[] = inFlight === null || inFlight.item.flushed ? [] : [inFlight];

      for (const item of queued.splice(0)) {
        const message = composed(item, report);

        if (message === null) {
          item.settle(false);
        } else {
          sends.push({ item, message });
        }
      }

      // Every send starts before the first answer, so all leave while the page still exists.
      for (const { item, message } of sends) {
        item.flushed = true;
        sendOnce(message)
          .then(item.settle)
          .catch((error) => {
            report(sendFailure(message.channel, error));
          });
      }
    },
    enqueue: async (channel, data, options) => {
      await push(channel, () => data, options);
    },
    enqueueReported: (channel, data, options) => push(channel, () => data, options),
    enqueueComposed: async (channel, compose, options) => {
      await push(channel, compose, options);
    },
  };
}

// A composer that throws sends nothing, like one that returns `null`.
function composed(item: QueuedSend, report: (failure: SendFailure) => void): Message | null {
  try {
    const data = item.compose();

    return data === null ? null : { channel: item.channel, data, options: item.options };
  } catch (error) {
    report(sendFailure(item.channel, error));

    return null;
  }
}

function sendFailure(channel: string, cause: unknown): SendFailure {
  return new SendFailure({ kind: 'failed', reason: String(cause), channel });
}

function taggedSendFailure(
  failure: SendFailure | { kind: 'rate-limited' | 'failed'; reason?: string; channel?: string },
): SendFailure {
  return failure instanceof SendFailure ? failure : new SendFailure(failure);
}

function waitWithTimer(milliseconds: number): Promise<void> {
  if (milliseconds <= 0) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}
