import {
  ActivityCancellationType,
  ApplicationFailure,
  CancellationScope,
  CancelledFailure,
  isCancellation,
  proxyActivities,
} from '@temporalio/workflow';
import type * as activities from '../activities/supplierActivities';
import { SUPPLIER_TIMEOUT_MS } from '../shared/constants';
import type {
  ComparisonOutcome,
  SupplierName,
  SupplierResult,
  SupplierSettled,
} from '../shared/types';
import { selectBestHotel } from './comparator';

export interface CompareHotelRatesInput {
  city: string;
  checkIn: string;
  checkOut: string;
  baseUrl: string;
  requestId: string;
}

const { fetchHotelsFromSupplier } = proxyActivities<typeof activities>({
  startToCloseTimeout: '10s',
  heartbeatTimeout: '1s',
  cancellationType: ActivityCancellationType.TRY_CANCEL,
  retry: {
    initialInterval: '500ms',
    backoffCoefficient: 2,
    maximumAttempts: 3,
  },
});

function extractErrorMessage(reason: unknown): string {
  if (reason && typeof reason === 'object') {
    const err = reason as { cause?: { message?: unknown }; message?: unknown };
    if (err.cause && typeof err.cause.message === 'string' && err.cause.message.length > 0) {
      return err.cause.message;
    }
    if (typeof err.message === 'string' && err.message.length > 0) {
      return err.message;
    }
  }
  return 'Unknown error';
}

function toSupplierSettled(
  supplier: SupplierName,
  result: PromiseSettledResult<SupplierResult>
): SupplierSettled {
  if (result.status === 'fulfilled') {
    return {
      supplier,
      ok: true,
      hotels: result.value.hotels,
    };
  }

  const timedOut = isCancellation(result.reason);
  return {
    supplier,
    ok: false,
    timedOut,
    error: timedOut ? 'Timed out' : extractErrorMessage(result.reason),
  };
}

export async function compareHotelRatesWorkflow(
  input: CompareHotelRatesInput
): Promise<Exclude<ComparisonOutcome, { status: 'ERROR' }>> {
  const callA = CancellationScope.withTimeout(SUPPLIER_TIMEOUT_MS, () =>
    fetchHotelsFromSupplier({
      supplier: 'Supplier A',
      baseUrl: input.baseUrl,
      city: input.city,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      requestId: input.requestId,
    })
  );

  const callB = CancellationScope.withTimeout(SUPPLIER_TIMEOUT_MS, () =>
    fetchHotelsFromSupplier({
      supplier: 'Supplier B',
      baseUrl: input.baseUrl,
      city: input.city,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      requestId: input.requestId,
    })
  );

  const [resultA, resultB] = await Promise.allSettled([callA, callB]);

  if (CancellationScope.current().consideredCancelled) {
    throw new CancelledFailure('Search cancelled by user');
  }

  const settled: SupplierSettled[] = [
    toSupplierSettled('Supplier A', resultA),
    toSupplierSettled('Supplier B', resultB),
  ];

  const outcome = selectBestHotel(settled);

  if (outcome.status === 'ERROR') {
    throw ApplicationFailure.nonRetryable(
      outcome.error,
      'ALL_SUPPLIERS_FAILED',
      outcome.details
    );
  }

  return outcome;
}
