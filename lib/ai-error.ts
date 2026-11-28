/** A failure from any AI provider, with a message that is safe to show to the user. */
export class AiError extends Error {
  constructor(
    message: string,
    /** HTTP-style status: 429 rate limit, 503 overloaded, 504 timeout, 422 bad reply, ... */
    public readonly status: number,
    /** False when waiting won't help (bad key, no credits, daily quota), so nobody should retry. */
    public readonly retryable = true,
  ) {
    super(message);
    this.name = "AiError";
  }
}
