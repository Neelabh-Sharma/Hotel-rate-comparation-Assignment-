import 'dotenv/config';
import { NativeConnection, Worker } from '@temporalio/worker';
import * as activities from './activities/supplierActivities';
import { TASK_QUEUE } from './shared/constants';

async function run(): Promise<void> {
  const address = process.env.TEMPORAL_ADDRESS || 'localhost:7233';
  console.log(`[Worker] Connecting to Temporal at ${address}...`);

  const connection = await NativeConnection.connect({ address });
  let worker: Worker | undefined;
  let shuttingDown = false;

  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[Worker] Received ${signal}, shutting down gracefully...`);
    worker?.shutdown();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  try {
    worker = await Worker.create({
      connection,
      taskQueue: TASK_QUEUE,
      workflowsPath: require.resolve('./workflows/hotelSearchWorkflow'),
      activities,
    });

    console.log(`[Worker] Listening on task queue "${TASK_QUEUE}"`);
    await worker.run();
    console.log('[Worker] Shutdown complete');
  } finally {
    process.removeListener('SIGINT', shutdown);
    process.removeListener('SIGTERM', shutdown);
    await connection.close();
  }
}

run().catch((err: unknown) => {
  console.error('[Worker] Fatal error:', err);
  process.exit(1);
});
