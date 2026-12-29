import { useState } from 'react';
import type { HotelWithSupplier, SearchParams, SupplierName, SupplierSummary } from '../types';
import { calculateNights, formatShortDate } from '../utils/dates';

interface ResultCardProps {
  hotel: HotelWithSupplier;
  warnings: string[];
  supplierSummaries: SupplierSummary[];
  workflowId?: string;
  searchParams: SearchParams;
}

function formatUsd(amount: number): string {
  const isWhole = Number.isInteger(amount);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function getSupplierStatusMeta(
  summary: SupplierSummary,
  winnerSupplier: SupplierName
): { pillLabel: string; pillClass: string; note: string; isWinner: boolean } {
  if (summary.status === 'OK') {
    const isWinner = summary.supplier === winnerSupplier;
    return {
      pillLabel: isWinner ? 'Won' : 'Higher Rate',
      pillClass: isWinner ? 'badge badge-emerald' : 'badge badge-neutral',
      note:
        summary.hotelCount === 1
          ? '1 hotel checked'
          : `${summary.hotelCount} hotels checked`,
      isWinner,
    };
  }
  if (summary.status === 'TIMEOUT') {
    return {
      pillLabel: 'Timed Out',
      pillClass: 'badge badge-amber',
      note: 'No response after 5s — cancelled automatically',
      isWinner: false,
    };
  }
  if (summary.status === 'FAILED') {
    return {
      pillLabel: 'Failed',
      pillClass: 'badge badge-danger',
      note: summary.message || 'Supplier request failed',
      isWinner: false,
    };
  }
  return {
    pillLabel: 'Empty',
    pillClass: 'badge badge-neutral',
    note: 'No hotels available for these dates',
    isWinner: false,
  };
}

export function ResultCard({
  hotel,
  warnings,
  supplierSummaries,
  workflowId,
  searchParams,
}: ResultCardProps) {
  const [copied, setCopied] = useState(false);

  const nights = Math.max(1, calculateNights(searchParams.checkIn, searchParams.checkOut));
  const totalEstimate = hotel.price * nights;

  const summaryA = supplierSummaries.find((s) => s.supplier === 'Supplier A');
  const summaryB = supplierSummaries.find((s) => s.supplier === 'Supplier B');
  const orderedSummaries = [summaryA, summaryB].filter(
    (item): item is SupplierSummary => Boolean(item)
  );

  const bothHavePrices =
    summaryA?.status === 'OK' &&
    typeof summaryA.lowestPrice === 'number' &&
    summaryB?.status === 'OK' &&
    typeof summaryB.lowestPrice === 'number';

  let savingsText: string | null = null;
  let isTie = false;

  if (bothHavePrices) {
    const priceA = summaryA!.lowestPrice!;
    const priceB = summaryB!.lowestPrice!;
    const diff = Math.abs(priceA - priceB);
    if (diff === 0) {
      isTie = true;
      savingsText = `Tied at ${formatUsd(priceA)}/night · Supplier A selected deterministically`;
    } else {
      const otherSupplier: SupplierName = hotel.supplier === 'Supplier A' ? 'Supplier B' : 'Supplier A';
      savingsText = `You save ${formatUsd(diff)}/night vs ${otherSupplier}`;
    }
  }

  const handleCopyId = async () => {
    if (!workflowId) return;
    try {
      await navigator.clipboard.writeText(workflowId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  };

  return (
    <article className="card result-card" aria-label="Best hotel rate result">
      {warnings.length > 0 && (
        <div className="warning-banner" role="status">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <div>
            <strong>Partial supplier response — showing the best available rate.</strong>
            <ul className="warning-list">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="result-badges">
        <span className="badge badge-emerald">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          Best Rate Found
        </span>
        <span className="badge badge-verified">Temporal Verified</span>
      </div>

      <div className="result-main">
        <div className="hotel-info">
          <h2 className="hotel-name">{hotel.name}</h2>
          <div className="hotel-meta">
            <span className="badge badge-supplier">{hotel.supplier}</span>
            <span>
              {formatShortDate(searchParams.checkIn)} → {formatShortDate(searchParams.checkOut)} ·{' '}
              {nights} {nights === 1 ? 'night' : 'nights'}
            </span>
          </div>
        </div>

        <div className="price-block">
          <div className="price-nightly">
            <span className="price-amount">{formatUsd(hotel.price)}</span>
            <span className="price-unit">/ night</span>
          </div>
          <span className="price-total">
            {formatUsd(totalEstimate)} est. total ({nights} {nights === 1 ? 'night' : 'nights'})
          </span>
        </div>
      </div>

      {savingsText && (
        <div className={`savings-callout${isTie ? ' tie' : ''}`}>
          {!isTie && (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
              <polyline points="17 6 23 6 23 12" />
            </svg>
          )}
          <span>{savingsText}</span>
        </div>
      )}

      <div className="comparison-section">
        <span className="section-heading">Supplier Comparison</span>
        <div className="comparison-grid">
          {orderedSummaries.map((summary) => {
            const meta = getSupplierStatusMeta(summary, hotel.supplier);
            return (
              <div
                key={summary.supplier}
                className={`supplier-card${meta.isWinner ? ' winner' : ''}`}
              >
                <div className="supplier-card-top">
                  <span className="supplier-title">{summary.supplier}</span>
                  <span className={meta.pillClass}>{meta.pillLabel}</span>
                </div>
                <div className="supplier-price">
                  {summary.status === 'OK' && typeof summary.lowestPrice === 'number'
                    ? `${formatUsd(summary.lowestPrice)} / night`
                    : '—'}
                </div>
                <span className="supplier-note">{meta.note}</span>
              </div>
            );
          })}
        </div>
      </div>

      {workflowId && (
        <div className="workflow-footer">
          <div className="workflow-id-group">
            <span>Workflow ID:</span>
            <code className="workflow-code" title={workflowId}>
              {workflowId}
            </code>
            <button type="button" className="icon-btn" onClick={handleCopyId}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <a
            className="workflow-link"
            href={`http://localhost:8233/namespaces/default/workflows/${encodeURIComponent(workflowId)}`}
            target="_blank"
            rel="noreferrer"
          >
            Inspect in Temporal UI
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              <polyline points="15 3 21 3 21 9" />
              <line x1="10" y1="14" x2="21" y2="3" />
            </svg>
          </a>
        </div>
      )}
    </article>
  );
}
