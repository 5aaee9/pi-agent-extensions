import { formatSeconds } from "../text.ts";

const VISIBLE_COUNTDOWN_MS = 60_000;
const TICK_MS = 1000;

export interface AnswerTimer {
  /** The countdown, once it is close enough to matter. */
  notice: () => string | undefined;
  stop: () => void;
}

/** Runs out unless someone shows they are at the terminal; the caller stops it when they do. */
export function startAnswerTimer(args: {
  seconds: number;
  onExpire: () => void;
  onTick: () => void;
}): AnswerTimer {
  const deadline = Date.now() + args.seconds * 1000;
  let timer: NodeJS.Timeout | undefined;

  const wait = () => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      timer = undefined;
      args.onExpire();
      return;
    }
    const untilNextChange =
      remaining > VISIBLE_COUNTDOWN_MS
        ? remaining - VISIBLE_COUNTDOWN_MS
        : remaining % TICK_MS || TICK_MS;
    timer = setTimeout(() => {
      args.onTick();
      wait();
    }, untilNextChange);
  };
  if (args.seconds > 0) {
    wait();
  }

  return {
    notice() {
      const remaining = deadline - Date.now();
      return timer && remaining <= VISIBLE_COUNTDOWN_MS
        ? `Continuing without an answer in ${formatSeconds(Math.max(1, Math.ceil(remaining / 1000)))}. Press any key to stay.`
        : undefined;
    },
    stop() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
