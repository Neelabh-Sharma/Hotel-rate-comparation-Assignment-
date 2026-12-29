import { selectBestHotel } from '../src/workflows/comparator';
import type { SupplierSettled } from '../src/shared/types';

describe('selectBestHotel', () => {
  it('picks Supplier A when Supplier A is cheaper', () => {
    const results: SupplierSettled[] = [
      {
        supplier: 'Supplier A',
        ok: true,
        hotels: [{ hotelId: 'a1', name: 'Alpha Inn', price: 120 }],
      },
      {
        supplier: 'Supplier B',
        ok: true,
        hotels: [{ hotelId: 'b1', name: 'Beta Suites', price: 150 }],
      },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'a1', name: 'Alpha Inn', price: 120, supplier: 'Supplier A' },
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'OK', hotelCount: 1, lowestPrice: 120 },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 1, lowestPrice: 150 },
      ],
    });
  });

  it('picks Supplier B when Supplier B is cheaper', () => {
    const results: SupplierSettled[] = [
      {
        supplier: 'Supplier A',
        ok: true,
        hotels: [{ hotelId: 'a1', name: 'Alpha Inn', price: 200 }],
      },
      {
        supplier: 'Supplier B',
        ok: true,
        hotels: [{ hotelId: 'b1', name: 'Beta Suites', price: 145 }],
      },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'b1', name: 'Beta Suites', price: 145, supplier: 'Supplier B' },
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'OK', hotelCount: 1, lowestPrice: 200 },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 1, lowestPrice: 145 },
      ],
    });
  });

  it('breaks cross-supplier price ties in favor of Supplier A regardless of input order', () => {
    const results: SupplierSettled[] = [
      {
        supplier: 'Supplier B',
        ok: true,
        hotels: [{ hotelId: 'b0', name: 'Beta Budget', price: 100 }],
      },
      {
        supplier: 'Supplier A',
        ok: true,
        hotels: [{ hotelId: 'a9', name: 'Alpha Plaza', price: 100 }],
      },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'a9', name: 'Alpha Plaza', price: 100, supplier: 'Supplier A' },
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier B', status: 'OK', hotelCount: 1, lowestPrice: 100 },
        { supplier: 'Supplier A', status: 'OK', hotelCount: 1, lowestPrice: 100 },
      ],
    });
  });

  it('returns Supplier B as winner with warning and summary when Supplier A fails', () => {
    const results: SupplierSettled[] = [
      {
        supplier: 'Supplier A',
        ok: false,
        timedOut: false,
        error: '503 Service Unavailable',
      },
      {
        supplier: 'Supplier B',
        ok: true,
        hotels: [{ hotelId: 'b1', name: 'Beta Suites', price: 180 }],
      },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'b1', name: 'Beta Suites', price: 180, supplier: 'Supplier B' },
      warnings: ['Supplier A failed: 503 Service Unavailable'],
      supplierSummaries: [
        {
          supplier: 'Supplier A',
          status: 'FAILED',
          hotelCount: 0,
          message: 'Supplier A failed: 503 Service Unavailable',
        },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 1, lowestPrice: 180 },
      ],
    });
  });

  it('returns Supplier A as winner with timeout warning when Supplier B times out', () => {
    const results: SupplierSettled[] = [
      {
        supplier: 'Supplier A',
        ok: true,
        hotels: [{ hotelId: 'a1', name: 'Alpha Inn', price: 160 }],
      },
      {
        supplier: 'Supplier B',
        ok: false,
        timedOut: true,
        error: 'Activity timed out',
      },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'a1', name: 'Alpha Inn', price: 160, supplier: 'Supplier A' },
      warnings: ['Supplier B timed out after 5s'],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'OK', hotelCount: 1, lowestPrice: 160 },
        {
          supplier: 'Supplier B',
          status: 'TIMEOUT',
          hotelCount: 0,
          message: 'Supplier B timed out after 5s',
        },
      ],
    });
  });

  it('returns ERROR when both suppliers fail', () => {
    const results: SupplierSettled[] = [
      {
        supplier: 'Supplier A',
        ok: false,
        timedOut: true,
        error: 'Timed out',
      },
      {
        supplier: 'Supplier B',
        ok: false,
        timedOut: false,
        error: 'Connection refused',
      },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'ERROR',
      error: 'All hotel suppliers failed',
      details: ['Supplier A timed out after 5s', 'Supplier B failed: Connection refused'],
      supplierSummaries: [
        {
          supplier: 'Supplier A',
          status: 'TIMEOUT',
          hotelCount: 0,
          message: 'Supplier A timed out after 5s',
        },
        {
          supplier: 'Supplier B',
          status: 'FAILED',
          hotelCount: 0,
          message: 'Supplier B failed: Connection refused',
        },
      ],
    });
  });

  it('succeeds when one supplier returns empty and the other has hotels', () => {
    const results: SupplierSettled[] = [
      {
        supplier: 'Supplier A',
        ok: true,
        hotels: [],
      },
      {
        supplier: 'Supplier B',
        ok: true,
        hotels: [{ hotelId: 'b2', name: 'Harbor View', price: 210 }],
      },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'b2', name: 'Harbor View', price: 210, supplier: 'Supplier B' },
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'EMPTY', hotelCount: 0 },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 1, lowestPrice: 210 },
      ],
    });
  });

  it('returns EMPTY with "No hotels found" when both suppliers return empty lists', () => {
    const results: SupplierSettled[] = [
      { supplier: 'Supplier A', ok: true, hotels: [] },
      { supplier: 'Supplier B', ok: true, hotels: [] },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'EMPTY',
      message: 'No hotels found',
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'EMPTY', hotelCount: 0 },
        { supplier: 'Supplier B', status: 'EMPTY', hotelCount: 0 },
      ],
    });
  });

  it('returns EMPTY with "No hotels found" and warning when one supplier is empty and the other fails', () => {
    const results: SupplierSettled[] = [
      { supplier: 'Supplier A', ok: true, hotels: [] },
      { supplier: 'Supplier B', ok: false, timedOut: false, error: '500 Internal Server Error' },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'EMPTY',
      message: 'No hotels found',
      warnings: ['Supplier B failed: 500 Internal Server Error'],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'EMPTY', hotelCount: 0 },
        {
          supplier: 'Supplier B',
          status: 'FAILED',
          hotelCount: 0,
          message: 'Supplier B failed: 500 Internal Server Error',
        },
      ],
    });
  });

  it('picks the globally cheapest hotel across multiple hotels per supplier', () => {
    const results: SupplierSettled[] = [
      {
        supplier: 'Supplier A',
        ok: true,
        hotels: [
          { hotelId: 'a1', name: 'Grand Palace', price: 320 },
          { hotelId: 'a2', name: 'City Lodge', price: 115 },
          { hotelId: 'a3', name: 'Park Hotel', price: 190 },
        ],
      },
      {
        supplier: 'Supplier B',
        ok: true,
        hotels: [
          { hotelId: 'b1', name: 'Riverside Inn', price: 130 },
          { hotelId: 'b2', name: 'Budget Stay', price: 95 },
          { hotelId: 'b3', name: 'Central Suites', price: 210 },
        ],
      },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'b2', name: 'Budget Stay', price: 95, supplier: 'Supplier B' },
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'OK', hotelCount: 3, lowestPrice: 115 },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 3, lowestPrice: 95 },
      ],
    });
  });

  it('breaks same-supplier price ties by lexicographically smaller hotelId', () => {
    const results: SupplierSettled[] = [
      {
        supplier: 'Supplier A',
        ok: true,
        hotels: [
          { hotelId: 'hotel-10', name: 'Hotel Ten', price: 140 },
          { hotelId: 'hotel-02', name: 'Hotel Two', price: 140 },
          { hotelId: 'hotel-05', name: 'Hotel Five', price: 140 },
        ],
      },
      {
        supplier: 'Supplier B',
        ok: true,
        hotels: [{ hotelId: 'b1', name: 'Beta Hotel', price: 175 }],
      },
    ];

    const outcome = selectBestHotel(results);

    expect(outcome).toEqual({
      status: 'SUCCESS',
      hotel: { hotelId: 'hotel-02', name: 'Hotel Two', price: 140, supplier: 'Supplier A' },
      warnings: [],
      supplierSummaries: [
        { supplier: 'Supplier A', status: 'OK', hotelCount: 3, lowestPrice: 140 },
        { supplier: 'Supplier B', status: 'OK', hotelCount: 1, lowestPrice: 175 },
      ],
    });
  });
});
