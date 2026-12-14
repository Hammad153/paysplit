import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

export type AfterCommit = (callback: () => Promise<unknown> | unknown) => void;

/**
 * Executes database work inside a single ACID transaction and queues side effects
 * (jobs, emails) to run only after the transaction commits.
 */
@Injectable()
export class TxService {
  private readonly logger = new Logger('Tx');

  constructor(private readonly dataSource: DataSource) {}

  async run<T>(work: (manager: EntityManager, registerAfterCommit: AfterCommit) => Promise<T>): Promise<T> {
    const postCommitCallbacks: Array<() => Promise<unknown> | unknown> = [];
    const output = await this.dataSource.transaction((manager) =>
      work(manager, (callback) => postCommitCallbacks.push(callback)),
    );

    for (const callback of postCommitCallbacks) {
      try {
        await callback();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(`after-commit side effect failed: ${message}`);
      }
    }

    return output;
  }

  get manager(): EntityManager {
    return this.dataSource.manager;
  }
}
