import request from 'supertest';
import type { Client } from '@temporalio/client';
import { WorkflowFailedError, WorkflowNotFoundError } from '@temporalio/client';
import { ApplicationFailure, CancelledFailure, RetryState } from '@temporalio/common';
import { app, setTemporalClientForTesting } from '../src/server';

describe('Express API (Supertest)', () => {
  const mockStart = jest.fn();
  const mockCancel = jest.fn();
  const mockGetHandle = jest.fn(() => ({ cancel: mockCancel }));

  beforeEach(() => {
    jest.clearAllMocks();
    setTemporalClientForTesting({
      workflow: {
        start: mockStart,
        getHandle: mockGetHandle,
      },
    } as unknown as Client);
  });

  afterAll(() => {
    setTemporalClientForTesting(null);
  });

  it('GET /health returns 200 ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'hotel-rate-comparator' });
  });

  it('POST /api/search-hotels rejects empty city, bad dates, and checkOut <= checkIn with 400', async () => {
    const emptyCity = await request(app)
      .post('/api/search-hotels')
      .send({ city: '   ', checkIn: '2026-12-30', checkOut: '2027-01-02' });
    expect(emptyCity.status).toBe(400);
    expect(emptyCity.body.status).toBe('ERROR');

    const badDate = await request(app)
      .post('/api/search-hotels')
      .send({ city: 'Delhi', checkIn: '2026-02-30', checkOut: '2026-03-05' });
    expect(badDate.status).toBe(400);

    const reversedDates = await request(app)
      .post('/api/search-hotels')
      .send({ city: 'Delhi', checkIn: '2026-12-30', checkOut: '2026-12-30' });
    expect(reversedDates.status).toBe(400);
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('POST /api/search-hotels uses client searchId in workflowId and returns 200 on SUCCESS', async () => {
    mockStart.mockResolvedValue({
      cancel: jest.fn().mockResolvedValue(undefined),
      result: jest.fn().mockResolvedValue({
        status: 'SUCCESS',
        hotel: { hotelId: 'a1', name: 'The Grand Meridian Delhi', price: 120, supplier: 'Supplier A' },
        warnings: [],
        supplierSummaries: [
          { supplier: 'Supplier A', status: 'OK', hotelCount: 2, lowestPrice: 120 },
          { supplier: 'Supplier B', status: 'OK', hotelCount: 2, lowestPrice: 150 },
        ],
      }),
    });

    const res = await request(app)
      .post('/api/search-hotels')
      .send({ city: 'cheaper-a', checkIn: '2026-12-30', checkOut: '2027-01-02', searchId: 'abc-123' });

    expect(res.status).toBe(200);
    expect(res.body.searchId).toBe('abc-123');
    expect(res.body.workflowId).toBe('hotel-search-abc-123');
    expect(res.body.hotel.supplier).toBe('Supplier A');
    expect(mockStart).toHaveBeenCalledWith(
      'compareHotelRatesWorkflow',
      expect.objectContaining({ workflowId: 'hotel-search-abc-123' })
    );
  });

  it('POST /api/search-hotels returns 200 EMPTY when no hotels found', async () => {
    mockStart.mockResolvedValue({
      cancel: jest.fn().mockResolvedValue(undefined),
      result: jest.fn().mockResolvedValue({
        status: 'EMPTY',
        message: 'No hotels found',
        warnings: [],
        supplierSummaries: [],
      }),
    });

    const res = await request(app)
      .post('/api/search-hotels')
      .send({ city: 'empty-both', checkIn: '2026-12-30', checkOut: '2027-01-02', searchId: 'empty-1' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('EMPTY');
    expect(res.body.message).toBe('No hotels found');
  });

  it('POST /api/search-hotels returns 502 on ALL_SUPPLIERS_FAILED', async () => {
    mockStart.mockResolvedValue({
      cancel: jest.fn().mockResolvedValue(undefined),
      result: jest.fn().mockRejectedValue(
        new WorkflowFailedError(
          'Workflow failed',
          ApplicationFailure.nonRetryable('All hotel suppliers failed', 'ALL_SUPPLIERS_FAILED', [
            'Supplier A failed: 500',
            'Supplier B failed: 500',
          ]),
          RetryState.NON_RETRYABLE_FAILURE
        )
      ),
    });

    const res = await request(app)
      .post('/api/search-hotels')
      .send({ city: 'fail-both', checkIn: '2026-12-30', checkOut: '2027-01-02', searchId: 'fail-1' });

    expect(res.status).toBe(502);
    expect(res.body).toEqual({
      status: 'ERROR',
      error: 'All hotel suppliers failed',
      details: ['Supplier A failed: 500', 'Supplier B failed: 500'],
      searchId: 'fail-1',
      workflowId: 'hotel-search-fail-1',
    });
  });

  it('POST /api/search-hotels returns 499 when workflow is cancelled', async () => {
    mockStart.mockResolvedValue({
      cancel: jest.fn().mockResolvedValue(undefined),
      result: jest.fn().mockRejectedValue(
        new WorkflowFailedError(
          'Workflow cancelled',
          new CancelledFailure('Search cancelled by user'),
          RetryState.CANCEL_REQUESTED
        )
      ),
    });

    const res = await request(app)
      .post('/api/search-hotels')
      .send({ city: 'slow-both', checkIn: '2026-12-30', checkOut: '2027-01-02', searchId: 'cancel-1' });

    expect(res.status).toBe(499);
    expect(res.body.status).toBe('CANCELLED');
    expect(res.body.workflowId).toBe('hotel-search-cancel-1');
  });

  it('DELETE /api/search-hotels/:searchId cancels workflow using derived workflowId', async () => {
    mockCancel.mockResolvedValue(undefined);

    const res = await request(app).delete('/api/search-hotels/my-search-42');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'CANCEL_REQUESTED',
      searchId: 'my-search-42',
      workflowId: 'hotel-search-my-search-42',
    });
    expect(mockGetHandle).toHaveBeenCalledWith('hotel-search-my-search-42');
    expect(mockCancel).toHaveBeenCalledTimes(1);
  });

  it('DELETE /api/search-hotels/:searchId handles 404 not found and 409 already completed gracefully', async () => {
    mockCancel.mockRejectedValueOnce(
      new WorkflowNotFoundError('Workflow execution not found', 'hotel-search-missing', undefined)
    );
    const notFoundRes = await request(app).delete('/api/search-hotels/missing');
    expect(notFoundRes.status).toBe(404);

    mockCancel.mockRejectedValueOnce(
      new WorkflowNotFoundError('Workflow execution already completed', 'hotel-search-done', undefined)
    );
    const completedRes = await request(app).delete('/api/search-hotels/done');
    expect(completedRes.status).toBe(409);
  });

  it('mock supplier endpoints support normal, empty, 500, and flaky-a fail-2x-then-succeed', async () => {
    const normalA = await request(app).get('/supplierA/hotels?city=cheaper-a&requestId=m1');
    expect(normalA.status).toBe(200);
    expect(Array.isArray(normalA.body)).toBe(true);
    expect(normalA.body[0].price).toBe(120);

    const emptyA = await request(app).get('/supplierA/hotels?city=empty-a&requestId=m2');
    expect(emptyA.status).toBe(200);
    expect(emptyA.body).toEqual([]);

    const failA = await request(app).get('/supplierA/hotels?city=fail-a&requestId=m3');
    expect(failA.status).toBe(500);

    const flakyId = 'supertest-flaky-unique-1';
    const attempt1 = await request(app).get(`/supplierA/hotels?city=flaky-a&requestId=${flakyId}`);
    const attempt2 = await request(app).get(`/supplierA/hotels?city=flaky-a&requestId=${flakyId}`);
    const attempt3 = await request(app).get(`/supplierA/hotels?city=flaky-a&requestId=${flakyId}`);
    expect(attempt1.status).toBe(500);
    expect(attempt2.status).toBe(500);
    expect(attempt3.status).toBe(200);
    expect(attempt3.body[0].price).toBe(105);
  });
});
