interface QueueJob {
  key: string;
  task: () => Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

export class FastPathQueue {
  private readonly jobs: QueueJob[] = [];
  private readonly activeKeys = new Set<string>();

  constructor(
    private readonly concurrency = 4,
    private readonly maxPending = 1000
  ) {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new Error('FastPathQueue concurrency harus berupa integer positif.');
    }
    if (!Number.isInteger(maxPending) || maxPending < 1) {
      throw new Error('FastPathQueue maxPending harus berupa integer positif.');
    }
  }

  enqueue(key: string, task: () => Promise<void>): Promise<void> {
    if (this.jobs.length >= this.maxPending) {
      return Promise.reject(new Error(`FastPathQueue penuh (maks. ${this.maxPending} pesan menunggu).`));
    }

    return new Promise<void>((resolve, reject) => {
      this.jobs.push({ key, task, resolve, reject });
      this.drain();
    });
  }

  get pendingCount(): number {
    return this.jobs.length;
  }

  private drain(): void {
    while (this.activeKeys.size < this.concurrency) {
      const nextIndex = this.jobs.findIndex((job) => !this.activeKeys.has(job.key));
      if (nextIndex < 0) return;
      const [job] = this.jobs.splice(nextIndex, 1);
      if (!job) return;

      this.activeKeys.add(job.key);
      void Promise.resolve()
        .then(job.task)
        .then(job.resolve, job.reject)
        .finally(() => {
          this.activeKeys.delete(job.key);
          this.drain();
        });
    }
  }
}
