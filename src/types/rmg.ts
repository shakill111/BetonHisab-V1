export type UserRole = 'worker';
export type LanguagePref = 'bn' | 'en';
export type AttendanceStatus = 'present' | 'absent' | 'friday_duty' | 'holiday_duty';
export type CoreLeaveType = 'casual' | 'sick' | 'annual' | 'maternity';
export type LeaveType =
  | CoreLeaveType
  | 'unpaid'
  | 'festival_holiday'
  | 'compensatory_weekly_holiday'
  | 'custom';
export type LeaveStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'taken'
  | 'partially_taken';
export type LeaveDayPortion = 'full_day' | 'first_half' | 'second_half';
export type EstablishmentType =
  | 'factory'
  | 'commercial_industrial'
  | 'shop'
  | 'road_transport'
  | 'tea_plantation'
  | 'newspaper'
  | 'custom';
export type WorkerAgeCategory = 'adult' | 'adolescent';
export type LeaveRuleSourceType = 'statutory' | 'company_policy';
export type LeaveAccrualMethod =
  | 'fixed_annual'
  | 'per_workday'
  | 'per_service_period'
  | 'manual'
  | 'company_defined';
export type LegalVerificationStatus =
  | 'verified_gazetted'
  | 'secondary_verified_pending_gazette'
  | 'unverified'
  | 'company_policy';
export type HolidayEventType =
  | 'government_holiday'
  | 'festival_holiday'
  | 'factory_declared_holiday'
  | 'weekly_off_override'
  | 'compensatory_weekly_holiday'
  | 'alternative_holiday';
export type WageScheduleId = 'rmg-2026' | 'rmg-2023';
export type WageVerificationStatus = 'gazetted_verified' | 'board_finalized_sro_pending';
export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'O+' | 'O-' | 'AB+' | 'AB-';
export type Gender = 'male' | 'female';

export interface WageScheduleMetadata {
  id: WageScheduleId;
  year: number;
  label_en: string;
  label_bn: string;
  source_en: string;
  source_bn: string;
  published_date: string;
  effective_date: string;
  verification_status: WageVerificationStatus;
  verification_note_en: string;
  verification_note_bn: string;
  revision_history_en: string[];
  revision_history_bn: string[];
}

export interface RoleDesignationOption {
  id: string;
  label_en: string;
  label_bn: string;
  default_grade_id: string;
  category_en: string;
  category_bn: string;
}

export interface AppUser {
  id: string;
  email: string;
  role: UserRole;
  language_pref: LanguagePref;
  /** Permanent immutable 9-digit BetonHisab ID for real registered users. Absent/null for Demo or legacy unhydrated sessions. */
  public_user_id?: string | null;
}

export interface Company {
  id: string;
  name: string;
  branches: string[];
  min_wage_grade: string;
}

export interface WageGrade {
  id: string;
  grade_name: string;
  grade_name_bn?: string;
  basic_wage: number;
  house_rent: number;
  medical: number;
  conveyance: number;
  food: number;
  default_ot_rate: number;
}

export interface WorkerProfile {
  id: string;
  full_name: string;
  company_id: string | null;
  custom_company_name?: string;
  branch: string;
  worker_id: string;
  join_date: string;
  wage_schedule_id?: WageScheduleId;
  grade_id: string | null;
  designation?: string;
  gender?: Gender | '';
  blood_group?: BloodGroup | '';
  height?: string;
  weight?: number | null;
  address?: string;
  base_salary: number;
  custom_ot_rate: number | null;
  dearness_allowance?: number;
  snack_bill_rate?: number;
  night_bill_rate?: number;
  attendance_bonus: number;
  target_bonus: number;
  festival_bonus: number;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  photo_url?: string;
}

export type NotificationType = 'general' | 'ot' | 'salary' | 'attendance' | 'holiday';

export interface NotificationPreferences {
  pushEnabled: boolean;
  dailyLogReminder: boolean;
  paydayAlert: boolean;
  holidayCompAlert: boolean;
}

export type AttendanceDutyType = 'normal' | 'general_duty' | 'holiday_duty';
export type AlternativeHolidayStatus = 'scheduled' | 'taken';
export type OvertimeDutyType = 'regular_ot' | 'general_duty_ot' | 'overtime_duty';
export type OvertimeEntryMethod = 'hours' | 'time_range' | 'end_time';

export interface AttendanceRecord {
  id: string;
  user_id: string;
  date: string; // YYYY-MM-DD (work_date)
  status: AttendanceStatus;
  note: string;
  is_holiday_adjustment: boolean;
  duty_type?: AttendanceDutyType;
  alternative_holiday_date?: string | null;
  holiday_reason?: string;
  alternative_holiday_status?: AlternativeHolidayStatus | null;
  created_at?: string;
  updated_at?: string;
}

export interface OvertimeRecord {
  id: string;
  user_id: string;
  date: string; // YYYY-MM-DD
  hours: number;
  snack_bill: boolean;
  night_bill: boolean;
  calculated_amount: number;
  hourly_ot_rate?: number | null;
  allowance_pay?: number | null;
  calculated_amount_includes_allowances?: boolean | null;
  duty_type?: OvertimeDutyType;
  overtime_entry_method?: OvertimeEntryMethod;
  overtime_start_time?: string | null;
  overtime_end_time?: string | null;
  overtime_break_duration?: number; // minutes
}

export interface LeaveStatusHistoryEntry {
  status: LeaveStatus;
  changed_at: string;
  note?: string;
}

export interface LeaveRequest {
  id: string;
  user_id: string;
  leave_type: LeaveType;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  status: LeaveStatus;
  reason: string;
  leave_year?: number;
  day_portion?: LeaveDayPortion;
  total_days?: number;
  custom_category_id?: string | null;
  supporting_doc_ref?: string;
  status_history?: LeaveStatusHistoryEntry[];
  created_at?: string;
  updated_at?: string;
  cancelled_at?: string | null;
  cancelled_reason?: string;
}

export interface LeaveCategoryRule {
  id: string;
  user_id?: string | null;
  leave_type: LeaveType;
  label_en: string;
  label_bn: string;
  source_type: LeaveRuleSourceType;
  is_paid: boolean;
  annual_entitlement: number;
  accrual_method: LeaveAccrualMethod;
  accrual_rate: number;
  min_service_months: number;
  carry_forward_allowed: boolean;
  max_accumulation: number;
  encashment_eligible: boolean;
  requires_medical_doc: boolean;
  partial_day_allowed: boolean;
  effective_from: string; // YYYY-MM-DD
  effective_to?: string | null; // YYYY-MM-DD
  is_active: boolean;
  establishment_types: EstablishmentType[];
  legal_source: string;
  legal_section: string;
  verification_status: LegalVerificationStatus;
  verification_note_en: string;
  verification_note_bn: string;
  created_at?: string;
  updated_at?: string;
}

export type LeaveBalanceAdjustmentType =
  | 'opening_balance'
  | 'carry_forward'
  | 'manual_adjustment'
  | 'refused_leave_adjustment'
  | 'encashment';

export interface LeaveBalanceAdjustment {
  id: string;
  user_id: string;
  leave_type: LeaveType;
  custom_category_id?: string | null;
  leave_year: number;
  adjustment_type: LeaveBalanceAdjustmentType;
  days: number;
  reason: string;
  effective_date: string; // YYYY-MM-DD
  created_at?: string;
}

export interface LeaveBalanceSnapshot {
  leave_type: LeaveType;
  custom_category_id?: string | null;
  rule_id: string;
  year: number;
  opening_balance: number;
  annual_entitlement: number;
  accrued_leave: number;
  carry_forward: number;
  used_leave: number;
  pending_leave: number;
  approved_leave: number;
  rejected_leave: number;
  cancelled_leave: number;
  manual_adjustment: number;
  refused_leave_protected?: number;
  raw_manual_adjustment?: number;
  encashment: number;
  reserved_pending_leave?: number;
  ordinary_remaining_balance?: number;
  ordinary_cap?: number | null;
  effective_cap_with_refused?: number | null;
  remaining_balance: number;
  capped_at_limit: boolean;
}

export type HolidayEventStatus = 'scheduled' | 'active' | 'taken' | 'cancelled';

export interface HolidayEvent {
  id: string;
  user_id: string;
  date: string; // YYYY-MM-DD
  name_en: string;
  name_bn: string;
  event_type: HolidayEventType;
  is_paid: boolean;
  source_ref?: string;
  effective_year: number;
  note?: string;
  linked_duty_date?: string | null; // For compensatory_weekly_holiday (distinct from General Duty Alt Holiday)
  status: HolidayEventStatus;
  created_at?: string;
  updated_at?: string;
}

export interface LeavePolicySettings {
  establishment_type: EstablishmentType;
  /** Statutory age classification under BLA Sec. 117(1)/(2). Defaults to 'adult'; never inferred. */
  worker_age_category?: WorkerAgeCategory;
  weekly_off_day: number; // 0=Sun ... 5=Fri ... 6=Sat
  earned_leave_divisor: number;
  earned_leave_max_cap: number;
  /** True = explicit custom override, False = follow statutory defaults, Null/Undefined = legacy or unknown provenance. */
  earned_leave_divisor_is_custom?: boolean | null;
  /** True = explicit custom override, False = follow statutory defaults, Null/Undefined = legacy or unknown provenance. */
  earned_leave_max_cap_is_custom?: boolean | null;
  maternity_entitlement_days: number;
  festival_holiday_entitlement_days: number;
  reserve_pending_balance: boolean;
  allow_intentional_overlap: boolean;
  updated_at?: string;
}


export interface PaySlip {
  id: string;
  user_id: string;
  month_year: string; // YYYY-MM
  basic_salary: number;
  ot_amount: number;
  allowances: number;
  festival_bonus: number;
  attendance_bonus: number;
  deductions: number;
  net_salary: number;
  target_bonus?: number;
  advance_deduction?: number;
  other_deduction?: number;
  ot_hours?: number;
  present_days?: number;
  absent_days?: number;
  company_name?: string;
  worker_name?: string;
  worker_id?: string;
  grade_name?: string;
  designation?: string;
  join_date?: string;
  locked?: boolean;
  generated_at?: string;
}

export type AdPlacementSlot = 'dashboard' | 'history' | 'payslip';

export interface AdPlacement {
  id: string;
  title?: string;
  description?: string;
  image_url: string;
  target_url: string;
  placement: string;
  is_active: boolean;
}


export interface Helpline {
  id: string;
  title: string;
  title_bn?: string;
  number: string;
  category: string;
}

export interface AppNotification {
  id: string;
  user_id?: string | null;
  title: string;
  title_bn?: string;
  message: string;
  message_bn?: string;
  type: NotificationType;
  is_read: boolean;
  is_global?: boolean;
  created_at: string;
}


