import { useCallback, useEffect, useRef, useState } from 'react';
import { cancelSearch, generateSearchId, searchHotels } from './api';
import { ResultCard } from './components/ResultCard';
import { SearchBar } from './components/SearchBar';
import { StatusPanel } from './components/StatusPanel';
import type { SearchParams, SearchResponse, SearchStatus } from './types';
import { addDays, getTodayLocal } from './utils/dates';

const todayLocal = getTodayLocal();
const DEFAULT_PARAMS: SearchParams = {
  city: '',
  checkIn: addDays(todayLocal, 1),
  checkOut: addDays(todayLocal, 3),
};

export default function App() {
  const [status, setStatus] = useState<SearchStatus>('idle');
  const [result, setResult] = useState<Extract<SearchResponse, { status: 'SUCCESS' }> | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const [errorDetails, setErrorDetails] = useState<string[] | undefined>();
  const [lastParams, setLastParams] = useState<SearchParams>(DEFAULT_PARAMS);

  const abortControllerRef = useRef<AbortController | null>(null);
  const activeSearchIdRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);

  const cleanupActiveRequest = useCallback((shouldSendCancel: boolean) => {
    const controller = abortControllerRef.current;
    const searchId = activeSearchIdRef.current;
    abortControllerRef.current = null;
    activeSearchIdRef.current = null;

    if (controller) {
      controller.abort();
    }
    if (shouldSendCancel && searchId) {
      cancelSearch(searchId);
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupActiveRequest(true);
    };
  }, [cleanupActiveRequest]);

  const handleSearch = useCallback(
    async (params: SearchParams) => {
      cleanupActiveRequest(true);

      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;

      const searchId = generateSearchId();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      activeSearchIdRef.current = searchId;

      setLastParams(params);
      setResult(null);
      setErrorMessage(undefined);
      setErrorDetails(undefined);
      setStatus('loading');

      try {
        const response = await searchHotels(params, searchId, controller.signal);
        if (requestSeqRef.current !== seq) {
          return;
        }

        abortControllerRef.current = null;
        activeSearchIdRef.current = null;

        if (response.status === 'SUCCESS') {
          setResult(response);
          setStatus('success');
        } else if (response.status === 'EMPTY') {
          setStatus('empty');
        } else if (response.status === 'CANCELLED') {
          setStatus('cancelled');
        } else {
          setErrorMessage(response.error);
          setErrorDetails(response.details);
          setStatus('error');
        }
      } catch (err: unknown) {
        if (requestSeqRef.current !== seq) {
          return;
        }
        abortControllerRef.current = null;
        activeSearchIdRef.current = null;

        if (err instanceof DOMException && err.name === 'AbortError') {
          setStatus('cancelled');
          return;
        }

        setErrorMessage(err instanceof Error ? err.message : 'Unexpected error occurred');
        setErrorDetails(undefined);
        setStatus('error');
      }
    },
    [cleanupActiveRequest]
  );

  const handleCancel = useCallback(() => {
    requestSeqRef.current += 1;
    cleanupActiveRequest(true);
    setStatus('cancelled');
  }, [cleanupActiveRequest]);

  const handleRetry = useCallback(() => {
    if (lastParams.city.trim()) {
      void handleSearch(lastParams);
    } else {
      setStatus('idle');
    }
  }, [handleSearch, lastParams]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21h18" />
                <path d="M5 21V7l7-4 7 4v14" />
                <path d="M9 11h6" />
                <path d="M9 15h6" />
              </svg>
            </div>
            <div className="brand-text">
              <span className="brand-name">RatePulse</span>
              <span className="brand-subtitle">Hotel Rate Comparator</span>
            </div>
          </div>

          <a
            className="temporal-link"
            href="http://localhost:8233"
            target="_blank"
            rel="noreferrer"
          >
            <span className="temporal-dot" aria-hidden="true" />
            <span className="temporal-label-full">Temporal UI</span>
            <span>:8233</span>
          </a>
        </div>
      </header>

      <main className="main-content">
        <div className="hero">
          <h1 className="hero-title">Find the lowest nightly rate, instantly</h1>
          <p className="hero-subtitle">
            Parallel hotel comparison orchestrated with Temporal retries, per-supplier timeouts, and instant cancellation.
          </p>
        </div>

        <SearchBar
          initialValues={DEFAULT_PARAMS}
          loading={status === 'loading'}
          onSearch={handleSearch}
        />

        {status === 'success' && result ? (
          <ResultCard
            hotel={result.hotel}
            warnings={result.warnings}
            supplierSummaries={result.supplierSummaries}
            workflowId={result.workflowId}
            searchParams={lastParams}
          />
        ) : (
          <StatusPanel
            status={status === 'success' ? 'idle' : status}
            errorMessage={errorMessage}
            errorDetails={errorDetails}
            onCancel={handleCancel}
            onRetry={handleRetry}
          />
        )}
      </main>
    </div>
  );
}
