import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
import {
  Client,
  Connection,
  WorkflowExecutionAlreadyStartedError,
  WorkflowFailedError,
  WorkflowNotFoundError,
} from '@temporalio/client';
import { ApplicationFailure, CancelledFailure } from '@temporalio/common';
import {
  DEFAULT_BACKEND_PORT,
  DEFAULT_FRONTEND_URL,
  TASK_QUEUE,
} from './shared/constants';
import type { SearchRequest } from './shared/types';
import { mockSuppliersRouter } from './suppliers/mockSuppliers';
import type { compareHotelRatesWorkflow } from './workflows/hotelSearchWorkflow';

const PORT = Number(process.env.PORT) || DEFAULT_BACKEND_PORT;
const FRONTEND_URL = process.env.FRONTEND_URL || DEFAULT_FRONTEND_URL;
const TEMPORAL_ADDRESS = process.env.TEMPORAL_ADDRESS || 'localhost:7233';
const SUPPLIER_BASE_URL = process.env.SUPPLIER_BASE_URL || `http://localhost:${PORT}`;

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ID_REGEX = /^[a-zA-Z0-9_-]{1,100}$/;

function isValidDateString(value: string): boolean {
  if (!DATE_REGEX.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function extractFailureDetails(details: unknown): string[] {
  if (!Array.isArray(details)) {
    return [];
  }
  if (details.length === 1 && Array.isArray(details[0])) {
    return details[0].map((item) => String(item));
  }
  return details.map((item) => String(item));
}

export function toWorkflowId(searchId: string): string {
  return searchId.startsWith('hotel-search-') ? searchId : `hotel-search-${searchId}`;
}

let temporalClientPromise: Promise<Client> | null = null;
let injectedClient: Client | null = null;

export function setTemporalClientForTesting(client: Client | null): void {
  injectedClient = client;
}

async function getTemporalClient(): Promise<Client> {
  if (injectedClient) {
    return injectedClient;
  }
  if (!temporalClientPromise) {
    temporalClientPromise = Connection.connect({ address: TEMPORAL_ADDRESS })
      .then((connection) => new Client({ connection }))
      .catch((err: unknown) => {
        temporalClientPromise = null;
        throw err;
      });
  }
  return temporalClientPromise;
}

export const app = express();

app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        origin === FRONTEND_URL ||
        /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
      ) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  })
);
app.use(express.json());

// Mount mock hotel suppliers at root so /supplierA/hotels and /supplierB/hotels are live.
app.use(mockSuppliersRouter);

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'hotel-rate-comparator' });
});

app.post('/api/search-hotels', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Partial<SearchRequest>;

  if (typeof body.city !== 'string') {
    res.status(400).json({ status: 'ERROR', error: 'city is required and must be a string' });
    return;
  }
  const city = body.city.trim();
  if (city.length === 0) {
    res.status(400).json({ status: 'ERROR', error: 'city must not be empty' });
    return;
  }
  if (city.length > 80) {
    res.status(400).json({ status: 'ERROR', error: 'city must be at most 80 characters' });
    return;
  }

  if (typeof body.checkIn !== 'string' || !isValidDateString(body.checkIn)) {
    res.status(400).json({ status: 'ERROR', error: 'checkIn must be a valid YYYY-MM-DD date' });
    return;
  }
  if (typeof body.checkOut !== 'string' || !isValidDateString(body.checkOut)) {
    res.status(400).json({ status: 'ERROR', error: 'checkOut must be a valid YYYY-MM-DD date' });
    return;
  }
  if (body.checkOut <= body.checkIn) {
    res.status(400).json({ status: 'ERROR', error: 'checkOut must be strictly after checkIn' });
    return;
  }

  let searchId: string;
  let workflowId: string;

  if (body.searchId !== undefined && body.searchId !== null && body.searchId !== '') {
    if (typeof body.searchId !== 'string') {
      res.status(400).json({ status: 'ERROR', error: 'searchId must be a string' });
      return;
    }
    const candidateId = body.searchId.trim();
    if (!ID_REGEX.test(candidateId)) {
      res.status(400).json({
        status: 'ERROR',
        error: 'searchId must contain only alphanumeric characters, "-", or "_" (max 100 chars)',
      });
      return;
    }
    searchId = candidateId;
    workflowId = toWorkflowId(searchId);
  } else if (body.workflowId !== undefined && body.workflowId !== null && body.workflowId !== '') {
    if (typeof body.workflowId !== 'string') {
      res.status(400).json({ status: 'ERROR', error: 'workflowId must be a string' });
      return;
    }
    const candidateId = body.workflowId.trim();
    if (!ID_REGEX.test(candidateId)) {
      res.status(400).json({
        status: 'ERROR',
        error: 'workflowId must contain only alphanumeric characters, "-", or "_" (max 100 chars)',
      });
      return;
    }
    workflowId = candidateId;
    searchId = candidateId;
  } else {
    searchId = crypto.randomUUID();
    workflowId = toWorkflowId(searchId);
  }

  let clientDisconnected = false;
  let activeHandle: Awaited<ReturnType<Client['workflow']['start']>> | null = null;

  const onClose = (): void => {
    if (!res.writableEnded) {
      clientDisconnected = true;
      if (activeHandle) {
        activeHandle.cancel().catch(() => {});
      }
    }
  };
  res.on('close', onClose);

  try {
    const client = await getTemporalClient();

    const handle = await client.workflow.start<typeof compareHotelRatesWorkflow>(
      'compareHotelRatesWorkflow',
      {
        taskQueue: TASK_QUEUE,
        workflowId,
        args: [
          {
            city,
            checkIn: body.checkIn,
            checkOut: body.checkOut,
            baseUrl: process.env.SUPPLIER_BASE_URL || SUPPLIER_BASE_URL,
            requestId: workflowId,
          },
        ],
      }
    );

    activeHandle = handle;
    if (clientDisconnected) {
      handle.cancel().catch(() => {});
    }

    const result = await handle.result();
    if (!res.writableEnded) {
      res.status(200).json({ ...result, searchId, workflowId });
    }
  } catch (err: unknown) {
    if (res.writableEnded) {
      return;
    }

    if (
      err instanceof CancelledFailure ||
      (err instanceof WorkflowFailedError && err.cause instanceof CancelledFailure)
    ) {
      res.status(499).json({
        status: 'CANCELLED',
        message: 'Search was cancelled',
        searchId,
        workflowId,
      });
      return;
    }

    if (
      err instanceof WorkflowFailedError &&
      err.cause instanceof ApplicationFailure &&
      err.cause.type === 'ALL_SUPPLIERS_FAILED'
    ) {
      res.status(502).json({
        status: 'ERROR',
        error: 'All hotel suppliers failed',
        details: extractFailureDetails(err.cause.details),
        searchId,
        workflowId,
      });
      return;
    }

    if (err instanceof WorkflowExecutionAlreadyStartedError) {
      res.status(409).json({
        status: 'ERROR',
        error: 'A search with this workflowId is already running',
        searchId,
        workflowId,
      });
      return;
    }

    console.error(`[Server] Error handling /api/search-hotels (workflowId=${workflowId}):`, err);
    res.status(500).json({
      status: 'ERROR',
      error: err instanceof Error ? err.message : 'Unexpected server error',
      searchId,
      workflowId,
    });
  } finally {
    res.removeListener('close', onClose);
  }
});

async function handleCancelRequest(
  rawId: string | string[] | undefined,
  resolveWorkflowId: (id: string) => string,
  res: Response
): Promise<void> {
  const id = typeof rawId === 'string' ? rawId.trim() : '';

  if (!ID_REGEX.test(id)) {
    res.status(400).json({
      status: 'ERROR',
      error: 'Invalid searchId',
    });
    return;
  }

  const workflowId = resolveWorkflowId(id);

  try {
    const client = await getTemporalClient();
    await client.workflow.getHandle(workflowId).cancel();
    res.status(200).json({
      status: 'CANCEL_REQUESTED',
      searchId: id,
      workflowId,
    });
  } catch (err: unknown) {
    if (err instanceof WorkflowNotFoundError) {
      const msg = err.message.toLowerCase();
      if (msg.includes('already completed') || msg.includes('already terminated')) {
        res.status(409).json({
          status: 'ERROR',
          error: 'Workflow has already completed',
          searchId: id,
          workflowId,
        });
        return;
      }
      res.status(404).json({
        status: 'ERROR',
        error: 'Workflow not found',
        searchId: id,
        workflowId,
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Failed to cancel workflow';
    const lower = message.toLowerCase();
    if (lower.includes('not found')) {
      res.status(404).json({ status: 'ERROR', error: message, searchId: id, workflowId });
      return;
    }
    if (
      lower.includes('already completed') ||
      lower.includes('already cancelled') ||
      lower.includes('already terminated')
    ) {
      res.status(409).json({ status: 'ERROR', error: message, searchId: id, workflowId });
      return;
    }

    console.error(`[Server] Error cancelling workflow ${workflowId}:`, err);
    res.status(500).json({
      status: 'ERROR',
      error: message,
      searchId: id,
      workflowId,
    });
  }
}

app.delete('/api/search-hotels/:searchId', async (req: Request, res: Response) => {
  await handleCancelRequest(req.params.searchId, toWorkflowId, res);
});

app.post('/api/search-hotels/:workflowId/cancel', async (req: Request, res: Response) => {
  await handleCancelRequest(req.params.workflowId, (id) => id, res);
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`[Server] Listening on http://localhost:${PORT}`);
    console.log(`[Server] Allowing CORS from ${FRONTEND_URL}`);
    console.log(`[Server] Temporal address: ${TEMPORAL_ADDRESS}`);
    console.log(`[Server] Supplier base URL: ${SUPPLIER_BASE_URL}`);
  });
}
