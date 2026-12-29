import { Context } from '@temporalio/activity';
import type { Hotel, SupplierName, SupplierResult } from '../shared/types';

export interface FetchHotelsInput {
  supplier: SupplierName;
  baseUrl: string;
  city: string;
  checkIn: string;
  checkOut: string;
  requestId: string;
}

const SUPPLIER_PATHS: Record<SupplierName, string> = {
  'Supplier A': '/supplierA/hotels',
  'Supplier B': '/supplierB/hotels',
};

const HEARTBEAT_INTERVAL_MS = 300;

export async function fetchHotelsFromSupplier(input: FetchHotelsInput): Promise<SupplierResult> {
  const ctx = Context.current();
  const baseUrl = input.baseUrl.replace(/\/+$/, '');
  const path = SUPPLIER_PATHS[input.supplier];
  const params = new URLSearchParams({
    city: input.city,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    requestId: input.requestId,
  });
  const url = `${baseUrl}${path}?${params.toString()}`;

  const heartbeatInterval = setInterval(() => {
    ctx.heartbeat();
  }, HEARTBEAT_INTERVAL_MS);

  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: ctx.cancellationSignal,
    });

    if (!response.ok) {
      throw new Error(`${input.supplier} returned HTTP ${response.status}`);
    }

    const data: unknown = await response.json();
    if (!Array.isArray(data)) {
      throw new Error(`${input.supplier} returned invalid response format (expected array)`);
    }

    return {
      supplier: input.supplier,
      hotels: data as Hotel[],
    };
  } finally {
    clearInterval(heartbeatInterval);
  }
}
