import { Router, type Request, type Response } from 'express';
import type { Hotel, SupplierName } from '../shared/types';

const FLAKY_TTL_MS = 5 * 60 * 1000;
const FLAKY_MAX_ENTRIES = 500;
const SLOW_DELAY_MS = 8000;
const MODERATE_DELAY_MS = 1200;
const FAST_SECONDARY_DELAY_MS = 100;

interface FlakyEntry {
  count: number;
  updatedAt: number;
}

const flakyAttempts = new Map<string, FlakyEntry>();

function pruneFlakyAttempts(now: number): void {
  for (const [key, entry] of flakyAttempts) {
    if (now - entry.updatedAt > FLAKY_TTL_MS) {
      flakyAttempts.delete(key);
    }
  }

  while (flakyAttempts.size > FLAKY_MAX_ENTRIES) {
    const oldestKey = flakyAttempts.keys().next().value;
    if (oldestKey === undefined) {
      break;
    }
    flakyAttempts.delete(oldestKey);
  }
}

function recordFlakyAttempt(requestId: string): number {
  const now = Date.now();
  pruneFlakyAttempts(now);

  const existing = flakyAttempts.get(requestId);
  const nextCount = existing ? existing.count + 1 : 1;

  // Delete before set so insertion order reflects recency for eviction.
  flakyAttempts.delete(requestId);
  flakyAttempts.set(requestId, { count: nextCount, updatedAt: now });
  pruneFlakyAttempts(now);

  return nextCount;
}

function parseQueryParam(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function formatCityDisplayName(rawCity: string): string {
  const trimmed = rawCity.trim();
  if (!trimmed) {
    return 'City Center';
  }
  return trimmed
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function slugifyCity(rawCity: string): string {
  const normalized = rawCity
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'city';
}

function buildHotels(
  supplierCode: 'a' | 'b',
  cityDisplay: string,
  citySlug: string,
  prices: [number, number]
): Hotel[] {
  if (supplierCode === 'a') {
    return [
      {
        hotelId: `a-${citySlug}-01`,
        name: `The Grand Meridian ${cityDisplay}`,
        price: prices[0],
      },
      {
        hotelId: `a-${citySlug}-02`,
        name: `${cityDisplay} Horizon Lodge`,
        price: prices[1],
      },
    ];
  }

  return [
    {
      hotelId: `b-${citySlug}-01`,
      name: `Harborview Suites ${cityDisplay}`,
      price: prices[0],
    },
    {
      hotelId: `b-${citySlug}-02`,
      name: `The ${cityDisplay} Courtyard Inn`,
      price: prices[1],
    },
  ];
}

function sendDelayedJson(
  res: Response,
  supplier: SupplierName,
  city: string,
  requestId: string,
  delayMs: number,
  payload: Hotel[]
): void {
  const timer = setTimeout(() => {
    if (res.writableEnded) {
      return;
    }
    console.log(
      `[Mock] ${supplier} responded 200 (${payload.length} hotels) after ${delayMs}ms for city=${city} requestId=${requestId}`
    );
    res.status(200).json(payload);
  }, delayMs);

  res.on('close', () => {
    if (!res.writableEnded) {
      clearTimeout(timer);
      console.log(`[Mock] ${supplier} aborted for city=${city} requestId=${requestId}`);
    }
  });
}

function sendImmediateError(
  res: Response,
  supplier: SupplierName,
  city: string,
  requestId: string,
  status: number,
  message: string
): void {
  console.log(
    `[Mock] ${supplier} responded ${status} (${message}) for city=${city} requestId=${requestId}`
  );
  res.status(status).json({ error: message });
}

function sendImmediateJson(
  res: Response,
  supplier: SupplierName,
  city: string,
  requestId: string,
  payload: Hotel[]
): void {
  console.log(
    `[Mock] ${supplier} responded 200 (${payload.length} hotels) for city=${city} requestId=${requestId}`
  );
  res.status(200).json(payload);
}

function handleSupplierRequest(supplier: SupplierName, req: Request, res: Response): void {
  const rawCity = parseQueryParam(req.query.city);
  const checkIn = parseQueryParam(req.query.checkIn);
  const checkOut = parseQueryParam(req.query.checkOut);
  const requestId = parseQueryParam(req.query.requestId) || 'default';

  const scenario = rawCity.trim().toLowerCase();
  const cityDisplay = formatCityDisplayName(rawCity);
  const citySlug = slugifyCity(rawCity);

  console.log(
    `[Mock] ${supplier} hit city=${rawCity || '(empty)'} checkIn=${checkIn} checkOut=${checkOut} requestId=${requestId}`
  );

  if (supplier === 'Supplier A') {
    switch (scenario) {
      case 'cheaper-b':
        sendImmediateJson(res, supplier, rawCity, requestId, buildHotels('a', cityDisplay, citySlug, [180, 225]));
        return;
      case 'tie':
        sendImmediateJson(res, supplier, rawCity, requestId, buildHotels('a', cityDisplay, citySlug, [140, 195]));
        return;
      case 'fail-a':
      case 'fail-both':
        sendImmediateError(res, supplier, rawCity, requestId, 500, 'Supplier A internal error');
        return;
      case 'empty-a':
      case 'empty-both':
        sendImmediateJson(res, supplier, rawCity, requestId, []);
        return;
      case 'delay':
        sendDelayedJson(
          res,
          supplier,
          rawCity,
          requestId,
          MODERATE_DELAY_MS,
          buildHotels('a', cityDisplay, citySlug, [125, 170])
        );
        return;
      case 'slow-a':
      case 'slow-both':
        sendDelayedJson(
          res,
          supplier,
          rawCity,
          requestId,
          SLOW_DELAY_MS,
          buildHotels('a', cityDisplay, citySlug, [130, 175])
        );
        return;
      case 'flaky-a': {
        const attempt = recordFlakyAttempt(requestId);
        if (attempt <= 2) {
          sendImmediateError(
            res,
            supplier,
            rawCity,
            requestId,
            500,
            `Supplier A transient error (attempt ${attempt}/2)`
          );
          return;
        }
        sendImmediateJson(res, supplier, rawCity, requestId, buildHotels('a', cityDisplay, citySlug, [105, 160]));
        return;
      }
      case 'cheaper-a':
      default:
        sendImmediateJson(res, supplier, rawCity, requestId, buildHotels('a', cityDisplay, citySlug, [120, 165]));
        return;
    }
  }

  // Supplier B
  switch (scenario) {
    case 'cheaper-b':
      sendImmediateJson(res, supplier, rawCity, requestId, buildHotels('b', cityDisplay, citySlug, [110, 155]));
      return;
    case 'tie':
      sendImmediateJson(res, supplier, rawCity, requestId, buildHotels('b', cityDisplay, citySlug, [140, 205]));
      return;
    case 'fail-a':
      sendImmediateJson(res, supplier, rawCity, requestId, buildHotels('b', cityDisplay, citySlug, [155, 210]));
      return;
    case 'fail-both':
      sendImmediateError(res, supplier, rawCity, requestId, 500, 'Supplier B internal error');
      return;
    case 'empty-a':
      sendImmediateJson(res, supplier, rawCity, requestId, buildHotels('b', cityDisplay, citySlug, [165, 220]));
      return;
    case 'empty-both':
      sendImmediateJson(res, supplier, rawCity, requestId, []);
      return;
    case 'delay':
      sendImmediateJson(res, supplier, rawCity, requestId, buildHotels('b', cityDisplay, citySlug, [155, 205]));
      return;
    case 'slow-a':
      sendDelayedJson(
        res,
        supplier,
        rawCity,
        requestId,
        FAST_SECONDARY_DELAY_MS,
        buildHotels('b', cityDisplay, citySlug, [145, 190])
      );
      return;
    case 'slow-both':
      sendDelayedJson(
        res,
        supplier,
        rawCity,
        requestId,
        SLOW_DELAY_MS,
        buildHotels('b', cityDisplay, citySlug, [145, 190])
      );
      return;
    case 'flaky-a':
    case 'cheaper-a':
    default:
      sendImmediateJson(res, supplier, rawCity, requestId, buildHotels('b', cityDisplay, citySlug, [150, 200]));
      return;
  }
}

export const mockSuppliersRouter = Router();

mockSuppliersRouter.get('/supplierA/hotels', (req: Request, res: Response) => {
  handleSupplierRequest('Supplier A', req, res);
});

mockSuppliersRouter.get('/supplierB/hotels', (req: Request, res: Response) => {
  handleSupplierRequest('Supplier B', req, res);
});

export default mockSuppliersRouter;
