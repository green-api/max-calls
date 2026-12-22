export class GreenApiError extends Error {
  public constructor(
    public readonly method: string,
    public readonly status: number,
    public readonly body: string,
  ) {
    super(`${method} failed: ${status} ${body}`);
    this.name = 'GreenApiError';
  }

  public get reason(): string {
    try {
      const message = (JSON.parse(this.body) as { message?: unknown }).message;

      return typeof message === 'string' ? message : this.body;
    } catch {
      return this.body;
    }
  }
}
