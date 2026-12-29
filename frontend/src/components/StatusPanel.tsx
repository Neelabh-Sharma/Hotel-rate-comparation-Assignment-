import { useEffect, useState } from 'react';
import type { SearchStatus } from '../types';

interface StatusPanelProps {
  status: Exclude<SearchStatus, 'success'>;
  errorMessage?: string;
  errorDetails?: string[];
  onCancel: () => void;
  onRetry: () => void;
}

export function StatusPanel({
  status,
  errorMessage,
  errorDetails,
  onCancel,
  onRetry,
}: StatusPanelProps) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (status !== 'loading') {
      setElapsedMs(0);
      return;
    }

    const startTime = performance.now();
    const timer = window.setInterval(() => {
      setElapsedMs(performance.now() - startTime);
    }, 100);

    return () => window.clearInterval(timer);
  }, [status]);

  if (status === 'idle') {
    return (
      <div className="idle-strip">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
        <span>
          Queries <strong>Supplier A</strong> and <strong>Supplier B</strong> in parallel via Temporal — pick a city or demo chip above to compare live rates.
        </span>
      </div>
    );
  }

  if (status === 'loading') {
    const elapsedLabel = `${(elapsedMs / 1000).toFixed(1)}s`;
    return (
      <div className="card loading-card" role="status" aria-live="polite">
        <div className="loading-header">
          <div className="loading-status-group">
            <span className="spinner spinner-dark" aria-hidden="true" />
            <strong>Comparing live supplier rates...</strong>
          </div>
          <span className="elapsed-pill">{elapsedLabel}</span>
        </div>

        <div className="live-badges">
          <span className="live-badge">
            <span className="pulse-dot" aria-hidden="true" />
            Checking Supplier A...
          </span>
          <span className="live-badge">
            <span className="pulse-dot" aria-hidden="true" />
            Checking Supplier B...
          </span>
        </div>

        <div className="skeleton-body" aria-hidden="true">
          <div className="skeleton-col" style={{ flex: 1 }}>
            <div className="skeleton-line" style={{ width: '34%', height: 22 }} />
            <div className="skeleton-line" style={{ width: '68%', height: 30 }} />
            <div className="skeleton-line" style={{ width: '48%', height: 16 }} />
          </div>
          <div className="skeleton-col" style={{ width: 150, alignItems: 'flex-end' }}>
            <div className="skeleton-line" style={{ width: '80%', height: 34 }} />
            <div className="skeleton-line" style={{ width: '100%', height: 16 }} />
          </div>
        </div>

        <div className="comparison-grid" aria-hidden="true">
          <div className="skeleton-line" style={{ height: 84, borderRadius: 14 }} />
          <div className="skeleton-line" style={{ height: 84, borderRadius: 14 }} />
        </div>

        <div className="loading-footer">
          <span className="loading-hint">Auto-cancelling any supplier slower than 5s</span>
          <button type="button" className="btn-secondary btn-cancel" onClick={onCancel}>
            Cancel Search
          </button>
        </div>
      </div>
    );
  }

  if (status === 'empty') {
    return (
      <div className="card state-card" role="status">
        <div className="state-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>
        <h2 className="state-title">No hotels found</h2>
        <p className="state-desc">
          Both suppliers returned no availability for this search. Try another city or tap a different demo chip above.
        </p>
      </div>
    );
  }

  if (status === 'cancelled') {
    return (
      <div className="card state-card" role="status">
        <div className="state-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="15" y1="9" x2="9" y2="15" />
            <line x1="9" y1="9" x2="15" y2="15" />
          </svg>
        </div>
        <h2 className="state-title">Search cancelled</h2>
        <p className="state-desc">
          The active Temporal workflow and any in-flight supplier requests were cancelled cleanly.
        </p>
        <button type="button" className="btn-secondary" onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="card state-card" role="alert">
      <div className="state-icon error">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      </div>
      <h2 className="state-title">{errorMessage || 'Something went wrong'}</h2>
      {errorDetails && errorDetails.length > 0 && (
        <ul className="error-details">
          {errorDetails.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
      <button type="button" className="btn-secondary" onClick={onRetry}>
        Retry Search
      </button>
    </div>
  );
}
