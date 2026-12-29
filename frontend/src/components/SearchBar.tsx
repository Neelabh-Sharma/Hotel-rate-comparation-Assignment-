import { useRef, useState, type FormEvent } from 'react';
import type { SearchParams } from '../types';
import { calculateNights, formatShortDate } from '../utils/dates';
import { DateRangePicker, type PickerMode } from './DateRangePicker';

interface SearchBarProps {
  initialValues: SearchParams;
  loading: boolean;
  onSearch: (params: SearchParams) => void;
}

interface ScenarioChip {
  value: string;
  label: string;
}

const DEMO_SCENARIOS: ScenarioChip[] = [
  { value: 'cheaper-a', label: 'A Cheaper' },
  { value: 'cheaper-b', label: 'B Cheaper' },
  { value: 'tie', label: 'Price Tie' },
  { value: 'fail-a', label: 'A Fails' },
  { value: 'fail-both', label: 'Both Fail' },
  { value: 'empty-a', label: 'A Empty' },
  { value: 'empty-both', label: 'No Results' },
  { value: 'slow-a', label: 'Slow A >5s' },
  { value: 'flaky-a', label: 'Flaky Retry' },
  { value: 'slow-both', label: 'Cancel Test' },
];

export function SearchBar({ initialValues, loading, onSearch }: SearchBarProps) {
  const [city, setCity] = useState(initialValues.city);
  const [checkIn, setCheckIn] = useState(initialValues.checkIn);
  const [checkOut, setCheckOut] = useState(initialValues.checkOut);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<PickerMode>('checkIn');

  const dateAnchorRef = useRef<HTMLDivElement | null>(null);

  const normalizedCity = city.trim().toLowerCase();
  const nights = calculateNights(checkIn, checkOut);

  const openPicker = (mode: PickerMode) => {
    if (isPickerOpen && pickerMode === mode) {
      setIsPickerOpen(false);
      return;
    }
    setPickerMode(mode);
    setIsPickerOpen(true);
    if (validationError) {
      setValidationError(null);
    }
  };

  const validateAndSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedCity = city.trim();
    if (!trimmedCity) {
      setValidationError('Please enter a destination city or pick a demo scenario.');
      return;
    }
    if (!checkIn || !checkOut) {
      setValidationError('Please select both check-in and check-out dates.');
      openPicker(!checkIn ? 'checkIn' : 'checkOut');
      return;
    }
    if (checkOut <= checkIn) {
      setValidationError('Check-out date must be strictly after check-in date.');
      openPicker('checkOut');
      return;
    }

    setValidationError(null);
    setIsPickerOpen(false);
    onSearch({ city: trimmedCity, checkIn, checkOut });
  };

  const handleChipClick = (scenarioValue: string) => {
    setCity(scenarioValue);
    setValidationError(null);
  };

  return (
    <section className="search-section" aria-label="Hotel search">
      <div className="search-pill-anchor">
        <form className="search-pill" onSubmit={validateAndSubmit} noValidate>
          <label className="search-segment search-segment-where" htmlFor="search-city">
            <span className="segment-label">Where</span>
            <input
              id="search-city"
              type="text"
              className="segment-input"
              placeholder="Try Delhi, Goa, or cheaper-a"
              value={city}
              maxLength={80}
              autoComplete="off"
              onChange={(e) => {
                setCity(e.target.value);
                if (validationError) setValidationError(null);
              }}
            />
          </label>

          <span className="segment-divider" aria-hidden="true" />

          <div className="date-segments-group" ref={dateAnchorRef}>
            <button
              type="button"
              className={`search-segment search-segment-date date-trigger${
                isPickerOpen && pickerMode === 'checkIn' ? ' active-step' : ''
              }`}
              onClick={() => openPicker('checkIn')}
              aria-expanded={isPickerOpen && pickerMode === 'checkIn'}
              aria-haspopup="dialog"
            >
              <span className="segment-label">Check-in</span>
              <span className={`date-display-value${checkIn ? '' : ' placeholder'}`}>
                {checkIn ? formatShortDate(checkIn) : 'Add date'}
              </span>
            </button>

            {nights > 0 ? (
              <span className="nights-pill" aria-label={`${nights} ${nights === 1 ? 'night' : 'nights'}`}>
                {nights} {nights === 1 ? 'night' : 'nights'}
              </span>
            ) : (
              <span className="segment-divider" aria-hidden="true" />
            )}

            <button
              type="button"
              className={`search-segment search-segment-date date-trigger${
                isPickerOpen && pickerMode === 'checkOut' ? ' active-step' : ''
              }`}
              onClick={() => openPicker('checkOut')}
              aria-expanded={isPickerOpen && pickerMode === 'checkOut'}
              aria-haspopup="dialog"
            >
              <span className="segment-label">Check-out</span>
              <span className={`date-display-value${checkOut ? '' : ' placeholder'}`}>
                {checkOut ? formatShortDate(checkOut) : 'Add date'}
              </span>
            </button>
          </div>

          <button type="submit" className="search-button" disabled={loading}>
            {loading ? (
              <>
                <span className="spinner" aria-hidden="true" />
                <span>Searching</span>
              </>
            ) : (
              <>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <span>Search</span>
              </>
            )}
          </button>
        </form>

        <DateRangePicker
          isOpen={isPickerOpen}
          mode={pickerMode}
          checkIn={checkIn}
          checkOut={checkOut}
          anchorRef={dateAnchorRef}
          onChange={({ checkIn: nextIn, checkOut: nextOut }) => {
            setCheckIn(nextIn);
            setCheckOut(nextOut);
            if (validationError) setValidationError(null);
          }}
          onModeChange={setPickerMode}
          onClose={() => setIsPickerOpen(false)}
        />
      </div>

      {validationError && (
        <p className="search-validation" role="alert">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{validationError}</span>
        </p>
      )}

      <div className="chips-row" role="group" aria-label="Demo scenario presets">
        <span className="chips-label">Demos:</span>
        {DEMO_SCENARIOS.map((chip) => {
          const isActive = normalizedCity === chip.value;
          return (
            <button
              key={chip.value}
              type="button"
              className={`scenario-chip${isActive ? ' active' : ''}`}
              aria-pressed={isActive}
              onClick={() => handleChipClick(chip.value)}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
