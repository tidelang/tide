// What a learner has done with the challenges, kept in their own browser:
// there are no accounts, and nothing is sent anywhere. Each challenge has
// one entry in the browser's `localStorage`, which stays there after the
// page is closed.
//
// Everything here works without it, too. A browser can refuse storage (some
// do in private windows, or when cookies are blocked) or run out of room.
// Then challenges can still be solved, and only the remembering is lost.

/** The part of `localStorage` used here, so the tests can pass in their own. */
export interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface Entry {
  /** The learner's code. Left out while it's the same as the starting code. */
  code?: string;
  solved?: boolean;
}

export class Progress {
  /**
   * `open` gives the storage. It's a function because in a browser that
   * refuses storage, even reading `window.localStorage` is an error.
   *
   * `id` is the challenge's folder and name, like "lists/playlist". Changing
   * a challenge's id makes it a new challenge to everyone who solved it.
   */
  constructor(
    private readonly open: () => Store,
    private readonly id: string,
  ) {}

  /** The code the learner left here, or null if they haven't changed any. */
  get code(): string | null {
    return this.read().code ?? null;
  }

  /** Keeps the learner's code; null when it's back to the starting code. */
  saveCode(code: string | null): void {
    this.change({ code: code ?? undefined });
  }

  get solved(): boolean {
    return this.read().solved ?? false;
  }

  /** Solved stays solved, even if the code is changed or reset later. */
  saveSolved(): void {
    this.change({ solved: true });
  }

  private get key(): string {
    return `tide:challenge:${this.id}`;
  }

  /** Only what has the right shape counts: anything could be in there, from an old version or edited by hand. */
  private read(): Entry {
    try {
      const saved: unknown = JSON.parse(this.open().getItem(this.key) ?? "{}");
      const { code, solved } = saved as Record<string, unknown>;
      return { code: typeof code === "string" ? code : undefined, solved: solved === true };
    } catch {
      return {};
    }
  }

  /** Reads the entry again first, since another tab may have changed the rest of it. */
  private change(part: Entry): void {
    const { code, solved } = { ...this.read(), ...part };
    try {
      if (code === undefined && !solved) this.open().removeItem(this.key);
      else this.open().setItem(this.key, JSON.stringify({ code, solved }));
    } catch {
      // Not kept, but the challenge still works.
    }
  }
}
