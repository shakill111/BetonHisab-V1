import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { AnimatePresence, motion, useDragControls, type PanInfo } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  BadgeCheck,
  Calendar,
  CalendarClock,
  CalendarOff,
  CalendarSync,
  Check,
  ChevronRight,
  Clock,
  Coffee,
  Flame,
  Link2,
  Lock,
  Moon,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { InfoHintButton } from './InfoHintButton';
import { useApp } from '../context/AppContext';
import { useOverlayHistory, useOverlayLayer } from '../context/OverlayHistoryContext';
import { useIsDesktopViewport } from '../hooks/useIsDesktopViewport';
import { closeAllFloatingOverlays } from '../utils/floatingOverlayBus';
import { classifySupabaseError } from '../utils/supabaseMutationHelpers';
import type { AttendanceStatus, OvertimeEntryMethod } from '../types/rmg';
import {
  DEFAULT_NIGHT_BILL_BDT,
  DEFAULT_SNACK_BILL_BDT,
  calculateDailyOtAmount,
  calculateHourlyOtRate,
  calculateOtFromEndTime,
  getSmartAllowancesForOt,
} from '../utils/calculations';
import {
  formatClockTimeDisplay,
  formatCurrencyBDT,
  formatDateLocalized,
  formatNumberLocalized,
  formatShiftTimeLabel,
  getTodayIsoDate,
} from '../utils/dateHelpers';
import {
  DEFAULT_GENERAL_DUTY_BREAK_MINUTES,
  buildAlternativeHolidayLinks,
  calculateGeneralDutyOtFromTimeRange,
  calculateTimeRangeDuration,
  checkOvertimeDutyConflict,
  dedupeAttendanceByDate,
  groupOvertimeByDate,
  isGeneralDutyRecord,
  isOvertimeOnlyDutyRecord,
  isWeeklyOffDate,
  resolveAlternativeHolidayStatus,
  resolveInitialFridayMenuExpanded,
  validateGeneralDutyInput,
} from '../utils/fridayDutyEngine';

interface DailyLogBottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  targetDate: string;
  initialStep?: 1 | 2;
  initialHasOt?: boolean;
  entrySource?: 'calendar' | 'daily_log';
  historyId?: string;
  onRestore?: (meta?: Record<string, unknown>) => void;
}

type DutyChoiceId =
  | 'present'
  | 'general_duty'
  | 'overtime_duty'
  | 'legacy_friday'
  | 'holiday_adjust'
  | 'govt_holiday'
  | 'absent';

interface DutyChoiceMeta {
  id: DutyChoiceId;
  status: AttendanceStatus;
  isHolidayAdjustment: boolean;
  labelKey: string;
  descKey?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number; 'aria-hidden'?: boolean }>;
  idleIconClass: string;
  selectedCardClass: string;
  selectedIconClass: string;
  selectedLabelClass: string;
  checkBadgeClass: string;
}

const DUTY_CHOICE_META: Record<DutyChoiceId, DutyChoiceMeta> = {
  present: {
    id: 'present',
    status: 'present',
    isHolidayAdjustment: false,
    labelKey: 'dashboard.presentGeneral',
    icon: BadgeCheck,
    idleIconClass:
      'bg-[#090D0A] text-[#B8FF35] border-[#B8FF35]/30',
    selectedCardClass:
      'border-[#75E900] dark:border-[#B8FF35] bg-gradient-to-r from-[#CCFF66]/36 via-[#B8FF35]/16 to-[var(--bg-surface)] dark:from-[#B8FF35]/20 dark:via-[#172613] dark:to-[#101812] shadow-[0_10px_24px_-10px_rgba(117,233,0,0.42)]',
    selectedIconClass:
      'bg-gradient-to-br from-[#CCFF66] to-[#75E900] text-[#090D0A] border-white/50 shadow-[0_6px_14px_-4px_rgba(117,233,0,0.55)]',
    selectedLabelClass: 'text-[var(--text-primary)]',
    checkBadgeClass:
      'bg-[#75E900] dark:bg-[#B8FF35] text-[#090D0A] shadow-[0_2px_8px_rgba(117,233,0,0.45)]',
  },
  general_duty: {
    id: 'general_duty',
    status: 'present',
    isHolidayAdjustment: false,
    labelKey: 'fridayDuty.generalDutyTitle',
    descKey: 'fridayDuty.generalDutyDesc',
    icon: ArrowLeftRight,
    idleIconClass:
      'bg-[#0EA5E9]/14 dark:bg-[#38BDF8]/15 text-[#0369A1] dark:text-[#38BDF8] border-[#0EA5E9]/25',
    selectedCardClass:
      'border-[#0EA5E9] dark:border-[#38BDF8] bg-gradient-to-r from-[#38BDF8]/24 via-[#0EA5E9]/10 to-[var(--bg-surface)] dark:from-[#38BDF8]/20 dark:via-[#0F202A] dark:to-[#10181C] shadow-[0_10px_24px_-10px_rgba(14,165,233,0.38)]',
    selectedIconClass:
      'bg-gradient-to-br from-[#7DD3FC] to-[#0284C7] text-[#04141D] border-white/45 shadow-[0_6px_14px_-4px_rgba(14,165,233,0.5)]',
    selectedLabelClass: 'text-[var(--text-primary)]',
    checkBadgeClass:
      'bg-[#0EA5E9] dark:bg-[#38BDF8] text-[#04141D] shadow-[0_2px_8px_rgba(56,189,248,0.45)]',
  },
  overtime_duty: {
    id: 'overtime_duty',
    status: 'present',
    isHolidayAdjustment: false,
    labelKey: 'fridayDuty.overtimeDutyTitle',
    descKey: 'fridayDuty.overtimeDutyDesc',
    icon: Flame,
    idleIconClass:
      'bg-[#FF8A24]/14 text-[#C85A00] dark:text-[#FFA754] border-[#FF8A24]/25',
    selectedCardClass:
      'border-[#FF8A24] bg-gradient-to-r from-[#FFA754]/28 via-[#FF8A24]/12 to-[var(--bg-surface)] dark:from-[#FF8A24]/22 dark:via-[#22160C] dark:to-[#141A16] shadow-[0_10px_24px_-10px_rgba(255,138,36,0.38)]',
    selectedIconClass:
      'bg-gradient-to-br from-[#FFA754] to-[#FF7A14] text-[#090D0A] border-white/45 shadow-[0_6px_14px_-4px_rgba(255,138,36,0.5)]',
    selectedLabelClass: 'text-[var(--text-primary)]',
    checkBadgeClass:
      'bg-[#FF8A24] text-[#090D0A] shadow-[0_2px_8px_rgba(255,138,36,0.42)]',
  },
  legacy_friday: {
    id: 'legacy_friday',
    status: 'friday_duty',
    isHolidayAdjustment: false,
    labelKey: 'dashboard.fridayDuty',
    descKey: 'fridayDuty.legacyFridayRuleNote',
    icon: CalendarClock,
    idleIconClass:
      'bg-[#FF8A24]/14 text-[#C85A00] dark:text-[#FFA754] border-[#FF8A24]/22',
    selectedCardClass:
      'border-[#FF8A24] bg-gradient-to-r from-[#FFA754]/28 via-[#FF8A24]/12 to-[var(--bg-surface)] dark:from-[#FF8A24]/22 dark:via-[#22160C] dark:to-[#141A16] shadow-[0_10px_24px_-10px_rgba(255,138,36,0.38)]',
    selectedIconClass:
      'bg-gradient-to-br from-[#FFA754] to-[#FF7A14] text-[#090D0A] border-white/45 shadow-[0_6px_14px_-4px_rgba(255,138,36,0.5)]',
    selectedLabelClass: 'text-[var(--text-primary)]',
    checkBadgeClass:
      'bg-[#FF8A24] text-[#090D0A] shadow-[0_2px_8px_rgba(255,138,36,0.42)]',
  },
  holiday_adjust: {
    id: 'holiday_adjust',
    status: 'holiday_duty',
    isHolidayAdjustment: true,
    labelKey: 'dashboard.holidayAdjust',
    icon: CalendarSync,
    idleIconClass:
      'bg-[var(--bg-surface-2)] text-[var(--text-primary)] border-[var(--border-subtle)]',
    selectedCardClass:
      'border-[#090D0A] dark:border-[#B8FF35] bg-gradient-to-r from-[#141E16] via-[#0E1410] to-[#090D0A] text-white shadow-[0_12px_26px_-10px_rgba(9,13,10,0.55)]',
    selectedIconClass:
      'bg-[#B8FF35] text-[#090D0A] border-white/35 shadow-[0_6px_14px_-4px_rgba(184,255,53,0.45)]',
    selectedLabelClass: 'text-white',
    checkBadgeClass:
      'bg-[#B8FF35] text-[#090D0A] shadow-[0_2px_8px_rgba(184,255,53,0.4)]',
  },
  govt_holiday: {
    id: 'govt_holiday',
    status: 'holiday_duty',
    isHolidayAdjustment: false,
    labelKey: 'fridayDuty.govtHolidayDutyTitle',
    icon: CalendarClock,
    idleIconClass:
      'bg-[#090D0A] text-[#B8FF35] border-[#B8FF35]/30',
    selectedCardClass:
      'border-[#75E900] dark:border-[#B8FF35] bg-gradient-to-r from-[#CCFF66]/32 via-[#B8FF35]/14 to-[var(--bg-surface)] dark:from-[#B8FF35]/20 dark:via-[#172613] dark:to-[#101812] shadow-[0_10px_24px_-10px_rgba(117,233,0,0.36)]',
    selectedIconClass:
      'bg-gradient-to-br from-[#CCFF66] to-[#75E900] text-[#090D0A] border-white/50 shadow-[0_6px_14px_-4px_rgba(117,233,0,0.5)]',
    selectedLabelClass: 'text-[var(--text-primary)]',
    checkBadgeClass:
      'bg-[#75E900] dark:bg-[#B8FF35] text-[#090D0A] shadow-[0_2px_8px_rgba(117,233,0,0.45)]',
  },
  absent: {
    id: 'absent',
    status: 'absent',
    isHolidayAdjustment: false,
    labelKey: 'dashboard.absentOption',
    icon: CalendarOff,
    idleIconClass:
      'bg-[#FF4545]/12 text-[#C92A2A] dark:text-[#FF7B7B] border-[#FF4545]/20',
    selectedCardClass:
      'border-[#FF4545] bg-gradient-to-r from-[#FF6060]/24 via-[#FF4545]/12 to-[var(--bg-surface)] dark:from-[#FF4545]/22 dark:via-[#241012] dark:to-[#141A16] shadow-[0_10px_24px_-10px_rgba(255,69,69,0.38)]',
    selectedIconClass:
      'bg-gradient-to-br from-[#FF6B6B] to-[#FF3B3B] text-white border-white/30 shadow-[0_6px_14px_-4px_rgba(255,69,69,0.5)]',
    selectedLabelClass: 'text-[#B91C1C] dark:text-[#FF8585]',
    checkBadgeClass:
      'bg-[#FF4545] text-white shadow-[0_2px_8px_rgba(255,69,69,0.42)]',
  },
};

const HOURS_PRESETS = [1, 2, 3, 4, 5, 6, 7, 8];

function hoursToDefaultEndTime(hours: number): string {
  const totalMinutes = 17 * 60 + Math.round(Math.max(0, hours) * 60);
  const wrapped = totalMinutes % (24 * 60);
  const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const mm = String(wrapped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const DailyLogBottomSheet: React.FC<DailyLogBottomSheetProps> = ({
  isOpen,
  onClose,
  targetDate,
  initialStep = 1,
  initialHasOt,
  entrySource = 'daily_log',
  historyId,
  onRestore,
}) => {
  const { t } = useTranslation();
  const {
    user,
    language,
    activeGrade,
    profile,
    attendance,
    overtime,
    leavePolicy,
    upsertAttendanceAndOt,
    upsertOvertimeOnly,
    deleteDayLog,
  } = useApp();
  const ownerUserId = user?.id ?? profile.id;

  const overlayHistory = useOverlayHistory();
  const fallbackId = useId();
  const baseLayerId = historyId ?? `daily-log:${fallbackId}`;
  const step2LayerId = `${baseLayerId}:step2`;

  const dragControls = useDragControls();
  const isDesktop = useIsDesktopViewport();
  const [date, setDate] = useState(targetDate);
  const [step, setStep] = useState<1 | 2>(initialStep);
  const [selectedChoice, setSelectedChoice] = useState<DutyChoiceId>('present');
  const [hasPickedAttendance, setHasPickedAttendance] = useState(false);
  const [fridayMenuExpanded, setFridayMenuExpanded] = useState(false);
  const [note, setNote] = useState('');

  // General Duty specific fields
  const [altHolidayDate, setAltHolidayDate] = useState('');
  const [holidayReason, setHolidayReason] = useState('');
  const [confirmReplaceHolidayLink, setConfirmReplaceHolidayLink] = useState(false);
  const [confirmRemoveAttendance, setConfirmRemoveAttendance] = useState(false);
  const [showValidationErrors, setShowValidationErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmClearArmed, setConfirmClearArmed] = useState(false);

  // Overtime inputs (shared for both Attendance+OT and Friday Overtime-Only)
  const [hasOt, setHasOt] = useState(false);
  const [inputMethod, setInputMethod] = useState<'hours' | 'endTime' | 'timeRange'>('hours');
  const [hoursInput, setHoursInput] = useState('2');
  const [endTimeInput, setEndTimeInput] = useState('20:30');
  const [startTimeInput, setStartTimeInput] = useState('08:00');
  const [rangeEndTimeInput, setRangeEndTimeInput] = useState('14:00');
  const [breakMinutesInput, setBreakMinutesInput] = useState('0');
  const [snackBill, setSnackBill] = useState(false);
  const [nightBill, setNightBill] = useState(false);

  const wasOpenRef = useRef(false);
  const prevTargetDateRef = useRef(targetDate);
  const allowStep2PushRef = useRef(initialStep === 1);

  const todayIso = getTodayIsoDate();

  const hydrateForDate = useCallback(
    (nextDate: string, modeStep: 1 | 2, wantInitialOt?: boolean) => {
      const existingAtt = dedupeAttendanceByDate(
        attendance.filter((a) => a.date === nextDate),
        { ownerUserId }
      )[0];
      const existingOt =
        groupOvertimeByDate(
          overtime.filter((o) => o.date === nextDate),
          { ownerUserId }
        ).get(nextDate)?.[0];
      const weeklyOff = isWeeklyOffDate(nextDate, leavePolicy.weekly_off_day);
      const shouldExpandFriday = resolveInitialFridayMenuExpanded({
        isoDate: nextDate,
        entrySource,
        existingAttendance: existingAtt ?? null,
        existingOvertime: existingOt ?? null,
        weeklyOffWeekday: leavePolicy.weekly_off_day,
      });

      setFridayMenuExpanded(shouldExpandFriday);
      setConfirmReplaceHolidayLink(false);
      setConfirmRemoveAttendance(false);
      setShowValidationErrors(false);
      setConfirmClearArmed(false);

      if (existingAtt) {
        if (isGeneralDutyRecord(existingAtt)) {
          setSelectedChoice('general_duty');
        } else if (existingAtt.status === 'absent') {
          setSelectedChoice('absent');
        } else if (existingAtt.status === 'holiday_duty') {
          setSelectedChoice(existingAtt.is_holiday_adjustment ? 'holiday_adjust' : 'govt_holiday');
        } else if (existingAtt.status === 'friday_duty') {
          setSelectedChoice('legacy_friday');
        } else {
          setSelectedChoice('present');
        }
        setHasPickedAttendance(true);
        const attReason = (existingAtt.holiday_reason ?? '').trim();
        const attNote = (existingAtt.note ?? '').trim();
        setNote(attReason && attNote === attReason ? '' : (existingAtt.note ?? ''));
        setAltHolidayDate(existingAtt.alternative_holiday_date ?? '');
        setHolidayReason(existingAtt.holiday_reason ?? '');
      } else if (isOvertimeOnlyDutyRecord(existingOt, existingAtt) || (weeklyOff && modeStep === 2)) {
        setSelectedChoice('overtime_duty');
        setHasPickedAttendance(true);
        setNote('');
        setAltHolidayDate('');
        setHolidayReason('');
      } else {
        setSelectedChoice(weeklyOff && shouldExpandFriday ? 'general_duty' : 'present');
        setHasPickedAttendance(modeStep === 2);
        setNote('');
        setAltHolidayDate('');
        setHolidayReason('');
      }

      if (existingOt && (existingOt.hours > 0 || existingOt.snack_bill || existingOt.night_bill)) {
        setHasOt(true);
        setHoursInput(String(existingOt.hours));
        setEndTimeInput(hoursToDefaultEndTime(existingOt.hours));
        setSnackBill(existingOt.snack_bill);
        setNightBill(existingOt.night_bill);

        if (
          existingOt.overtime_entry_method === 'time_range' &&
          existingOt.overtime_start_time &&
          existingOt.overtime_end_time
        ) {
          setInputMethod('timeRange');
          setStartTimeInput(existingOt.overtime_start_time);
          setRangeEndTimeInput(existingOt.overtime_end_time);
          setBreakMinutesInput(String(existingOt.overtime_break_duration ?? 0));
        } else if (
          existingOt.overtime_entry_method === 'end_time' &&
          existingOt.overtime_end_time
        ) {
          setInputMethod('endTime');
          setEndTimeInput(existingOt.overtime_end_time);
          setStartTimeInput('08:00');
          setRangeEndTimeInput('14:00');
          setBreakMinutesInput('0');
        } else {
          setInputMethod('hours');
          setStartTimeInput('08:00');
          setRangeEndTimeInput(
            existingOt.duty_type === 'overtime_duty' || (weeklyOff && !existingAtt)
              ? '14:00'
              : '22:00'
          );
          setBreakMinutesInput(
            existingOt.duty_type === 'overtime_duty' || (weeklyOff && !existingAtt) ? '0' : String(DEFAULT_GENERAL_DUTY_BREAK_MINUTES)
          );
        }
      } else if (wantInitialOt || isOvertimeOnlyDutyRecord(existingOt, existingAtt)) {
        setHasOt(true);
        setInputMethod('hours');
        const defaultHrs = weeklyOff ? 4 : 2;
        setHoursInput(String(defaultHrs));
        setEndTimeInput('20:30');
        setStartTimeInput('08:00');
        setRangeEndTimeInput(weeklyOff ? '14:00' : '22:00');
        setBreakMinutesInput(weeklyOff ? '0' : String(DEFAULT_GENERAL_DUTY_BREAK_MINUTES));
        const smart = getSmartAllowancesForOt({ mode: 'hours', hours: defaultHrs });
        setSnackBill(smart.snackBill);
        setNightBill(smart.nightBill);
      } else {
        setHasOt(false);
        setInputMethod('hours');
        setHoursInput('2');
        setEndTimeInput('20:30');
        setStartTimeInput('08:00');
        setRangeEndTimeInput(weeklyOff ? '14:00' : '22:00');
        setBreakMinutesInput(
          weeklyOff && !existingAtt ? '0' : String(DEFAULT_GENERAL_DUTY_BREAK_MINUTES)
        );
        setSnackBill(false);
        setNightBill(false);
      }
    },
    [attendance, entrySource, leavePolicy.weekly_off_day, overtime, ownerUserId]
  );

  // Sync modal state only on open transition or targetDate change while open
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      allowStep2PushRef.current = false;
      setStep(1);
      return;
    }

    const justOpened = !wasOpenRef.current;
    const dateChanged = prevTargetDateRef.current !== targetDate;
    if (!justOpened && !dateChanged) return;

    wasOpenRef.current = true;
    prevTargetDateRef.current = targetDate;

    const restoredToStep2 = Boolean(overlayHistory?.hasCommittedLayer(step2LayerId));
    allowStep2PushRef.current = initialStep === 1 || restoredToStep2;
    const effectiveStep: 1 | 2 = restoredToStep2 ? 2 : initialStep;

    setDate(targetDate);
    setStep(effectiveStep);
    hydrateForDate(targetDate, effectiveStep, initialHasOt);
  }, [
    isOpen,
    targetDate,
    initialStep,
    initialHasOt,
    overlayHistory,
    step2LayerId,
    hydrateForDate,
  ]);

  useOverlayLayer({
    id: baseLayerId,
    isOpen,
    meta: { date: targetDate, initialStep, initialHasOt, source: entrySource },
    onDismiss: onClose,
    onRestore,
  });

  useOverlayLayer({
    id: step2LayerId,
    isOpen: isOpen && step === 2 && allowStep2PushRef.current,
    meta: { date, step: 2 },
    onDismiss: () => setStep(1),
    onRestore: () => {
      allowStep2PushRef.current = true;
      setStep(2);
    },
  });

  // Escape key closes sheet (unless an InfoHintButton popover is open)
  useEffect(() => {
    if (!isOpen) {
      closeAllFloatingOverlays();
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-floating-overlay="true"]')) return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const isWeeklyOff = useMemo(
    () => isWeeklyOffDate(date, leavePolicy.weekly_off_day),
    [date, leavePolicy.weekly_off_day]
  );
  const existingAttForDate = useMemo(
    () =>
      dedupeAttendanceByDate(
        attendance.filter((a) => a.date === date),
        { ownerUserId }
      )[0] ?? null,
    [attendance, date, ownerUserId]
  );
  const existingOtForDate = useMemo(
    () =>
      groupOvertimeByDate(
        overtime.filter((o) => o.date === date),
        { ownerUserId }
      ).get(date)?.[0] ?? null,
    [overtime, date, ownerUserId]
  );
  const hasAnyExistingLog = Boolean(existingAttForDate || existingOtForDate);

  const altHolidayLinks = useMemo(
    () => buildAlternativeHolidayLinks(attendance, todayIso, ownerUserId),
    [attendance, ownerUserId, todayIso]
  );
  const linkedFromGeneralDuty = altHolidayLinks.byHolidayDate.get(date);

  const showFridayClassificationMenu = isWeeklyOff && fridayMenuExpanded;

  const availableChoices = useMemo<DutyChoiceMeta[]>(() => {
    if (showFridayClassificationMenu) {
      const list: DutyChoiceMeta[] = [
        DUTY_CHOICE_META.general_duty,
        DUTY_CHOICE_META.overtime_duty,
      ];
      if (
        existingAttForDate &&
        existingAttForDate.status === 'friday_duty' &&
        !isGeneralDutyRecord(existingAttForDate)
      ) {
        list.push(DUTY_CHOICE_META.legacy_friday);
      }
      list.push(
        DUTY_CHOICE_META.holiday_adjust,
        DUTY_CHOICE_META.govt_holiday,
        DUTY_CHOICE_META.absent
      );
      return list;
    }

    const list: DutyChoiceMeta[] = [DUTY_CHOICE_META.present];
    if (isGeneralDutyRecord(existingAttForDate) || selectedChoice === 'general_duty') {
      list.push(DUTY_CHOICE_META.general_duty);
    }
    if (
      isOvertimeOnlyDutyRecord(existingOtForDate, existingAttForDate) ||
      selectedChoice === 'overtime_duty'
    ) {
      list.push(DUTY_CHOICE_META.overtime_duty);
    }
    list.push(
      DUTY_CHOICE_META.holiday_adjust,
      DUTY_CHOICE_META.govt_holiday,
      DUTY_CHOICE_META.absent
    );
    return list;
  }, [existingAttForDate, existingOtForDate, selectedChoice, showFridayClassificationMenu]);

  const activeChoiceMeta = DUTY_CHOICE_META[selectedChoice] ?? DUTY_CHOICE_META.present;
  const isGeneralDutyMode = selectedChoice === 'general_duty';
  const isOvertimeOnlyMode = selectedChoice === 'overtime_duty';
  const isAbsentMode = selectedChoice === 'absent';

  const generalDutyValidation = useMemo(
    () =>
      validateGeneralDutyInput({
        workDate: date,
        alternativeHolidayDate: altHolidayDate,
        attendance,
        overtime,
        ownerUserId,
      }),
    [altHolidayDate, attendance, date, overtime, ownerUserId]
  );

  const overtimeDutyConflict = useMemo(
    () =>
      checkOvertimeDutyConflict({
        workDate: date,
        attendance,
        overtime,
        ownerUserId,
      }),
    [attendance, date, overtime, ownerUserId]
  );

  const hourlyRate = calculateHourlyOtRate(
    activeGrade.basic_wage,
    profile.custom_ot_rate,
    profile.dearness_allowance ?? 0
  );
  const snackAmount = profile.snack_bill_rate ?? DEFAULT_SNACK_BILL_BDT;
  const nightAmount = profile.night_bill_rate ?? DEFAULT_NIGHT_BILL_BDT;

  const generalDutyRangeCalc = useMemo(
    () =>
      calculateGeneralDutyOtFromTimeRange({
        startTime: startTimeInput,
        endTime: rangeEndTimeInput,
        breakMinutes: Number(breakMinutesInput) || 0,
      }),
    [breakMinutesInput, rangeEndTimeInput, startTimeInput]
  );

  const overtimeOnlyRangeCalc = useMemo(
    () =>
      calculateTimeRangeDuration({
        startTime: startTimeInput,
        endTime: rangeEndTimeInput,
        breakMinutes: Number(breakMinutesInput) || 0,
      }),
    [breakMinutesInput, rangeEndTimeInput, startTimeInput]
  );

  const computedOtHours = useMemo(() => {
    if (isAbsentMode) return 0;
    if (!isOvertimeOnlyMode && !hasOt) return 0;

    if (isOvertimeOnlyMode) {
      if (inputMethod === 'timeRange') {
        return overtimeOnlyRangeCalc.isValid ? overtimeOnlyRangeCalc.hours : 0;
      }
      return Math.min(16, Math.max(0, Number(hoursInput) || 0));
    }

    if (inputMethod === 'endTime') {
      return calculateOtFromEndTime(endTimeInput).hours;
    }
    if (inputMethod === 'timeRange') {
      return generalDutyRangeCalc.isValid ? generalDutyRangeCalc.otHours : 0;
    }
    return Math.min(16, Math.max(0, Number(hoursInput) || 0));
  }, [
    endTimeInput,
    generalDutyRangeCalc,
    hasOt,
    hoursInput,
    inputMethod,
    isAbsentMode,
    isOvertimeOnlyMode,
    overtimeOnlyRangeCalc,
  ]);

  const otCalc = useMemo(() => {
    const activeOt = !isAbsentMode && (isOvertimeOnlyMode || hasOt);
    return calculateDailyOtAmount({
      hours: computedOtHours,
      hourlyOtRate: hourlyRate,
      snackBill: activeOt ? snackBill : false,
      nightBill: activeOt ? nightBill : false,
      snackAmount,
      nightAmount,
    });
  }, [
    computedOtHours,
    hasOt,
    hourlyRate,
    isAbsentMode,
    isOvertimeOnlyMode,
    nightAmount,
    nightBill,
    snackAmount,
    snackBill,
  ]);

  const shiftEndTimeLabel = useMemo(() => {
    if (inputMethod === 'endTime') {
      return formatClockTimeDisplay(endTimeInput, language);
    }
    if (inputMethod === 'timeRange') {
      return formatClockTimeDisplay(rangeEndTimeInput, language);
    }
    return formatShiftTimeLabel(17 * 60 + computedOtHours * 60, language);
  }, [computedOtHours, endTimeInput, inputMethod, language, rangeEndTimeInput]);

  const isAutoSnackActive =
    !isAbsentMode && (isOvertimeOnlyMode || hasOt) && computedOtHours >= 3 && snackBill;
  const isAutoNightActive =
    !isAbsentMode && (isOvertimeOnlyMode || hasOt) && computedOtHours >= 7 && nightBill;

  const applySmartAllowancesForComputed = (hrs: number, endTimeStr?: string) => {
    const smart = endTimeStr
      ? getSmartAllowancesForOt({ mode: 'endTime', hours: hrs, endTime: endTimeStr })
      : getSmartAllowancesForOt({ mode: 'hours', hours: hrs });
    setSnackBill(smart.snackBill);
    setNightBill(smart.nightBill);
  };

  const handleSelectChoice = (choice: DutyChoiceMeta) => {
    setSelectedChoice(choice.id);
    setHasPickedAttendance(true);
    setShowValidationErrors(false);
    setConfirmReplaceHolidayLink(false);
    setConfirmRemoveAttendance(false);

    if (choice.id === 'absent') {
      setHasOt(false);
      setSnackBill(false);
      setNightBill(false);
    } else if (choice.id === 'overtime_duty') {
      setHasOt(true);
      if (inputMethod === 'endTime') {
        setInputMethod('hours');
      }
      if (!existingOtForDate || existingOtForDate.hours <= 0) {
        setHoursInput('4');
        setStartTimeInput('08:00');
        setRangeEndTimeInput('14:00');
        setBreakMinutesInput('0');
        applySmartAllowancesForComputed(4);
      }
    } else if (choice.id === 'general_duty') {
      if (!existingOtForDate && !hasOt) {
        setBreakMinutesInput(String(DEFAULT_GENERAL_DUTY_BREAK_MINUTES));
        setStartTimeInput('08:00');
        setRangeEndTimeInput('22:00');
      }
    }

    allowStep2PushRef.current = true;
    setStep(2);
  };

  const handleToggleHasOt = (nextHasOt: boolean) => {
    setHasOt(nextHasOt);
    if (nextHasOt) {
      if (inputMethod === 'endTime') {
        const parsed = calculateOtFromEndTime(endTimeInput);
        applySmartAllowancesForComputed(parsed.hours, endTimeInput);
      } else if (inputMethod === 'timeRange') {
        const parsed = calculateGeneralDutyOtFromTimeRange({
          startTime: startTimeInput,
          endTime: rangeEndTimeInput,
          breakMinutes: Number(breakMinutesInput) || 0,
        });
        applySmartAllowancesForComputed(parsed.otHours, rangeEndTimeInput);
      } else {
        applySmartAllowancesForComputed(Math.min(16, Math.max(0, Number(hoursInput) || 0)));
      }
    } else {
      setSnackBill(false);
      setNightBill(false);
    }
  };

  const handleSwitchInputMethod = (nextMode: 'hours' | 'endTime' | 'timeRange') => {
    setInputMethod(nextMode);
    if (nextMode === 'endTime') {
      const parsed = calculateOtFromEndTime(endTimeInput);
      applySmartAllowancesForComputed(parsed.hours, endTimeInput);
    } else if (nextMode === 'timeRange') {
      if (isOvertimeOnlyMode) {
        const parsed = calculateTimeRangeDuration({
          startTime: startTimeInput,
          endTime: rangeEndTimeInput,
          breakMinutes: Number(breakMinutesInput) || 0,
        });
        applySmartAllowancesForComputed(parsed.hours);
      } else {
        if (breakMinutesInput === '0' && rangeEndTimeInput === '14:00') {
          setBreakMinutesInput(String(DEFAULT_GENERAL_DUTY_BREAK_MINUTES));
          setRangeEndTimeInput('22:00');
          const parsed = calculateGeneralDutyOtFromTimeRange({
            startTime: startTimeInput,
            endTime: '22:00',
            breakMinutes: DEFAULT_GENERAL_DUTY_BREAK_MINUTES,
          });
          applySmartAllowancesForComputed(parsed.otHours, '22:00');
        } else {
          const parsed = calculateGeneralDutyOtFromTimeRange({
            startTime: startTimeInput,
            endTime: rangeEndTimeInput,
            breakMinutes: Number(breakMinutesInput) || 0,
          });
          applySmartAllowancesForComputed(parsed.otHours, rangeEndTimeInput);
        }
      }
    } else {
      applySmartAllowancesForComputed(Math.min(16, Math.max(0, Number(hoursInput) || 0)));
    }
  };

  const handleHoursChange = (val: string) => {
    setHoursInput(val);
    const num = Math.min(16, Math.max(0, Number(val) || 0));
    applySmartAllowancesForComputed(num);
  };

  const handleEndTimeChange = (val: string) => {
    setEndTimeInput(val);
    const parsed = calculateOtFromEndTime(val);
    applySmartAllowancesForComputed(parsed.hours, val);
  };

  const handleTimeRangeChange = (nextStart: string, nextEnd: string, nextBreak: string) => {
    setStartTimeInput(nextStart);
    setRangeEndTimeInput(nextEnd);
    setBreakMinutesInput(nextBreak);
    const brk = Number(nextBreak) || 0;
    if (isOvertimeOnlyMode) {
      const res = calculateTimeRangeDuration({
        startTime: nextStart,
        endTime: nextEnd,
        breakMinutes: brk,
      });
      applySmartAllowancesForComputed(res.hours);
    } else {
      const res = calculateGeneralDutyOtFromTimeRange({
        startTime: nextStart,
        endTime: nextEnd,
        breakMinutes: brk,
      });
      applySmartAllowancesForComputed(res.otHours, nextEnd);
    }
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (isDesktop) return;
    if (info.offset.y > 70 || info.velocity.y > 300) {
      onClose();
    }
  };

  const handleDeleteDayLog = async () => {
    if (saving) return;
    if (!confirmClearArmed) {
      setConfirmClearArmed(true);
      return;
    }
    setSaving(true);
    try {
      await deleteDayLog(date);
      toast.success(t('fridayDuty.clearedToast'));
      onClose();
    } catch (err) {
      const classified = classifySupabaseError(err, 'Delete failed', 'common.deleteFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (saving) return;
    if (isGeneralDutyMode) {
      setShowValidationErrors(true);
      if (!generalDutyValidation.valid) {
        const firstErr = generalDutyValidation.errors[0];
        if (firstErr === 'same_date_not_allowed') {
          toast.error(t('fridayDuty.altHolidaySameDate'));
        } else {
          toast.error(t('fridayDuty.altHolidayRequired'));
        }
        return;
      }
      if (generalDutyValidation.holidayConflictWith && !confirmReplaceHolidayLink) {
        toast.error(
          t('fridayDuty.altHolidayConflict', {
            date: formatDateLocalized(altHolidayDate, language),
            existingWorkDate: formatDateLocalized(
              generalDutyValidation.holidayConflictWith.date,
              language
            ),
          })
        );
        return;
      }

      const methodToken: OvertimeEntryMethod =
        inputMethod === 'timeRange'
          ? 'time_range'
          : inputMethod === 'endTime'
            ? 'end_time'
            : 'hours';

      setSaving(true);
      try {
        await upsertAttendanceAndOt({
          date,
          status: 'present',
          dutyType: 'general_duty',
          alternativeHolidayDate: altHolidayDate.trim(),
          holidayReason: holidayReason.trim(),
          note: note.trim(),
          isHolidayAdjustment: false,
          otHours: hasOt ? computedOtHours : 0,
          snackBill: hasOt ? snackBill : false,
          nightBill: hasOt ? nightBill : false,
          overtimeDutyType: hasOt ? 'general_duty_ot' : undefined,
          overtimeEntryMethod: hasOt ? methodToken : undefined,
          overtimeStartTime: hasOt && inputMethod === 'timeRange' ? startTimeInput : null,
          overtimeEndTime:
            hasOt && inputMethod === 'timeRange'
              ? rangeEndTimeInput
              : hasOt && inputMethod === 'endTime'
                ? endTimeInput
                : null,
          overtimeBreakDuration:
            hasOt && inputMethod === 'timeRange'
              ? Math.min(360, Math.max(0, Math.round(Number(breakMinutesInput) || 0)))
              : 0,
          replaceHolidayConflictWorkDate: generalDutyValidation.holidayConflictWith?.date ?? null,
        });

        toast.success(t('dailyLog.savedToast'));
        onClose();
      } catch (err) {
        const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
        toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
      } finally {
        setSaving(false);
      }
      return;
    }

    if (isOvertimeOnlyMode) {
      if (overtimeDutyConflict.hasExistingGeneralOrAttendance && !confirmRemoveAttendance) {
        toast.error(t('fridayDuty.typeSwitchToOtConfirm'));
        return;
      }
      if (computedOtHours <= 0 && !snackBill && !nightBill) {
        toast.error(t('fridayDuty.otRequiredError'));
        return;
      }

      const methodToken: OvertimeEntryMethod = inputMethod === 'timeRange' ? 'time_range' : 'hours';

      setSaving(true);
      try {
        await upsertOvertimeOnly({
          date,
          hours: computedOtHours,
          snackBill,
          nightBill,
          dutyType: 'overtime_duty',
          overtimeEntryMethod: methodToken,
          overtimeStartTime: inputMethod === 'timeRange' ? startTimeInput : null,
          overtimeEndTime: inputMethod === 'timeRange' ? rangeEndTimeInput : null,
          overtimeBreakDuration:
            inputMethod === 'timeRange'
              ? Math.min(360, Math.max(0, Math.round(Number(breakMinutesInput) || 0)))
              : 0,
          removeExistingAttendance: true,
        });

        toast.success(t('dailyLog.savedToast'));
        onClose();
      } catch (err) {
        const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
        toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
      } finally {
        setSaving(false);
      }
      return;
    }

    const methodToken: OvertimeEntryMethod =
      inputMethod === 'timeRange'
        ? 'time_range'
        : inputMethod === 'endTime'
          ? 'end_time'
          : 'hours';

    setSaving(true);
    try {
      await upsertAttendanceAndOt({
        date,
        status: activeChoiceMeta.status,
        note: note.trim(),
        isHolidayAdjustment: activeChoiceMeta.isHolidayAdjustment,
        dutyType: activeChoiceMeta.status === 'holiday_duty' ? 'holiday_duty' : 'normal',
        alternativeHolidayDate: null,
        holidayReason: '',
        otHours: isAbsentMode || !hasOt ? 0 : computedOtHours,
        snackBill: isAbsentMode || !hasOt ? false : snackBill,
        nightBill: isAbsentMode || !hasOt ? false : nightBill,
        overtimeDutyType: !isAbsentMode && hasOt ? 'regular_ot' : undefined,
        overtimeEntryMethod: !isAbsentMode && hasOt ? methodToken : undefined,
        overtimeStartTime: !isAbsentMode && hasOt && inputMethod === 'timeRange' ? startTimeInput : null,
        overtimeEndTime:
          !isAbsentMode && hasOt && inputMethod === 'timeRange'
            ? rangeEndTimeInput
            : !isAbsentMode && hasOt && inputMethod === 'endTime'
              ? endTimeInput
              : null,
        overtimeBreakDuration:
          !isAbsentMode && hasOt && inputMethod === 'timeRange'
            ? Math.min(360, Math.max(0, Math.round(Number(breakMinutesInput) || 0)))
            : 0,
      });
      toast.success(t('dailyLog.savedToast'));
      onClose();
    } catch (err) {
      const classified = classifySupabaseError(err, 'Save failed', 'common.saveFailed');
      toast.error(t(classified.i18nKey), { id: `mutation-error-${classified.kind}` });
    } finally {
      setSaving(false);
    }
  };

  const altHolidayStatusPreview = altHolidayDate
    ? resolveAlternativeHolidayStatus(altHolidayDate, todayIso)
    : null;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="daily-log-sheet-layer"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 1, pointerEvents: 'none' }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4 overscroll-contain"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none' }}
            transition={{ duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
            onClick={onClose}
            style={{ willChange: 'opacity' }}
            className="fixed inset-0 bg-[#090D0A]/68 overscroll-contain"
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t('dailyLog.title')}
            initial={
              isDesktop
                ? { opacity: 0, scale: 0.97, y: 10 }
                : { y: '100%', opacity: 0.96 }
            }
            animate={
              isDesktop
                ? { opacity: 1, scale: 1, y: 0 }
                : { y: 0, opacity: 1 }
            }
            exit={
              isDesktop
                ? { opacity: 0, scale: 0.97, y: 8, pointerEvents: 'none' }
                : { y: '100%', opacity: 0.96, pointerEvents: 'none' }
            }
            transition={{
              duration: isDesktop ? 0.14 : 0.2,
              ease: [0.22, 1, 0.36, 1],
            }}
            style={{ willChange: 'transform, opacity' }}
            drag={isDesktop ? false : 'y'}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0, bottom: 0.18 }}
            dragSnapToOrigin
            dragMomentum={false}
            onDragEnd={handleDragEnd}
            className="relative z-10 w-full max-w-md max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_24px_60px_-14px_rgba(0,0,0,0.68)] pb-[env(safe-area-inset-bottom)] overflow-hidden"
          >
            {/* Top Drag Handle + Header */}
            <div
              onPointerDown={isDesktop ? undefined : (e) => dragControls.start(e)}
              className={`shrink-0 px-5 pt-3 sm:pt-4 pb-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] select-none ${
                isDesktop ? '' : 'touch-none cursor-grab active:cursor-grabbing'
              }`}
            >
              <div
                className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-[var(--border-strong)] sm:hidden"
                aria-hidden="true"
              />
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-accent-neon">
                      {step === 1 ? t('dailyLog.step1Badge') : t('dailyLog.step2Badge')}
                    </span>
                    {isWeeklyOff && (
                      <span className="px-2 py-0.5 rounded-full bg-[#38BDF8]/14 text-[#0369A1] dark:text-[#38BDF8] border border-[#38BDF8]/25 text-[10px] font-extrabold">
                        {t('fridayDuty.weeklyOffBadge')}
                      </span>
                    )}
                    {step === 1 && (
                      <span onPointerDown={(e) => e.stopPropagation()} className="inline-flex">
                        <InfoHintButton
                          title={t('dailyLog.attendanceInfoTitle')}
                          body={t('dailyLog.attendanceInfoBody')}
                          ariaLabel={t('dailyLog.attendanceInfoTitle')}
                        />
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg font-extrabold text-[var(--text-primary)] truncate">
                    {t('dailyLog.title')}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                    {formatDateLocalized(date, language)}
                  </p>
                </div>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={onClose}
                  aria-label={t('common.close')}
                  className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-2xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] active:scale-95 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              <AnimatePresence initial={false}>
                {step === 1 ? (
                  <motion.div
                    key="step-1"
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.08, ease: [0.2, 0, 0, 1] }}
                    className="space-y-4"
                  >
                    {/* Date selector */}
                    <div className="flex items-center justify-between gap-3 rounded-2xl glossy-subcard px-3.5 py-2.5">
                      <label
                        htmlFor="daily-log-date"
                        className="flex items-center gap-2 text-xs font-bold text-[var(--text-secondary)] shrink-0"
                      >
                        <Calendar className="w-4 h-4 text-accent-neon" aria-hidden="true" />
                        <span>{t('dailyLog.changeDate')}</span>
                      </label>
                      <input
                        id="daily-log-date"
                        type="date"
                        value={date}
                        onChange={(e) => {
                          if (e.target.value) {
                            setDate(e.target.value);
                            hydrateForDate(e.target.value, 1);
                          }
                        }}
                        className="bg-transparent text-sm font-bold text-[var(--text-primary)] focus:outline-none text-right tabular-nums dark:[color-scheme:dark]"
                      />
                    </div>

                    {/* Linked Alternative Holiday Info if this date is an off day for a General Duty */}
                    {linkedFromGeneralDuty && (
                      <div className="rounded-2xl border border-[#A855F7]/35 bg-[#A855F7]/10 px-3.5 py-2.5 flex items-start gap-2.5">
                        <Link2 className="w-4 h-4 text-[#9333EA] dark:text-[#C084FC] shrink-0 mt-0.5" />
                        <div className="min-w-0 text-xs">
                          <p className="font-extrabold text-[var(--text-primary)]">
                            {t('fridayDuty.altHolidayCardTitle')} ·{' '}
                            <span className="text-[#9333EA] dark:text-[#C084FC]">
                              {linkedFromGeneralDuty.status === 'scheduled'
                                ? t('fridayDuty.statusScheduled')
                                : t('fridayDuty.statusTaken')}
                            </span>
                          </p>
                          <p className="text-[var(--text-secondary)] mt-0.5">
                            {t('fridayDuty.altHolidayLinkedFrom', {
                              workDate: formatDateLocalized(linkedFromGeneralDuty.workDate, language),
                            })}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Friday duty classification guide */}
                    {showFridayClassificationMenu && (
                      <div className="rounded-2xl border border-[#38BDF8]/25 bg-[#38BDF8]/8 px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-extrabold text-[var(--text-primary)]">
                            {t('fridayDuty.classificationTitle')}
                          </p>
                          {entrySource !== 'calendar' && (
                            <button
                              type="button"
                              onClick={() => setFridayMenuExpanded(false)}
                              className="inline-flex items-center gap-1 rounded-xl border border-[#38BDF8]/30 bg-[var(--bg-surface)]/80 px-2.5 py-1 text-[11px] font-extrabold text-[#0369A1] dark:text-[#38BDF8] hover:bg-[#38BDF8]/12 active:scale-95 transition-all shrink-0"
                            >
                              <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                              <span>{t('fridayDuty.backToAllDutyOptions')}</span>
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-relaxed">
                          {t('fridayDuty.classificationHint')}
                        </p>
                      </div>
                    )}

                    {/* Selection Cards */}
                    <div className="space-y-2.5">
                      {availableChoices.map((choice) => {
                        const Icon = choice.icon;
                        const isSelected = hasPickedAttendance && selectedChoice === choice.id;
                        return (
                          <React.Fragment key={choice.id}>
                            <button
                              type="button"
                              onClick={() => handleSelectChoice(choice)}
                              aria-pressed={isSelected}
                              className={`w-full min-h-[64px] rounded-2xl border px-3.5 py-3 flex items-center justify-between gap-3 text-left active:scale-[0.98] transition-all ${
                                isSelected
                                  ? `border-[1.5px] ${choice.selectedCardClass}`
                                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_2px_10px_-4px_rgba(9,13,10,0.06)] dark:shadow-[0_4px_14px_-6px_rgba(0,0,0,0.45)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-2)]/65'
                              }`}
                            >
                              <div className="flex items-center gap-3.5 min-w-0">
                                <span
                                  className={`h-11 w-11 rounded-2xl border flex items-center justify-center shrink-0 transition-all ${
                                    isSelected ? choice.selectedIconClass : choice.idleIconClass
                                  }`}
                                >
                                  <Icon className="w-[21px] h-[21px]" strokeWidth={2.1} aria-hidden />
                                </span>
                                <div className="min-w-0">
                                  <span
                                    className={`block text-[15px] sm:text-base font-extrabold truncate ${
                                      isSelected ? choice.selectedLabelClass : 'text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {t(choice.labelKey)}
                                  </span>
                                  {choice.descKey && (
                                    <span
                                      className={`block text-[11px] leading-snug mt-0.5 ${
                                        isSelected && choice.id === 'holiday_adjust'
                                          ? 'text-white/75'
                                          : 'text-[var(--text-muted)]'
                                      }`}
                                    >
                                      {t(choice.descKey)}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {isSelected ? (
                                <span
                                  className={`h-6 w-6 rounded-full flex items-center justify-center shrink-0 ${choice.checkBadgeClass}`}
                                  aria-hidden="true"
                                >
                                  <Check className="w-3.5 h-3.5" strokeWidth={2.8} />
                                </span>
                              ) : (
                                <span
                                  className="h-5 w-5 rounded-full border-[1.5px] border-[var(--border-strong)] bg-[var(--bg-surface-2)]/50 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                            </button>

                            {/* Always show Friday / Weekly Off Duty right below Present */}
                            {!showFridayClassificationMenu && choice.id === 'present' && (
                              <button
                                type="button"
                                disabled={!isWeeklyOff}
                                aria-disabled={!isWeeklyOff}
                                data-testid="friday-weekly-off-entry-btn"
                                onClick={() => {
                                  if (isWeeklyOff) {
                                    setFridayMenuExpanded(true);
                                  }
                                }}
                                className={
                                  isWeeklyOff
                                    ? 'w-full min-h-[68px] rounded-2xl border-[1.5px] border-[#0EA5E9]/65 dark:border-[#38BDF8]/70 bg-gradient-to-r from-[#38BDF8]/18 via-[#0EA5E9]/8 to-[var(--bg-surface)] dark:from-[#38BDF8]/16 dark:via-[#0F202A] dark:to-[#10181C] px-3.5 py-3 flex items-center justify-between gap-3 text-left shadow-[0_8px_22px_-10px_rgba(14,165,233,0.42)] hover:border-[#0EA5E9] dark:hover:border-[#38BDF8] active:scale-[0.98] transition-all'
                                    : 'w-full min-h-[68px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/55 px-3.5 py-3 flex items-center justify-between gap-3 text-left cursor-not-allowed select-none'
                                }
                              >
                                <div className="flex items-center gap-3.5 min-w-0">
                                  <span
                                    className={
                                      isWeeklyOff
                                        ? 'h-11 w-11 rounded-2xl border border-white/45 bg-gradient-to-br from-[#7DD3FC] to-[#0284C7] text-[#04141D] flex items-center justify-center shrink-0 shadow-[0_6px_14px_-4px_rgba(14,165,233,0.45)]'
                                        : 'h-11 w-11 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 text-[var(--text-muted)] flex items-center justify-center shrink-0'
                                    }
                                  >
                                    <CalendarClock
                                      className="w-[21px] h-[21px]"
                                      strokeWidth={2.1}
                                      aria-hidden
                                    />
                                  </span>
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span
                                        className={`text-[15px] sm:text-base font-extrabold truncate ${
                                          isWeeklyOff
                                            ? 'text-[var(--text-primary)]'
                                            : 'text-[var(--text-muted)]'
                                        }`}
                                      >
                                        {t('fridayDuty.weeklyOffEntryTitle')}
                                      </span>
                                      {isWeeklyOff && (
                                        <span className="px-2 py-0.5 rounded-full bg-[#090D0A] dark:bg-[#B8FF35]/20 border border-[#B8FF35]/35 dark:border-[#B8FF35]/40 text-[#B8FF35] text-[10px] font-extrabold leading-tight">
                                          {t('fridayDuty.weeklyOffEntryActiveBadge')}
                                        </span>
                                      )}
                                    </div>
                                    {isWeeklyOff ? (
                                      <span className="block text-[11px] leading-snug text-[var(--text-secondary)]">
                                        {t('fridayDuty.weeklyOffEntryDescActive')}
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#FF8A24]/45 bg-[#FF8A24]/14 px-2 py-0.5 text-[11px] font-extrabold text-[#B84E00] dark:text-[#FFA754] leading-tight">
                                        <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                        <span>{t('fridayDuty.weeklyOffEntryDisabledHint')}</span>
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <span
                                  className={
                                    isWeeklyOff
                                      ? 'h-8 w-8 rounded-xl bg-[#0EA5E9]/16 dark:bg-[#38BDF8]/18 text-[#0369A1] dark:text-[#38BDF8] flex items-center justify-center shrink-0'
                                      : 'h-8 w-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 text-[var(--text-muted)] flex items-center justify-center shrink-0'
                                  }
                                  aria-hidden="true"
                                >
                                  {isWeeklyOff ? (
                                    <ChevronRight className="w-4 h-4" strokeWidth={2.5} />
                                  ) : (
                                    <Lock className="w-3.5 h-3.5" />
                                  )}
                                </span>
                              </button>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>

                    {hasAnyExistingLog && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={handleDeleteDayLog}
                          disabled={saving}
                          className={`w-full min-h-[44px] rounded-2xl border px-3.5 py-2.5 text-xs font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-60 disabled:cursor-not-allowed ${
                            confirmClearArmed
                              ? 'border-[#FF4545] bg-[#FF4545]/15 text-[#DC2626] dark:text-[#FF7B7B]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 text-[var(--text-muted)] hover:text-[#DC2626] dark:hover:text-[#FF7B7B]'
                          }`}
                        >
                          <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>
                            {confirmClearArmed
                              ? t('fridayDuty.clearDayLogConfirm')
                              : t('fridayDuty.clearDayLogBtn')}
                          </span>
                        </button>
                      </div>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="step-2"
                    initial={{ opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.08, ease: [0.2, 0, 0, 1] }}
                    className="space-y-3"
                  >
                    {/* Step 1 Summary + Back */}
                    <div className="flex items-center justify-between gap-2 rounded-2xl glossy-subcard px-3.5 py-2">
                      <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {t(activeChoiceMeta.labelKey)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          allowStep2PushRef.current = true;
                          setStep(1);
                        }}
                        className="min-h-[36px] px-3 rounded-xl text-[13px] font-extrabold text-accent-neon hover:bg-[#B8FF35]/15 active:scale-95 transition-transform inline-flex items-center gap-1 shrink-0"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('dailyLog.backToAttendance')}</span>
                      </button>
                    </div>

                    {/* General Duty Mode: Alternative Holiday Date + Optional Reason */}
                    {isGeneralDutyMode && (
                      <div className="space-y-3 rounded-2xl border border-[#0EA5E9]/35 bg-[#0EA5E9]/8 dark:bg-[#38BDF8]/8 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="alt-holiday-date"
                            className="text-xs font-extrabold text-[var(--text-primary)] flex items-center gap-1.5"
                          >
                            <Link2 className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                            <span>{t('fridayDuty.altHolidayLabel')}</span>
                          </label>
                          {altHolidayStatusPreview && altHolidayDate !== date && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                altHolidayStatusPreview === 'scheduled'
                                  ? 'bg-[#A855F7]/15 text-[#7E22CE] dark:text-[#D8B4FE]'
                                  : 'bg-[#090D0A] text-[#B8FF35] dark:bg-[#B8FF35]/18 dark:text-[#B8FF35]'
                              }`}
                            >
                              {altHolidayStatusPreview === 'scheduled'
                                ? t('fridayDuty.statusScheduled')
                                : t('fridayDuty.statusTaken')}
                            </span>
                          )}
                        </div>

                        <input
                          id="alt-holiday-date"
                          type="date"
                          value={altHolidayDate}
                          onChange={(e) => {
                            setAltHolidayDate(e.target.value);
                            setConfirmReplaceHolidayLink(false);
                          }}
                          className="app-input text-sm font-bold tabular-nums dark:[color-scheme:dark]"
                        />

                        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                          {t('fridayDuty.altHolidayHelp')}
                        </p>

                        {altHolidayDate && altHolidayDate !== date && (
                          <div className="rounded-xl bg-[var(--bg-surface)]/80 border border-[var(--border-subtle)] px-3 py-2 flex items-center gap-2 text-[11px] font-bold text-[var(--text-primary)] tabular-nums">
                            <ArrowLeftRight className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8] shrink-0" />
                            <span className="truncate">
                              {t('fridayDuty.linkedPairBadge', {
                                workDate: formatDateLocalized(date, language),
                                holidayDate: formatDateLocalized(altHolidayDate, language),
                              })}
                            </span>
                          </div>
                        )}

                        {showValidationErrors && !generalDutyValidation.valid && (
                          <div className="rounded-xl border border-[#FF4545]/45 bg-[#FF4545]/12 px-3 py-2 text-xs font-bold text-[#DC2626] dark:text-[#FF8585]">
                            {generalDutyValidation.errors.includes('same_date_not_allowed')
                              ? t('fridayDuty.altHolidaySameDate')
                              : t('fridayDuty.altHolidayRequired')}
                          </div>
                        )}

                        {generalDutyValidation.holidayConflictWith && (
                          <div className="rounded-xl border border-[#FF8A24]/45 bg-[#FF8A24]/12 p-3 space-y-2">
                            <div className="flex items-start gap-2 text-xs font-bold text-[#B45309] dark:text-[#FDBA74]">
                              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>
                                {t('fridayDuty.altHolidayConflict', {
                                  date: formatDateLocalized(altHolidayDate, language),
                                  existingWorkDate: formatDateLocalized(
                                    generalDutyValidation.holidayConflictWith.date,
                                    language
                                  ),
                                })}
                              </span>
                            </div>
                            <label className="flex items-start gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={confirmReplaceHolidayLink}
                                onChange={(e) => setConfirmReplaceHolidayLink(e.target.checked)}
                                className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[#0EA5E9]"
                              />
                              <span>
                                {t('fridayDuty.replaceAltHolidayLink', {
                                  date: formatDateLocalized(altHolidayDate, language),
                                  existingWorkDate: formatDateLocalized(
                                    generalDutyValidation.holidayConflictWith.date,
                                    language
                                  ),
                                })}
                              </span>
                            </label>
                          </div>
                        )}

                        {generalDutyValidation.requiresTypeSwitchConfirmation && (
                          <div className="rounded-xl border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-3 py-2 text-[11px] font-semibold text-[var(--text-secondary)]">
                            {t('fridayDuty.typeSwitchToGeneralConfirm', {
                              hours: formatNumberLocalized(
                                generalDutyValidation.existingWorkOvertime?.hours ?? 0,
                                language,
                                1
                              ),
                            })}
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor="holiday-reason-input"
                            className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                          >
                            {t('fridayDuty.holidayReasonLabel')}
                          </label>
                          <input
                            id="holiday-reason-input"
                            type="text"
                            value={holidayReason}
                            onChange={(e) => setHolidayReason(e.target.value)}
                            placeholder={t('fridayDuty.holidayReasonPlaceholder')}
                            className="app-input min-h-[42px] py-2 text-xs"
                          />
                        </div>

                        <p className="text-[11px] font-semibold text-[#0369A1] dark:text-[#7DD3FC]">
                          {t('fridayDuty.generalNormalRuleNote')}
                        </p>
                      </div>
                    )}

                    {/* Overtime-Only Mode: Strict Separation Notice + Conflict Confirm */}
                    {isOvertimeOnlyMode && (
                      <div className="space-y-2.5">
                        <div className="rounded-2xl border border-[#FF8A24]/35 bg-[#FF8A24]/10 p-3.5 flex items-start gap-2.5">
                          <Flame className="w-4 h-4 text-[#C85A00] dark:text-[#FFA754] shrink-0 mt-0.5" />
                          <p className="text-xs font-semibold text-[var(--text-primary)] leading-relaxed">
                            {t('fridayDuty.overtimeOnlyBanner')}
                          </p>
                        </div>

                        {overtimeDutyConflict.hasExistingGeneralOrAttendance && (
                          <div className="rounded-2xl border border-[#FF4545]/40 bg-[#FF4545]/10 p-3 space-y-2">
                            <div className="flex items-start gap-2 text-xs font-bold text-[#DC2626] dark:text-[#FF8585]">
                              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>{t('fridayDuty.typeSwitchToOtConfirm')}</span>
                            </div>
                            <label className="flex items-start gap-2 text-xs font-semibold text-[var(--text-primary)] cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={confirmRemoveAttendance}
                                onChange={(e) => setConfirmRemoveAttendance(e.target.checked)}
                                className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[#FF8A24]"
                              />
                              <span>{t('fridayDuty.confirmRemoveAttendance')}</span>
                            </label>
                          </div>
                        )}
                      </div>
                    )}

                    {isAbsentMode ? (
                      /* Absent Path: Optional Reason Textarea */
                      <div>
                        <label
                          htmlFor="absent-reason"
                          className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                        >
                          {t('dailyLog.absentReasonLabel')}
                        </label>
                        <textarea
                          id="absent-reason"
                          rows={3}
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder={t('dailyLog.absentReasonPlaceholder')}
                          className="app-input min-h-[96px] py-3"
                        />
                      </div>
                    ) : (
                      /* Overtime Section (Always expanded for Overtime Duty; toggleable for Attendance/General Duty) */
                      <div className="space-y-3">
                        {!isOvertimeOnlyMode && (
                          <div>
                            <div className="flex items-center gap-1.5 mb-2">
                              <p className="text-xs font-bold text-[var(--text-primary)]">
                                {isGeneralDutyMode
                                  ? t('fridayDuty.additionalOtQuestion')
                                  : t('dailyLog.didWorkOtQuestion')}
                              </p>
                              <InfoHintButton
                                title={t('dailyLog.otInfoTitle')}
                                body={t('dailyLog.otInfoBody')}
                                ariaLabel={t('dailyLog.otInfoTitle')}
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleHasOt(true)}
                                className={`min-h-[46px] rounded-2xl border text-[15px] font-extrabold active:scale-95 transition-all ${
                                  hasOt
                                    ? 'liquid-neon-btn'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                {t('dailyLog.yes')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleHasOt(false)}
                                className={`min-h-[46px] rounded-2xl border text-[15px] font-extrabold active:scale-95 transition-all ${
                                  !hasOt
                                    ? 'border-[#090D0A] dark:border-[#B8FF35]/60 bg-[#090D0A] dark:bg-[#18221B] text-[#B8FF35]'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                {t('dailyLog.no')}
                              </button>
                            </div>
                          </div>
                        )}

                        <AnimatePresence initial={false}>
                          {(isOvertimeOnlyMode || hasOt) && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.2 }}
                              className="overflow-hidden space-y-3"
                            >
                              {/* Input Method Toggle */}
                              {isOvertimeOnlyMode ? (
                                <div className="grid grid-cols-2 gap-1 rounded-2xl glossy-subcard p-1">
                                  <button
                                    type="button"
                                    onClick={() => handleSwitchInputMethod('hours')}
                                    className={`min-h-[42px] rounded-xl text-[13px] font-extrabold transition-all ${
                                      inputMethod === 'hours'
                                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]'
                                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {t('fridayDuty.entryMethodHours')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSwitchInputMethod('timeRange')}
                                    className={`min-h-[42px] rounded-xl text-[13px] font-extrabold transition-all ${
                                      inputMethod === 'timeRange'
                                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]'
                                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {t('fridayDuty.entryMethodTimeRange')}
                                  </button>
                                </div>
                              ) : (
                                <div className="grid grid-cols-3 gap-1 rounded-2xl glossy-subcard p-1">
                                  <button
                                    type="button"
                                    onClick={() => handleSwitchInputMethod('hours')}
                                    className={`min-h-[40px] rounded-xl text-xs font-extrabold transition-all ${
                                      inputMethod === 'hours'
                                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]'
                                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {t('dailyLog.byHours')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSwitchInputMethod('endTime')}
                                    className={`min-h-[40px] rounded-xl text-xs font-extrabold transition-all ${
                                      inputMethod === 'endTime'
                                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]'
                                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {t('dailyLog.byEndTime')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSwitchInputMethod('timeRange')}
                                    className={`min-h-[40px] rounded-xl text-xs font-extrabold transition-all ${
                                      inputMethod === 'timeRange'
                                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs border border-[var(--border-subtle)]'
                                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                    }`}
                                  >
                                    {t('fridayDuty.entryMethodTimeRange')}
                                  </button>
                                </div>
                              )}

                              {inputMethod === 'hours' ? (
                                <div className="space-y-2">
                                  <div
                                    onPointerDown={(e) => e.stopPropagation()}
                                    className="flex items-center gap-2 overflow-x-auto pb-1 snap-x snap-mandatory touch-pan-x"
                                    aria-label={t('attendance.otHours')}
                                  >
                                    {HOURS_PRESETS.map((preset) => {
                                      const active = Number(hoursInput) === preset;
                                      const isHighOt = preset >= 5;
                                      return (
                                        <button
                                          key={preset}
                                          type="button"
                                          onClick={() => handleHoursChange(String(preset))}
                                          className={`w-[calc((100%-1.5rem)/4)] shrink-0 snap-start min-h-[42px] rounded-2xl border text-[13px] font-extrabold tabular-nums active:scale-95 transition-all inline-flex items-center justify-center gap-1 ${
                                            active
                                              ? isHighOt
                                                ? 'border-[#FF6A1A] bg-gradient-to-b from-[#FF9F38] via-[#FF7A1C] to-[#FF4D1A] text-white shadow-[0_6px_18px_rgba(255,106,26,0.38)]'
                                                : 'liquid-neon-btn'
                                              : isHighOt
                                                ? 'border-[#FF8A24]/40 bg-[#FF8A24]/10 text-[#C85A00] dark:text-[#FF9E44] hover:border-[#FF8A24]'
                                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                          }`}
                                        >
                                          {isHighOt && <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                                          <span>
                                            {formatNumberLocalized(preset, language)}{' '}
                                            {t('attendance.hoursSuffix')}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="relative">
                                    <Clock
                                      className="w-4 h-4 text-accent-neon absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                                      aria-hidden="true"
                                    />
                                    <input
                                      type="number"
                                      step="0.5"
                                      min="0"
                                      max="16"
                                      aria-label={t('attendance.otHours')}
                                      value={hoursInput}
                                      onChange={(e) => handleHoursChange(e.target.value)}
                                      className="app-input pl-10 pr-4 text-base font-bold tabular-nums"
                                    />
                                  </div>
                                </div>
                              ) : inputMethod === 'endTime' && !isOvertimeOnlyMode ? (
                                <div className="space-y-1.5">
                                  <label
                                    htmlFor="daily-log-end-time"
                                    className="block text-xs font-bold text-[var(--text-secondary)]"
                                  >
                                    {t('dailyLog.endTimeLabel')}
                                  </label>
                                  <input
                                    id="daily-log-end-time"
                                    type="time"
                                    value={endTimeInput}
                                    onChange={(e) => handleEndTimeChange(e.target.value)}
                                    className="app-input text-base font-bold tabular-nums dark:[color-scheme:dark]"
                                  />
                                  <p className="text-xs font-semibold text-accent-neon tabular-nums">
                                    {t('dailyLog.endTimeHint', {
                                      hours: formatNumberLocalized(computedOtHours, language, 1),
                                    })}
                                  </p>
                                </div>
                              ) : (
                                <div className="space-y-2.5">
                                  <div className="grid grid-cols-3 gap-2">
                                    <div>
                                      <label
                                        htmlFor="ot-range-start"
                                        className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1"
                                      >
                                        {t('fridayDuty.startTimeLabel')}
                                      </label>
                                      <input
                                        id="ot-range-start"
                                        type="time"
                                        value={startTimeInput}
                                        onChange={(e) =>
                                          handleTimeRangeChange(
                                            e.target.value,
                                            rangeEndTimeInput,
                                            breakMinutesInput
                                          )
                                        }
                                        className="app-input min-h-[42px] px-2.5 text-sm font-bold tabular-nums dark:[color-scheme:dark]"
                                      />
                                    </div>
                                    <div>
                                      <label
                                        htmlFor="ot-range-end"
                                        className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1"
                                      >
                                        {t('fridayDuty.endTimeLabel')}
                                      </label>
                                      <input
                                        id="ot-range-end"
                                        type="time"
                                        value={rangeEndTimeInput}
                                        onChange={(e) =>
                                          handleTimeRangeChange(
                                            startTimeInput,
                                            e.target.value,
                                            breakMinutesInput
                                          )
                                        }
                                        className="app-input min-h-[42px] px-2.5 text-sm font-bold tabular-nums dark:[color-scheme:dark]"
                                      />
                                    </div>
                                    <div>
                                      <label
                                        htmlFor="ot-range-break"
                                        className="block text-[11px] font-bold text-[var(--text-secondary)] mb-1"
                                      >
                                        {t('fridayDuty.breakMinutesLabel')}
                                      </label>
                                      <input
                                        id="ot-range-break"
                                        type="number"
                                        min="0"
                                        max="360"
                                        step="15"
                                        value={breakMinutesInput}
                                        onChange={(e) =>
                                          handleTimeRangeChange(
                                            startTimeInput,
                                            rangeEndTimeInput,
                                            e.target.value
                                          )
                                        }
                                        className="app-input min-h-[42px] px-2.5 text-sm font-bold tabular-nums"
                                      />
                                    </div>
                                  </div>

                                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 px-3 py-2 text-xs space-y-0.5 tabular-nums">
                                    {isOvertimeOnlyMode ? (
                                      <p className="font-bold text-[#C85A00] dark:text-[#FFA754]">
                                        {t('fridayDuty.otOnlyRangeSummary', {
                                          start: formatClockTimeDisplay(startTimeInput, language),
                                          end: formatClockTimeDisplay(rangeEndTimeInput, language),
                                          break: formatNumberLocalized(
                                            Math.min(
                                              360,
                                              Math.max(0, Math.round(Number(breakMinutesInput) || 0))
                                            ),
                                            language
                                          ),
                                          ot: formatNumberLocalized(computedOtHours, language, 1),
                                        })}
                                      </p>
                                    ) : (
                                      <>
                                        <p className="text-[11px] text-[var(--text-muted)]">
                                          {t('fridayDuty.totalTimeRangeResult', {
                                            total: formatNumberLocalized(
                                              generalDutyRangeCalc.totalSpanHours,
                                              language,
                                              1
                                            ),
                                            break: formatNumberLocalized(
                                              Math.min(
                                                360,
                                                Math.max(0, Math.round(Number(breakMinutesInput) || 0))
                                              ),
                                              language
                                            ),
                                          })}
                                        </p>
                                        <p className="font-bold text-accent-neon">
                                          {t('fridayDuty.generalOtRangeSummary', {
                                            net: formatNumberLocalized(
                                              Math.max(
                                                0,
                                                generalDutyRangeCalc.totalSpanHours -
                                                  generalDutyRangeCalc.breakHours
                                              ),
                                              language,
                                              1
                                            ),
                                            ot: formatNumberLocalized(computedOtHours, language, 1),
                                          })}
                                        </p>
                                      </>
                                    )}
                                  </div>
                                </div>
                              )}

                              {/* Live Duty Window Readout for non-Overtime-Only days */}
                              {!isOvertimeOnlyMode && (
                                <div className="rounded-xl border border-[#75E900]/30 dark:border-[#B8FF35]/25 bg-[#75E900]/8 dark:bg-[#B8FF35]/8 px-3 py-2 flex items-center gap-2 text-[11px] font-semibold text-[var(--text-primary)] tabular-nums">
                                  <Clock className="w-3.5 h-3.5 text-accent-neon shrink-0" aria-hidden="true" />
                                  <span className="truncate">
                                    {t('dailyLog.shiftScheduleLine', { endTime: shiftEndTimeLabel })}
                                  </span>
                                </div>
                              )}

                              {/* Smart Allowance Toggles */}
                              <div className="space-y-2">
                                <div className="rounded-2xl glossy-subcard px-3 py-2 flex items-center justify-between gap-3">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="h-8 w-8 rounded-xl bg-[#090D0A] text-[#B8FF35] border border-[#B8FF35]/30 flex items-center justify-center shrink-0">
                                      <Coffee className="w-4 h-4" aria-hidden="true" />
                                    </span>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                          {t('dailyLog.snacksLabel', {
                                            amount: formatCurrencyBDT(snackAmount, language),
                                          })}
                                        </p>
                                        {isAutoSnackActive && (
                                          <span className="px-1.5 py-0.5 rounded-md bg-[#090D0A] dark:bg-[#B8FF35]/20 text-[#B8FF35] text-[10px] font-extrabold leading-none shrink-0">
                                            {t('dailyLog.autoBadge')}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                                        {t('dailyLog.smartSnacksHint')}
                                      </p>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={snackBill}
                                    aria-label={t('dailyLog.snacksLabel', {
                                      amount: formatCurrencyBDT(snackAmount, language),
                                    })}
                                    onClick={() => setSnackBill((prev) => !prev)}
                                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none ${
                                      snackBill
                                        ? 'bg-[#75E900] dark:bg-[#B8FF35]'
                                        : 'bg-[var(--border-strong)]'
                                    }`}
                                  >
                                    <span
                                      className={`inline-block h-4.5 w-4.5 transform rounded-full shadow-sm transition-transform duration-200 ${
                                        snackBill
                                          ? 'translate-x-5.5 bg-white dark:bg-[#090D0A]'
                                          : 'translate-x-1 bg-white'
                                      }`}
                                    />
                                  </button>
                                </div>

                                <div className="rounded-2xl glossy-subcard px-3 py-2 flex items-center justify-between gap-3">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="h-8 w-8 rounded-xl bg-[#FF8A24]/18 text-[#C85A00] dark:text-[#FF8A24] flex items-center justify-center shrink-0">
                                      <Moon className="w-4 h-4" aria-hidden="true" />
                                    </span>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                          {t('dailyLog.nightLabel', {
                                            amount: formatCurrencyBDT(nightAmount, language),
                                          })}
                                        </p>
                                        {isAutoNightActive && (
                                          <span className="px-1.5 py-0.5 rounded-md bg-[#FF8A24]/20 text-[#C85A00] dark:text-[#FF9E44] text-[10px] font-extrabold leading-none shrink-0">
                                            {t('dailyLog.autoBadge')}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                                        {t('dailyLog.smartNightHint')}
                                      </p>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={nightBill}
                                    aria-label={t('dailyLog.nightLabel', {
                                      amount: formatCurrencyBDT(nightAmount, language),
                                    })}
                                    onClick={() => setNightBill((prev) => !prev)}
                                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none ${
                                      nightBill
                                        ? 'bg-[#75E900] dark:bg-[#B8FF35]'
                                        : 'bg-[var(--border-strong)]'
                                    }`}
                                  >
                                    <span
                                      className={`inline-block h-4.5 w-4.5 transform rounded-full shadow-sm transition-transform duration-200 ${
                                        nightBill
                                          ? 'translate-x-5.5 bg-white dark:bg-[#090D0A]'
                                          : 'translate-x-1 bg-white'
                                      }`}
                                    />
                                  </button>
                                </div>
                              </div>

                              {/* Live Calculation Box */}
                              <div className="rounded-2xl glossy-hero p-3.5 space-y-1.5">
                                <div className="relative z-10 flex items-center justify-between text-xs text-white/75 tabular-nums">
                                  <span>
                                    {formatNumberLocalized(computedOtHours, language, 1)}{' '}
                                    {t('attendance.hoursSuffix')} ×{' '}
                                    {formatCurrencyBDT(hourlyRate, language, 2)}
                                  </span>
                                  <span className="font-bold text-white">
                                    {formatCurrencyBDT(otCalc.otPay, language, 2)}
                                  </span>
                                </div>
                                <div className="relative z-10 flex items-center justify-between text-xs text-white/75 tabular-nums">
                                  <span>{t('dailyLog.allowancesLine')}</span>
                                  <span className="font-bold text-white">
                                    {formatCurrencyBDT(otCalc.allowancePay, language)}
                                  </span>
                                </div>
                                {isOvertimeOnlyMode && (
                                  <div className="relative z-10 text-[11px] font-semibold text-[#FDBA74]">
                                    {t('fridayDuty.otOnlyZeroBaseNote')}
                                  </div>
                                )}
                                <div className="relative z-10 pt-1.5 border-t border-white/15 flex items-center justify-between">
                                  <span className="text-xs font-bold text-white/90">
                                    {t('dailyLog.dailyTotalOt')}
                                  </span>
                                  <span className="text-sm font-extrabold text-[#B8FF35] tabular-nums">
                                    {formatCurrencyBDT(otCalc.total, language, 2)}
                                  </span>
                                </div>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {/* Optional Line / Shift Note (for attendance-backed entries) */}
                        {!isOvertimeOnlyMode && (
                          <div>
                            <label
                              htmlFor="daily-log-shift-note"
                              className="block text-xs font-bold text-[var(--text-secondary)] mb-1"
                            >
                              {t('dailyLog.shiftNoteLabel')}
                            </label>
                            <input
                              id="daily-log-shift-note"
                              type="text"
                              value={note}
                              onChange={(e) => setNote(e.target.value)}
                              placeholder={t('dailyLog.shiftNotePlaceholder')}
                              className="app-input min-h-[42px] py-2 text-xs"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Sticky Final Action Footer */}
            {step === 2 && (
              <div className="shrink-0 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="w-full min-h-[54px] rounded-2xl liquid-neon-btn text-[15px] font-extrabold disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {t('dailyLog.saveDailyLog')}
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
