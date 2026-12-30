// The header balance after a failed load (audit2 security-api-5, 30 Dec 2026).
//
// One failed /balance (a deploy restart answering 502 for a few seconds) used
// to leave the pill on "₦ …" ("Balance loading") until the app was refocused.
// Now a failed read is tried again after 2 s, 5 s and 15 s; after that the
// pill says it could not load ("₦ —"), and the next time any call to Nella
// succeeds the balance is read again. A good answer always clears the failed
// state. Kept free of React so it can be tested on its own.

export const BALANCE_RETRY_DELAYS_MS = [2_000, 5_000, 15_000] as const;

export interface BalanceLoader {
  /** Read the balance now (a fresh cycle of retries). */
  load(): void;
  /** Something else just reached Nella: if the balance is in its failed state, read it again. */
  nudge(): void;
  /** Stop: no more reads or timers. */
  dispose(): void;
}

export function createBalanceLoader(opts: {
  fetch: () => Promise<number>;
  onValue: (minor: number) => void;
  onFailed: (failed: boolean) => void;
  delays?: readonly number[];
}): BalanceLoader {
  const delays = opts.delays ?? BALANCE_RETRY_DELAYS_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let failed = false;
  let inFlight = false;
  let disposed = false;

  const clear = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const run = () => {
    if (disposed || inFlight) return;
    inFlight = true;
    opts
      .fetch()
      .then((minor) => {
        inFlight = false;
        if (disposed) return;
        attempt = 0;
        clear();
        if (failed) {
          failed = false;
          opts.onFailed(false);
        }
        opts.onValue(minor);
      })
      .catch(() => {
        inFlight = false;
        if (disposed) return;
        const wait = delays[attempt];
        if (wait === undefined) {
          attempt = 0;
          if (!failed) {
            failed = true;
            opts.onFailed(true);
          }
          return;
        }
        attempt += 1;
        clear();
        timer = setTimeout(() => {
          timer = null;
          run();
        }, wait);
      });
  };

  return {
    load() {
      clear();
      attempt = 0;
      run();
    },
    nudge() {
      if (failed && timer === null) {
        attempt = 0;
        run();
      }
    },
    dispose() {
      disposed = true;
      clear();
    },
  };
}
