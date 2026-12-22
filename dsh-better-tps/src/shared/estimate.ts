import { estimateTokenCount } from "tokenx";

/** An open run longer than this is committed in pieces, which bounds the cost of a fragment. */
const MAX_OPEN = 512;
const PIECE = 256;

/**
 * The last place the text can be split without changing its estimate: before a
 * letter or digit that follows a separator, where tokenx always starts a new segment.
 */
const LAST_CUT = /^[^]*[\s.,!?;:(){}[\]<>/\\|=+*`_"、。，！？：；（）-](?=[\p{L}\p{N}])/u;

/** Running token estimate of one text stream, independent of how the text is split. */
export class TokenEstimator {
  #committed = 0;
  #open = "";
  #peak = 0;

  /**
   * Add one fragment.
   * @returns the tokens that arrived with it. A fragment can complete a word and
   * so lower the total; that correction never counts as negative arrival.
   */
  add(text: string): number {
    this.#open += text;
    const cut = LAST_CUT.exec(this.#open)?.[0].length ?? 0;
    if (cut > 0) this.#commit(cut);
    while (this.#open.length > MAX_OPEN) this.#commit(PIECE);
    const arrived = Math.max(0, this.total - this.#peak);
    this.#peak += arrived;
    return arrived;
  }

  /** End the current run, so text of the next content block is not joined to it. */
  flush(): void {
    this.#commit(this.#open.length);
  }

  get total(): number {
    return this.#committed + estimateTokenCount(this.#open);
  }

  #commit(length: number): void {
    this.#committed += estimateTokenCount(this.#open.slice(0, length));
    this.#open = this.#open.slice(length);
  }
}
