import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  addDays,
  addMonths,
  buildMonthCells,
  calculateNights,
  compareMonth,
  formatAccessibleDate,
  formatMonthYear,
  formatShortDate,
  getMonthRefFromDate,
  getThisWeekendRange,
  getTodayLocal,
  type MonthRef,
} from '../utils/dates';

export type PickerMode = 'checkIn' | 'checkOut';

interface DateRangePickerProps {
  isOpen: boolean;
  mode: PickerMode;
  checkIn: string;
  checkOut: string;
  anchorRef: RefObject<HTMLElement | null>;
  onChange: (range: { checkIn: string; checkOut: string }) => void;
  onModeChange: (mode: PickerMode) => void;
  onClose: () => void;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

interface QuickPreset {
  id: string;
  label: string;
  resolve: (today: string, currentCheckIn: string) => { checkIn: string; checkOut: string };
}

const QUICK_PRESETS: QuickPreset[] = [
  {
    id: 'tonight',
    label: 'Tonight',
    resolve: (today) => ({ checkIn: today, checkOut: addDays(today, 1) }),
  },
  {
    id: 'tomorrow',
    label: 'Tomorrow',
    resolve: (today) => ({ checkIn: addDays(today, 1), checkOut: addDays(today, 2) }),
  },
  {
    id: 'weekend',
    label: 'This Weekend',
    resolve: (today) => getThisWeekendRange(today),
  },
  {
    id: '2n',
    label: '2 nights',
    resolve: (today, currentCheckIn) => {
      const base = currentCheckIn && currentCheckIn >= today ? currentCheckIn : addDays(today, 1);
      return { checkIn: base, checkOut: addDays(base, 2) };
    },
  },
  {
    id: '3n',
    label: '3 nights',
    resolve: (today, currentCheckIn) => {
      const base = currentCheckIn && currentCheckIn >= today ? currentCheckIn : addDays(today, 1);
      return { checkIn: base, checkOut: addDays(base, 3) };
    },
  },
  {
    id: '5n',
    label: '5 nights',
    resolve: (today, currentCheckIn) => {
      const base = currentCheckIn && currentCheckIn >= today ? currentCheckIn : addDays(today, 1);
      return { checkIn: base, checkOut: addDays(base, 5) };
    },
  },
];

function useIsMobile(breakpointPx = 768): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= breakpointPx : false
  );

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpointPx}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [breakpointPx]);

  return isMobile;
}

export function DateRangePicker({
  isOpen,
  mode,
  checkIn,
  checkOut,
  anchorRef,
  onChange,
  onModeChange,
  onClose,
}: DateRangePickerProps) {
  const isMobile = useIsMobile(768);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const today = useMemo(() => getTodayLocal(), []);
  const minMonth = useMemo(() => getMonthRefFromDate(today), [today]);

  const [viewMonth, setViewMonth] = useState<MonthRef>(() => {
    const initial = checkIn ? getMonthRefFromDate(checkIn) : minMonth;
    return compareMonth(initial, minMonth) < 0 ? minMonth : initial;
  });
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setHoverDate(null);
      return;
    }
    const targetMonth = checkIn ? getMonthRefFromDate(checkIn) : minMonth;
    setViewMonth(compareMonth(targetMonth, minMonth) < 0 ? minMonth : targetMonth);
  }, [isOpen, checkIn, minMonth]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      if (popoverRef.current?.contains(target)) {
        return;
      }
      if (anchorRef.current?.contains(target)) {
        return;
      }
      onClose();
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [isOpen, onClose, anchorRef]);

  useEffect(() => {
    if (!isOpen || !isMobile) {
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, isMobile]);

  if (!isOpen) {
    return null;
  }

  const canGoPrev = compareMonth(viewMonth, minMonth) > 0;
  const displayedMonths = isMobile ? [viewMonth] : [viewMonth, addMonths(viewMonth, 1)];

  const isPreviewing = mode === 'checkOut' && Boolean(checkIn) && !checkOut && Boolean(hoverDate) && hoverDate! > checkIn;
  const effectiveEnd = checkOut || (isPreviewing ? hoverDate! : '');
  const hasValidRange = Boolean(checkIn && checkOut && checkOut > checkIn);
  const nights = hasValidRange ? calculateNights(checkIn, checkOut) : 0;

  const handleDayClick = (dateStr: string) => {
    if (dateStr < today) {
      return;
    }

    if (mode === 'checkIn') {
      onChange({ checkIn: dateStr, checkOut: '' });
      onModeChange('checkOut');
      setHoverDate(null);
      return;
    }

    // In checkOut mode: clicking on or before checkIn restarts range cleanly.
    if (!checkIn || dateStr <= checkIn) {
      onChange({ checkIn: dateStr, checkOut: '' });
      onModeChange('checkOut');
      setHoverDate(null);
      return;
    }

    onChange({ checkIn, checkOut: dateStr });
    setHoverDate(null);
    if (!isMobile) {
      onClose();
    }
  };

  const handlePresetClick = (preset: QuickPreset) => {
    const nextRange = preset.resolve(today, checkIn);
    onChange(nextRange);
    setHoverDate(null);
    const targetMonth = getMonthRefFromDate(nextRange.checkIn);
    setViewMonth(compareMonth(targetMonth, minMonth) < 0 ? minMonth : targetMonth);
    if (!isMobile) {
      onClose();
    }
  };

  const handleClear = () => {
    onChange({ checkIn: '', checkOut: '' });
    onModeChange('checkIn');
    setHoverDate(null);
  };

  const summaryText = hasValidRange
    ? `${formatShortDate(checkIn)} → ${formatShortDate(checkOut)} · ${nights} ${nights === 1 ? 'night' : 'nights'}`
    : checkIn
      ? `${formatShortDate(checkIn)} → Select check-out`
      : 'Select check-in and check-out';

  const content = (
    <div
      ref={popoverRef}
      className={`date-picker-surface${isMobile ? ' mobile-sheet' : ' desktop-popover'}`}
      role="dialog"
      aria-modal={isMobile ? 'true' : undefined}
      aria-label="Choose check-in and check-out dates"
    >
      <div className="dp-header">
        <button
          type="button"
          className="dp-nav-btn"
          onClick={() => canGoPrev && setViewMonth((m) => addMonths(m, -1))}
          disabled={!canGoPrev}
          aria-label="Previous month"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>

        <div className="dp-mode-hint">
          <span className={`dp-mode-pill${mode === 'checkIn' ? ' active' : ''}`}>
            1. Check-in
          </span>
          <span className="dp-mode-arrow" aria-hidden="true">→</span>
          <span className={`dp-mode-pill${mode === 'checkOut' ? ' active' : ''}`}>
            2. Check-out
          </span>
        </div>

        <button
          type="button"
          className="dp-nav-btn"
          onClick={() => setViewMonth((m) => addMonths(m, 1))}
          aria-label="Next month"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>

      <div
        className={`dp-months-grid${displayedMonths.length === 2 ? ' two-col' : ''}`}
        onMouseLeave={() => setHoverDate(null)}
      >
        {displayedMonths.map((monthRef) => {
          const cells = buildMonthCells(monthRef);
          const monthKey = `${monthRef.year}-${monthRef.monthIndex}`;
          return (
            <div key={monthKey} className="dp-month">
              <div className="dp-month-title">{formatMonthYear(monthRef)}</div>
              <div className="dp-weekdays" aria-hidden="true">
                {WEEKDAYS.map((wd) => (
                  <span key={wd} className="dp-weekday">
                    {wd}
                  </span>
                ))}
              </div>
              <div className="dp-days-grid" role="grid" aria-label={formatMonthYear(monthRef)}>
                {cells.map((dateStr, idx) => {
                  if (!dateStr) {
                    return <span key={`${monthKey}-empty-${idx}`} className="dp-day-slot" aria-hidden="true" />;
                  }

                  const isPast = dateStr < today;
                  const isToday = dateStr === today;
                  const isStart = Boolean(checkIn && dateStr === checkIn);
                  const isEnd = Boolean(checkOut && dateStr === checkOut);
                  const isPreviewEnd = Boolean(isPreviewing && dateStr === hoverDate);
                  const isInRange = Boolean(
                    checkIn &&
                      effectiveEnd &&
                      dateStr > checkIn &&
                      dateStr < effectiveEnd
                  );
                  const hasBandStart = Boolean(isStart && effectiveEnd && effectiveEnd > checkIn);
                  const hasBandEnd = Boolean((isEnd || isPreviewEnd) && checkIn && dateStr > checkIn);

                  const slotClasses = ['dp-day-slot'];
                  if (isInRange) slotClasses.push(isPreviewing ? 'in-preview-range' : 'in-range');
                  if (hasBandStart) slotClasses.push(isPreviewing ? 'band-start-preview' : 'band-start');
                  if (hasBandEnd) slotClasses.push(isPreviewing ? 'band-end-preview' : 'band-end');

                  const btnClasses = ['dp-day-btn'];
                  if (isStart || isEnd) btnClasses.push('selected');
                  if (isPreviewEnd) btnClasses.push('preview-end');
                  if (isToday && !isStart && !isEnd) btnClasses.push('today');

                  const dayNumber = Number(dateStr.slice(8, 10));

                  return (
                    <div key={dateStr} className={slotClasses.join(' ')}>
                      <button
                        type="button"
                        className={btnClasses.join(' ')}
                        disabled={isPast}
                        aria-disabled={isPast}
                        aria-selected={isStart || isEnd}
                        aria-label={formatAccessibleDate(dateStr)}
                        onClick={() => handleDayClick(dateStr)}
                        onMouseEnter={() => {
                          if (!isPast && mode === 'checkOut' && checkIn && !checkOut) {
                            setHoverDate(dateStr);
                          }
                        }}
                        onFocus={() => {
                          if (!isPast && mode === 'checkOut' && checkIn && !checkOut) {
                            setHoverDate(dateStr);
                          }
                        }}
                      >
                        {dayNumber}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="dp-presets" role="group" aria-label="Quick date range presets">
        {QUICK_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="dp-preset-chip"
            onClick={() => handlePresetClick(preset)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="dp-footer">
        <span className="dp-summary">{summaryText}</span>
        <div className="dp-footer-actions">
          <button type="button" className="dp-clear-btn" onClick={handleClear}>
            Clear dates
          </button>
          <button
            type="button"
            className="dp-done-btn"
            onClick={onClose}
            disabled={isMobile && !hasValidRange}
          >
            {isMobile ? 'Apply' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <div className="date-picker-backdrop" onClick={onClose}>
        <div
          className="date-picker-sheet-wrap"
          onClick={(e) => e.stopPropagation()}
        >
          {content}
        </div>
      </div>
    );
  }

  return content;
}
