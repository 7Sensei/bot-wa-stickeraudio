const delay = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

export class OutboundThrottle {
  private tail: Promise<void> = Promise.resolve();
  private lastOperationAt = 0;

  constructor(private readonly minimumIntervalMs = 900) {
    if (!Number.isFinite(minimumIntervalMs) || minimumIntervalMs < 0) {
      throw new Error('OutboundThrottle interval harus berupa angka non-negatif.');
    }
  }

  enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(async () => {
      const remaining = this.minimumIntervalMs - (Date.now() - this.lastOperationAt);
      if (remaining > 0) await delay(remaining);
      try {
        return await operation();
      } finally {
        this.lastOperationAt = Date.now();
      }
    });
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }
}
