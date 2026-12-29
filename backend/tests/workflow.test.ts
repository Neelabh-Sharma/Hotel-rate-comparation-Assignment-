import crypto from 'crypto';
import { Context } from '@temporalio/activity';
import { WorkflowFailedError } from '@temporalio/client';
import { ApplicationFailure, CancelledFailure } from '@temporalio/common';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { bundleWorkflowCode } from '@temporalio/worker/lib/workflow/bundler';
import type { FetchHotelsInput } from '../src/activities/supplierActivities';
import { TASK_QUEUE } from '../src/shared/constants';
import type { SupplierResult } from '../src/shared/types';
import { compareHotelRatesWorkflow } from '../src/workflows/hotelSearchWorkflow';

jest.setTimeout(30000);

type ActivityHandler = (input: FetchHotelsInput) => Promise<SupplierResult>;

const defaultHandler: ActivityHandler = async (input) => ({
  supplier: input.supplier,
  hotels: [],
});

let currentHandler: ActivityHandler = defaultHandler;

describe('compareHotelRatesWorkflow', () => {
  let testEnv: TestWorkflowEnvironment;
  let worker: Worker;
  let workerRunPromise: Promise<void>;

  beforeAll(async () => {
    testEnv = await TestWorkflowEnvironment.createTimeSkipping();
    // Load the bundler directly to avoid Jest 29's CJS dynamic import error in Worker.create({ workflowsPath }).
    const workflowBundle = await bundleWorkflowCode({
      workflowsPath: require.resolve('../src/workflows/hotelSearchWorkflow'),
    });
    worker = await Worker.create({
      connection: testEnv.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: {
        fetchHotelsFromSupplier: (input: FetchHotelsInput) => currentHandler(input),
      },
    });
    workerRunPromise = worker.run();
  });

  beforeEach(() => {
    currentHandler = defaultHandler;
  });

  afterAll(async () => {
    if (worker) {
      worker.shutdown();
      await workerRunPromise;
    }
    if (testEnv) {
      await testEnv.teardown();
    }
  });

  const makeInput = (city = 'Delhi') => ({
    city,
    checkIn: '2026-12-30',
    checkOut: '2027-01-02',
    baseUrl: 'http://localhost:3001',
    requestId: `req-${crypto.randomUUID()}`,
  });

  const runWorkflow = (city = 'Delhi') =>
    testEnv.client.workflow.execute(compareHotelRatesWorkflow, {
      taskQueue: TASK_QUEUE,
      workflowId: `test-${crypto.randomUUID()}`,
      args: [makeInput(city)],
    });

  // Basic (7)

  it('1. returns Supplier A cheapest hotel when Supplier A is cheaper', async () => {
    currentHandler = async ({ supplier }) => {
      if (supplier === 'Supplier A') {
        return {
          supplier,
          hotels: [
            { hotelId: 'a1', name: 'The Grand Meridian', price: 120 },
            { hotelId: 'a2', name: 'Horizon Lodge', price: 165 },
          ],
        };
      }
      return {
        supplier,
        hotels: [
          { hotelId: 'b1', name: 'Harborview Suites', price: 150 },
          { hotelId: 'b2', name: 'Courtyard Inn', price: 200 },
        ],
      };
    };

    const result = await runWorkflow('cheaper-a');

    expect(result).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'a1', name: 'The Grand Meridian', price: 120, supplier: 'Supplier A' },
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'OK', hotelCount: 2, lowestPrice: 120 },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 2, lowestPrice: 150 },
      ],
    });
  });

  it('2. returns Supplier B cheapest hotel when Supplier B is cheaper', async () => {
    currentHandler = async ({ supplier }) => {
      if (supplier === 'Supplier A') {
        return {
          supplier,
          hotels: [
            { hotelId: 'a1', name: 'The Grand Meridian', price: 180 },
            { hotelId: 'a2', name: 'Horizon Lodge', price: 225 },
          ],
        };
      }
      return {
        supplier,
        hotels: [
          { hotelId: 'b1', name: 'Harborview Suites', price: 110 },
          { hotelId: 'b2', name: 'Courtyard Inn', price: 155 },
        ],
      };
    };

    const result = await runWorkflow('cheaper-b');

    expect(result).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'b1', name: 'Harborview Suites', price: 110, supplier: 'Supplier B' },
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'OK', hotelCount: 2, lowestPrice: 180 },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 2, lowestPrice: 110 },
      ],
    });
  });

  it('3. picks Supplier A deterministically when both suppliers return the same lowest price', async () => {
    currentHandler = async ({ supplier }) => ({
      supplier,
      hotels: [
        {
          hotelId: supplier === 'Supplier A' ? 'a-99' : 'b-01',
          name: `${supplier} Hotel`,
          price: 140,
        },
      ],
    });

    const result = await runWorkflow('tie');

    expect(result.status).toBe('SUCCESS');
    if (result.status === 'SUCCESS') {
      expect(result.hotel).toEqual({
        hotelId: 'a-99',
        name: 'Supplier A Hotel',
        price: 140,
        supplier: 'Supplier A',
      });
    }
  });

  it('4. returns Supplier B with warning and summary when Supplier A fails all retries', async () => {
    let supplierAAttempts = 0;

    currentHandler = async ({ supplier }) => {
      if (supplier === 'Supplier A') {
        supplierAAttempts += 1;
        throw new Error('Supplier A returned HTTP 500');
      }
      return {
        supplier,
        hotels: [{ hotelId: 'b1', name: 'Harborview Suites', price: 155 }],
      };
    };

    const result = await runWorkflow('fail-a');

    expect(supplierAAttempts).toBe(3);
    expect(result).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'b1', name: 'Harborview Suites', price: 155, supplier: 'Supplier B' },
      warnings: ['Supplier A failed: Supplier A returned HTTP 500'],
      supplierSummaries: [
        {
          supplier: 'Supplier A',
          status: 'FAILED',
          hotelCount: 0,
          message: 'Supplier A failed: Supplier A returned HTTP 500',
        },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 1, lowestPrice: 155 },
      ],
    });
  });

  it('5. rejects with WorkflowFailedError caused by ALL_SUPPLIERS_FAILED when both suppliers fail', async () => {
    currentHandler = async ({ supplier }) => {
      throw new Error(`${supplier} returned HTTP 500`);
    };

    let caughtError: unknown;
    try {
      await runWorkflow('fail-both');
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(WorkflowFailedError);
    const workflowError = caughtError as WorkflowFailedError;
    expect(workflowError.cause).toBeInstanceOf(ApplicationFailure);
    const appFailure = workflowError.cause as ApplicationFailure;
    expect(appFailure.type).toBe('ALL_SUPPLIERS_FAILED');
    expect(appFailure.nonRetryable).toBe(true);
    expect(appFailure.message).toBe('All hotel suppliers failed');
  });

  it('6. returns available hotel when one supplier returns an empty list', async () => {
    currentHandler = async ({ supplier }) => {
      if (supplier === 'Supplier A') {
        return { supplier, hotels: [] };
      }
      return {
        supplier,
        hotels: [{ hotelId: 'b1', name: 'Harborview Suites', price: 165 }],
      };
    };

    const result = await runWorkflow('empty-a');

    expect(result).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'b1', name: 'Harborview Suites', price: 165, supplier: 'Supplier B' },
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'EMPTY', hotelCount: 0 },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 1, lowestPrice: 165 },
      ],
    });
  });

  it('7. returns EMPTY with "No hotels found" when both suppliers return empty lists', async () => {
    currentHandler = async ({ supplier }) => ({
      supplier,
      hotels: [],
    });

    const result = await runWorkflow('empty-both');

    expect(result).toEqual({
      status: 'EMPTY',
      message: 'No hotels found',
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'EMPTY', hotelCount: 0 },
        { supplier: 'Supplier B', status: 'EMPTY', hotelCount: 0 },
      ],
    });
  });

  it('7b. returns EMPTY with "No hotels found" and warning when one supplier is empty and the other fails', async () => {
    let supplierBAttempts = 0;

    currentHandler = async ({ supplier }) => {
      if (supplier === 'Supplier A') {
        return { supplier, hotels: [] };
      }
      supplierBAttempts += 1;
      throw new Error('Supplier B returned HTTP 500');
    };

    const result = await runWorkflow('empty-a-fail-b');

    expect(supplierBAttempts).toBe(3);
    expect(result).toEqual({
      status: 'EMPTY',
      message: 'No hotels found',
      warnings: ['Supplier B failed: Supplier B returned HTTP 500'],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'EMPTY', hotelCount: 0 },
        {
          supplier: 'Supplier B',
          status: 'FAILED',
          hotelCount: 0,
          message: 'Supplier B failed: Supplier B returned HTTP 500',
        },
      ],
    });
  });

  // Advanced (3)

  it('8. cancels a slow supplier (>5s) and returns the fast supplier result with TIMEOUT summary', async () => {
    let slowCancelled = false;
    let resolveSlowCancelled!: () => void;
    const slowCancelledPromise = new Promise<void>((resolve) => {
      resolveSlowCancelled = resolve;
    });

    currentHandler = async ({ supplier }) => {
      if (supplier === 'Supplier A') {
        const ctx = Context.current();
        const onAbort = () => {
          slowCancelled = true;
          resolveSlowCancelled();
        };
        ctx.cancellationSignal.addEventListener('abort', onAbort, { once: true });

        ctx.heartbeat();
        const heartbeatInterval = setInterval(() => {
          ctx.heartbeat();
        }, 150);

        try {
          await ctx.sleep(8000);
          return {
            supplier,
            hotels: [{ hotelId: 'a-slow', name: 'Slow Grand', price: 90 }],
          };
        } finally {
          clearInterval(heartbeatInterval);
          ctx.cancellationSignal.removeEventListener('abort', onAbort);
        }
      }

      return {
        supplier,
        hotels: [{ hotelId: 'b-fast', name: 'Fast Suites', price: 145 }],
      };
    };

    const result = await runWorkflow('slow-a');

    expect(result).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'b-fast', name: 'Fast Suites', price: 145, supplier: 'Supplier B' },
      warnings: ['Supplier A timed out after 5s'],
      supplierSummaries: [
        {
          supplier: 'Supplier A',
          status: 'TIMEOUT',
          hotelCount: 0,
          message: 'Supplier A timed out after 5s',
        },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 1, lowestPrice: 145 },
      ],
    });

    // With TRY_CANCEL, workflow returns before the worker's next heartbeat observes cancellation.
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        slowCancelledPromise,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 3000);
        }),
      ]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
    expect(slowCancelled).toBe(true);
  });

  it('9. retries Supplier A and succeeds on attempt 3 after 2 transient failures', async () => {
    let supplierAAttempts = 0;

    currentHandler = async ({ supplier }) => {
      if (supplier === 'Supplier A') {
        supplierAAttempts += 1;
        if (supplierAAttempts <= 2) {
          throw new Error(`Supplier A transient error (attempt ${supplierAAttempts})`);
        }
        return {
          supplier,
          hotels: [{ hotelId: 'a-flaky', name: 'Lucky Meridian', price: 105 }],
        };
      }
      return {
        supplier,
        hotels: [{ hotelId: 'b1', name: 'Steady Inn', price: 150 }],
      };
    };

    const result = await runWorkflow('flaky-a');

    expect(supplierAAttempts).toBe(3);
    expect(result).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'a-flaky', name: 'Lucky Meridian', price: 105, supplier: 'Supplier A' },
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'OK', hotelCount: 1, lowestPrice: 105 },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 1, lowestPrice: 150 },
      ],
    });
  });

  it('10. cancels workflow cleanly mid-flight and fires activity cancellation signals', async () => {
    const startedSuppliers = new Set<string>();
    const cancelledSuppliers = new Set<string>();
    let resolveBothStarted!: () => void;
    const bothStarted = new Promise<void>((resolve) => {
      resolveBothStarted = resolve;
    });
    let resolveBothCancelled!: () => void;
    const bothCancelled = new Promise<void>((resolve) => {
      resolveBothCancelled = resolve;
    });

    currentHandler = async ({ supplier }) => {
      const ctx = Context.current();
      const onAbort = () => {
        cancelledSuppliers.add(supplier);
        if (cancelledSuppliers.size === 2) {
          resolveBothCancelled();
        }
      };
      ctx.cancellationSignal.addEventListener('abort', onAbort, { once: true });

      ctx.heartbeat();
      const heartbeatInterval = setInterval(() => {
        ctx.heartbeat();
      }, 150);

      startedSuppliers.add(supplier);
      if (startedSuppliers.size === 2) {
        resolveBothStarted();
      }

      try {
        await ctx.sleep(8000);
        return {
          supplier,
          hotels: [{ hotelId: 'late', name: 'Late Hotel', price: 100 }],
        };
      } finally {
        clearInterval(heartbeatInterval);
        ctx.cancellationSignal.removeEventListener('abort', onAbort);
      }
    };

    const workflowId = `cancel-test-${crypto.randomUUID()}`;
    const handle = await testEnv.client.workflow.start(compareHotelRatesWorkflow, {
      taskQueue: TASK_QUEUE,
      workflowId,
      args: [makeInput('slow-both')],
    });

    await bothStarted;
    await handle.cancel();

    let caughtError: unknown;
    try {
      await handle.result();
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(WorkflowFailedError);
    expect((caughtError as WorkflowFailedError).cause).toBeInstanceOf(CancelledFailure);

    const description = await handle.describe();
    expect(description.status.name).toBe('CANCELLED');

    // With TRY_CANCEL, wait for the activities' heartbeat loop to receive cancellation.
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        bothCancelled,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 3000);
        }),
      ]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
    expect(cancelledSuppliers.has('Supplier A')).toBe(true);
    expect(cancelledSuppliers.has('Supplier B')).toBe(true);
  });
});
