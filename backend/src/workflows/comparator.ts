import { SUPPLIER_TIMEOUT_MS } from '../shared/constants';
import type {
  ComparisonOutcome,
  HotelWithSupplier,
  SupplierSettled,
  SupplierSummary,
} from '../shared/types';

function isBetterHotel(candidate: HotelWithSupplier, best: HotelWithSupplier): boolean {
  if (candidate.price !== best.price) {
    return candidate.price < best.price;
  }
  if (candidate.supplier !== best.supplier) {
    return candidate.supplier === 'Supplier A';
  }
  return candidate.hotelId < best.hotelId;
}

export function selectBestHotel(results: SupplierSettled[]): ComparisonOutcome {
  const supplierSummaries: SupplierSummary[] = [];
  const warnings: string[] = [];
  const candidates: HotelWithSupplier[] = [];
  let failedCount = 0;

  for (const result of results) {
    if (!result.ok) {
      failedCount += 1;
      if (result.timedOut) {
        const message = `${result.supplier} timed out after ${SUPPLIER_TIMEOUT_MS / 1000}s`;
        warnings.push(message);
        supplierSummaries.push({
          supplier: result.supplier,
          status: 'TIMEOUT',
          hotelCount: 0,
          message,
        });
      } else {
        const message = `${result.supplier} failed: ${result.error}`;
        warnings.push(message);
        supplierSummaries.push({
          supplier: result.supplier,
          status: 'FAILED',
          hotelCount: 0,
          message,
        });
      }
      continue;
    }

    if (result.hotels.length === 0) {
      supplierSummaries.push({
        supplier: result.supplier,
        status: 'EMPTY',
        hotelCount: 0,
      });
      continue;
    }

    let lowestPrice = result.hotels[0].price;
    for (const hotel of result.hotels) {
      if (hotel.price < lowestPrice) {
        lowestPrice = hotel.price;
      }
      candidates.push({
        hotelId: hotel.hotelId,
        name: hotel.name,
        price: hotel.price,
        supplier: result.supplier,
      });
    }

    supplierSummaries.push({
      supplier: result.supplier,
      status: 'OK',
      hotelCount: result.hotels.length,
      lowestPrice,
    });
  }

  if (results.length > 0 && failedCount === results.length) {
    return {
      status: 'ERROR',
      error: 'All hotel suppliers failed',
      details: warnings,
      supplierSummaries,
    };
  }

  if (candidates.length === 0) {
    return {
      status: 'EMPTY',
      message: 'No hotels found',
      warnings,
      supplierSummaries,
    };
  }

  let winner = candidates[0];
  for (let i = 1; i < candidates.length; i += 1) {
    if (isBetterHotel(candidates[i], winner)) {
      winner = candidates[i];
    }
  }

  return {
    status: 'SUCCESS',
    hotel: winner,
    warnings,
    supplierSummaries,
  };
}
