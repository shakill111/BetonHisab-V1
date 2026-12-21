import React, { useMemo } from 'react';
import { ModernSelect } from './ModernSelect';
import type { LanguagePref } from '../types/rmg';
import {
  clampIsoDate,
  composeIsoDateClamped,
  getDaysInMonth,
  getMonthLabelLocalized,
  getTodayIsoDate,
  parseIsoDateParts,
  toBengaliDigits,
} from '../utils/dateHelpers';

interface SmartDateInputProps {
  id: string;
  value: string;
  onChange: (nextIsoDate: string) => void;
  language: LanguagePref;
  minDate?: string;
  maxDate?: string;
  ariaLabel?: string;
  className?: string;
}

export const SmartDateInput: React.FC<SmartDateInputProps> = ({
  id,
  value,
  onChange,
  language,
  minDate = '1975-01-01',
  maxDate,
  ariaLabel,
  className = '',
}) => {
  const effectiveMax = maxDate || getTodayIsoDate();
  const minParts = parseIsoDateParts(minDate) ?? { year: 1975, month: 1, day: 1 };
  const maxParts = parseIsoDateParts(effectiveMax) ?? { year: 2030, month: 12, day: 31 };

  const resolvedIso = useMemo(() => {
    const raw = parseIsoDateParts(value) ? value : effectiveMax;
    return clampIsoDate(raw, minDate, effectiveMax);
  }, [effectiveMax, minDate, value]);

  const parts = parseIsoDateParts(resolvedIso) ?? maxParts;

  const yearOptions = useMemo(() => {
    const low = Math.min(minParts.year, maxParts.year, parts.year);
    const high = Math.max(minParts.year, maxParts.year, parts.year);
    const years: number[] = [];
    for (let y = high; y >= low; y--) {
      years.push(y);
    }
    return years;
  }, [maxParts.year, minParts.year, parts.year]);

  const monthOptions = useMemo(() => {
    const startMonth = parts.year === minParts.year ? minParts.month : 1;
    const endMonth = parts.year === maxParts.year ? maxParts.month : 12;
    const months: number[] = [];
    for (let m = Math.min(startMonth, parts.month); m <= Math.max(endMonth, parts.month); m++) {
      if (m >= 1 && m <= 12) {
        months.push(m);
      }
    }
    return months;
  }, [maxParts.month, maxParts.year, minParts.month, minParts.year, parts.month, parts.year]);

  const dayOptions = useMemo(() => {
    const daysInMonth = getDaysInMonth(parts.year, parts.month);
    const startDay =
      parts.year === minParts.year && parts.month === minParts.month ? minParts.day : 1;
    const endDay =
      parts.year === maxParts.year && parts.month === maxParts.month
        ? Math.min(daysInMonth, maxParts.day)
        : daysInMonth;
    const days: number[] = [];
    for (let d = Math.min(startDay, parts.day); d <= Math.min(daysInMonth, Math.max(endDay, parts.day)); d++) {
      if (d >= 1) {
        days.push(d);
      }
    }
    return days;
  }, [
    maxParts.day,
    maxParts.month,
    maxParts.year,
    minParts.day,
    minParts.month,
    minParts.year,
    parts.day,
    parts.month,
    parts.year,
  ]);

  const formatNum = (num: number, pad = 0) => {
    const str = pad > 0 ? String(num).padStart(pad, '0') : String(num);
    return language === 'bn' ? toBengaliDigits(str) : str;
  };

  const emitDate = (nextYear: number, nextMonth: number, nextDay: number) => {
    const nextIso = composeIsoDateClamped({
      year: nextYear,
      month: nextMonth,
      day: nextDay,
      minIso: minDate,
      maxIso: effectiveMax,
    });
    onChange(nextIso);
  };

  const dayAria = language === 'bn' ? `${ariaLabel ? `${ariaLabel} - ` : ''}দিন` : `${ariaLabel ? `${ariaLabel} - ` : ''}Day`;
  const monthAria = language === 'bn' ? `${ariaLabel ? `${ariaLabel} - ` : ''}মাস` : `${ariaLabel ? `${ariaLabel} - ` : ''}Month`;
  const yearAria = language === 'bn' ? `${ariaLabel ? `${ariaLabel} - ` : ''}বছর` : `${ariaLabel ? `${ariaLabel} - ` : ''}Year`;

  const daySelectOptions = useMemo(
    () => dayOptions.map((d) => ({ value: String(d), label: formatNum(d, 2) })),
    [dayOptions, language]
  );

  const monthSelectOptions = useMemo(
    () => monthOptions.map((m) => ({ value: String(m), label: getMonthLabelLocalized(m, language) })),
    [monthOptions, language]
  );

  const yearSelectOptions = useMemo(
    () => yearOptions.map((y) => ({ value: String(y), label: formatNum(y) })),
    [yearOptions, language]
  );

  return (
    <div
      data-date-value={resolvedIso}
      role="group"
      aria-label={ariaLabel}
      className={`grid grid-cols-[minmax(0,0.82fr)_minmax(0,1.34fr)_minmax(0,1.02fr)] gap-1.5 ${className}`}
    >
      <ModernSelect
        id={id}
        value={String(parts.day)}
        ariaLabel={dayAria}
        onChange={(val) => emitDate(parts.year, parts.month, Number(val))}
        options={daySelectOptions}
        menuMinWidth={92}
        className="!px-2 sm:!px-2.5 text-[13px] font-bold tabular-nums"
      />

      <ModernSelect
        id={`${id}-month`}
        value={String(parts.month)}
        ariaLabel={monthAria}
        onChange={(val) => emitDate(parts.year, Number(val), parts.day)}
        options={monthSelectOptions}
        menuMinWidth={136}
        className="!px-2 sm:!px-2.5 text-[13px] font-bold"
      />

      <ModernSelect
        id={`${id}-year`}
        value={String(parts.year)}
        ariaLabel={yearAria}
        onChange={(val) => emitDate(Number(val), parts.month, parts.day)}
        options={yearSelectOptions}
        menuMinWidth={108}
        className="!px-2 sm:!px-2.5 text-[13px] font-bold tabular-nums"
      />
    </div>
  );
};
