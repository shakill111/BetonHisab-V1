import type {
  AdPlacement,
  AttendanceRecord,
  BloodGroup,
  Company,
  Helpline,
  LanguagePref,
  LeaveRequest,
  OvertimeRecord,
  PaySlip,
  RoleDesignationOption,
  WageGrade,
  WageScheduleId,
  WageScheduleMetadata,
  WorkerProfile,
} from '../types/rmg';

export const BLOOD_GROUPS: BloodGroup[] = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];

export const RMG_DESIGNATIONS: RoleDesignationOption[] = [
  {
    id: 'senior-operator',
    label_en: 'Senior Operator / Master',
    label_bn: 'সিনিয়র অপারেটর / মাস্টার',
    default_grade_id: 'grade-1',
    category_en: 'Grade 1 Default',
    category_bn: 'গ্রেড ১ ডিফল্ট',
  },
  {
    id: 'pattern-master',
    label_en: 'Pattern / Sample Maker',
    label_bn: 'প্যাটার্ন / স্যাম্পল মেকার',
    default_grade_id: 'grade-1',
    category_en: 'Technical / Pattern',
    category_bn: 'টেকনিক্যাল / প্যাটার্ন',
  },
  {
    id: 'sewing-operator',
    label_en: 'Sewing Operator',
    label_bn: 'সুইং অপারেটর',
    default_grade_id: 'grade-2',
    category_en: 'Grade 2 Default',
    category_bn: 'গ্রেড ২ ডিফল্ট',
  },
  {
    id: 'quality-inspector',
    label_en: 'Quality Inspector / Checker',
    label_bn: 'কোয়ালিটি ইন্সপেক্টর / চেকার',
    default_grade_id: 'grade-2',
    category_en: 'Quality Control',
    category_bn: 'কোয়ালিটি কন্ট্রোল',
  },
  {
    id: 'cutting-operator',
    label_en: 'Cutting Operator',
    label_bn: 'কাটিং অপারেটর',
    default_grade_id: 'grade-2',
    category_en: 'Cutting Section',
    category_bn: 'কাটিং সেকশন',
  },
  {
    id: 'junior-operator',
    label_en: 'Junior Operator',
    label_bn: 'জুনিয়র অপারেটর',
    default_grade_id: 'grade-3',
    category_en: 'Grade 3 Default',
    category_bn: 'গ্রেড ৩ ডিফল্ট',
  },
  {
    id: 'finishing-ironman',
    label_en: 'Finishing / Ironman',
    label_bn: 'ফিনিশিং / আয়রনম্যান',
    default_grade_id: 'grade-3',
    category_en: 'Finishing Section',
    category_bn: 'ফিনিশিং সেকশন',
  },
  {
    id: 'general-helper',
    label_en: 'General Helper',
    label_bn: 'সাধারণ হেল্পার',
    default_grade_id: 'grade-4',
    category_en: 'Grade 4 Default',
    category_bn: 'গ্রেড ৪ ডিফল্ট',
  },
  {
    id: 'packer-folder',
    label_en: 'Packer / Folder',
    label_bn: 'প্যাকার / ফোল্ডার',
    default_grade_id: 'grade-4',
    category_en: 'Packing Section',
    category_bn: 'প্যাকিং সেকশন',
  },
];

export const GRADE_DEFAULT_DESIGNATION: Record<string, string> = {
  'grade-1': 'senior-operator',
  'grade-2': 'sewing-operator',
  'grade-3': 'junior-operator',
  'grade-4': 'general-helper',
};

export function getDefaultDesignationIdForGrade(gradeId: string | null | undefined): string {
  if (gradeId && GRADE_DEFAULT_DESIGNATION[gradeId]) {
    return GRADE_DEFAULT_DESIGNATION[gradeId];
  }
  return 'general-helper';
}

export function resolveDesignationLabel(
  designation: string | undefined,
  gradeId: string | null | undefined,
  language: LanguagePref
): string {
  const target = designation?.trim() || getDefaultDesignationIdForGrade(gradeId);
  const matched = RMG_DESIGNATIONS.find((d) => d.id === target);
  if (matched) {
    return language === 'bn' ? matched.label_bn : matched.label_en;
  }
  return target;
}

// 2026 RMG Minimum Wage Board Schedule (Board finalized Nov 25, 2026; Effective Dec 1, 2026)
// Note: Gross totals (21,500 / 20,000 / 19,200 / 17,000) & ~54% Grade-4 basic (9,180) reflect Board decision;
// exact allowance line items can be edited manually to match each factory's pay slip / SRO confirmation.
export const RMG_2026_GRADES: WageGrade[] = [
  {
    id: 'grade-1',
    grade_name: 'Grade 1 — Senior Operator / Master',
    grade_name_bn: 'গ্রেড ১ — সিনিয়র অপারেটর / মাস্টার',
    basic_wage: 11900,
    house_rent: 5950,
    medical: 950,
    conveyance: 700,
    food: 2000,
    default_ot_rate: 114.42,
  },
  {
    id: 'grade-2',
    grade_name: 'Grade 2 — Sewing / Knitting Operator',
    grade_name_bn: 'গ্রেড ২ — সুইং / নিটিং অপারেটর',
    basic_wage: 11000,
    house_rent: 5500,
    medical: 950,
    conveyance: 650,
    food: 1900,
    default_ot_rate: 105.77,
  },
  {
    id: 'grade-3',
    grade_name: 'Grade 3 — Junior Operator / Ironman',
    grade_name_bn: 'গ্রেড ৩ — জুনিয়র অপারেটর / আয়রনম্যান',
    basic_wage: 10500,
    house_rent: 5250,
    medical: 950,
    conveyance: 650,
    food: 1850,
    default_ot_rate: 100.96,
  },
  {
    id: 'grade-4',
    grade_name: 'Grade 4 — General Helper (2026 Minimum Floor)',
    grade_name_bn: 'গ্রেড ৪ — সাধারণ হেল্পার (২০২৬ ন্যূনতম মজুরি)',
    basic_wage: 9180,
    house_rent: 4590,
    medical: 900,
    conveyance: 600,
    food: 1730,
    default_ot_rate: 88.27,
  },
];

// Official Dec 20, 2023 Bangladesh RMG Minimum Wage Gazette (Effective Dec 1, 2023)
export const OFFICIAL_2023_GRADES: WageGrade[] = [
  {
    id: 'grade-1',
    grade_name: 'Grade 1 — Senior Master / Quality Inspector',
    grade_name_bn: 'গ্রেড ১ — সিনিয়র মাস্টার / কোয়ালিটি ইন্সপেক্টর',
    basic_wage: 8390,
    house_rent: 4195,
    medical: 750,
    conveyance: 450,
    food: 1250,
    default_ot_rate: 80.67,
  },
  {
    id: 'grade-2',
    grade_name: 'Grade 2 — Senior Sewing / Knitting Operator',
    grade_name_bn: 'গ্রেড ২ — সিনিয়র সুইং / নিটিং অপারেটর',
    basic_wage: 7882,
    house_rent: 3941,
    medical: 750,
    conveyance: 450,
    food: 1250,
    default_ot_rate: 75.79,
  },
  {
    id: 'grade-3',
    grade_name: 'Grade 3 — Junior Operator / Ironman',
    grade_name_bn: 'গ্রেড ৩ — জুনিয়র অপারেটর / আয়রনম্যান',
    basic_wage: 7400,
    house_rent: 3700,
    medical: 750,
    conveyance: 450,
    food: 1250,
    default_ot_rate: 71.15,
  },
  {
    id: 'grade-4',
    grade_name: 'Grade 4 — General Helper (2023 Minimum Wage)',
    grade_name_bn: 'গ্রেড ৪ — সাধারণ হেল্পার (২০২৩ ন্যূনতম মজুরি)',
    basic_wage: 6700,
    house_rent: 3350,
    medical: 750,
    conveyance: 450,
    food: 1250,
    default_ot_rate: 64.42,
  },
];

export const WAGE_SCHEDULES_METADATA: Record<WageScheduleId, WageScheduleMetadata> = {
  'rmg-2026': {
    id: 'rmg-2026',
    year: 2026,
    label_en: '2026 RMG Wage Board (৳17,000 Floor)',
    label_bn: '২০২৬ মজুরি বোর্ড (সর্বনিম্ন ৳১৭,০০০)',
    source_en: 'Bangladesh RMG Minimum Wage Board Final Decision & Dec 2026 Notification',
    source_bn: 'বাংলাদেশ গার্মেন্টস ন্যূনতম মজুরি বোর্ড চূড়ান্ত সিদ্ধান্ত ও ডিসেম্বর ২০২৬ বিজ্ঞপ্তি',
    published_date: '2026-11-25',
    effective_date: '2026-12-01',
    verification_status: 'board_finalized_sro_pending',
    verification_note_en:
      'Board-finalized gross minimums (৳17,000–৳21,500) & ~54% Grade-4 basic (৳9,180) effective Dec 1, 2026. Allowance line items (House Rent, Medical, Transport, Food) are indicative pending full SRO schedule — edit Basic/Gross anytime to match your factory pay slip.',
    verification_note_bn:
      'মজুরি বোর্ড কর্তৃক চূড়ান্ত মোট মজুরি (৳১৭,০০০–৳২১,৫০০) ও গ্রেড-৪ মূল বেতন ~৫৪% (৳৯,১৮০), কার্যকর ১ ডিসেম্বর ২০২৬। পূর্ণাঙ্গ এসআরও গেজেটের ভাতা বিভাজন কারখানাভেদে ভিন্ন হতে পারে—তাই আপনার পে-স্লিপ অনুযায়ী মূল বেতন ও মোট বেতন সম্পাদনা করতে পারবেন।',
    revision_history_en: [
      'Dec 20, 2023: Ministry Gazette fixed 4 grades with ৳12,500 minimum floor.',
      'Nov 25, 2026: Minimum Wage Board raised entry floor 36% to ৳17,000 (Grades 1–4: ৳21,500 / ৳20,000 / ৳19,200 / ৳17,000) effective Dec 1, 2026.',
    ],
    revision_history_bn: [
      '২০ ডিসেম্বর ২০২৩: শ্রম মন্ত্রণালয়ের গেজেটে ৪ গ্রেডে সর্বনিম্ন ৳১২,৫০০ নির্ধারণ।',
      '২৫ নভেম্বর ২০২৬: মজুরি বোর্ড ৩৬% বাড়িয়ে সর্বনিম্ন ৳১৭,০০০ (গ্রেড ১–৪: ৳২১,৫০০ / ৳২০,০০০ / ৳১৯,২০০ / ৳১৭,০০০) ঘোষণা করে, যা ১ ডিসেম্বর ২০২৬ থেকে কার্যকর।',
    ],
  },
  'rmg-2023': {
    id: 'rmg-2023',
    year: 2023,
    label_en: '2023 RMG Gazette (৳12,500 Floor)',
    label_bn: '২০২৩ গেজেট (সর্বনিম্ন ৳১২,৫০০)',
    source_en: 'Ministry of Labour & Employment SRO Gazette (Dec 20, 2023)',
    source_bn: 'শ্রম ও কর্মসংস্থান মন্ত্রণালয় এসআরও গেজেট (২০ ডিসেম্বর ২০২৩)',
    published_date: '2023-12-20',
    effective_date: '2023-12-01',
    verification_status: 'gazetted_verified',
    verification_note_en:
      'Official published SRO Gazette rates (Basic, 50% House Rent, ৳750 Medical, ৳450 Transport, ৳1,250 Food). Kept for historical pay slip verification and comparison.',
    verification_note_bn:
      'সরকারি এসআরও গেজেটে প্রকাশিত পূর্ণাঙ্গ হার (মূল বেতন, ৫০% বাড়ি ভাড়া, চিকিৎসা ৳৭৫০, যাতায়াত ৳৪৫০, খাদ্য ৳১,২৫০)। পূর্বের মাসের পে-স্লিপ ও তুলনার জন্য সংরক্ষিত।',
    revision_history_en: [
      'Dec 20, 2023: Official SRO Gazette published consolidating legacy Grades 5–7 into Grade 4 (৳12,500).',
    ],
    revision_history_bn: [
      '২০ ডিসেম্বর ২০২৩: পূর্বের ৫–৭ গ্রেড একীভূত করে গ্রেড ৪ (৳১২,৫০০) সহ সরকারি গেজেট প্রকাশ।',
    ],
  },
};

export const CUSTOM_GRADE_PREFIX = 'custom:';

export function isCustomGradeId(gradeId: string | null | undefined): boolean {
  return typeof gradeId === 'string' && gradeId.startsWith(CUSTOM_GRADE_PREFIX);
}

export function extractCustomGradeName(gradeId: string | null | undefined): string {
  if (!isCustomGradeId(gradeId) || !gradeId) return '';
  return gradeId.slice(CUSTOM_GRADE_PREFIX.length).trim();
}

export function createCustomGradeId(name: string): string {
  return `${CUSTOM_GRADE_PREFIX}${name.trim()}`;
}

export function buildCustomWageGrade(
  gradeId: string,
  baseSalary: number,
  customOtRate?: number | null
): WageGrade {
  const label = extractCustomGradeName(gradeId) || 'Custom Grade';
  const gross = Number.isFinite(baseSalary) && baseSalary > 0 ? Math.round(baseSalary * 100) / 100 : 17000;
  const rawBasic = Math.round(gross * 0.54);
  const basic_wage = Math.min(gross, Math.max(1, rawBasic));
  const rawHouseRent = Math.round(basic_wage * 0.5);
  const house_rent = Math.min(Math.max(0, gross - basic_wage), rawHouseRent);
  const remaining = Math.max(0, gross - basic_wage - house_rent);
  const medical = Math.min(900, Math.round(remaining * 0.28));
  const conveyance = Math.min(600, Math.round(remaining * 0.18));
  const food = Math.max(0, Math.round((gross - basic_wage - house_rent - medical - conveyance) * 100) / 100);
  const computedOt =
    typeof customOtRate === 'number' && Number.isFinite(customOtRate) && customOtRate > 0
      ? Math.round(customOtRate * 100) / 100
      : Math.round(((basic_wage / 208) * 2) * 100) / 100;

  return {
    id: gradeId,
    grade_name: label,
    grade_name_bn: label,
    basic_wage,
    house_rent,
    medical,
    conveyance,
    food,
    default_ot_rate: computedOt,
  };
}

export function getGradesForSchedule(scheduleId?: WageScheduleId): WageGrade[] {
  return scheduleId === 'rmg-2023' ? OFFICIAL_2023_GRADES : RMG_2026_GRADES;
}

export function resolveGradeFromSchedule(
  gradeId: string | null | undefined,
  baseSalary: number,
  scheduleId?: WageScheduleId,
  customOtRate?: number | null
): WageGrade {
  const scheduleGrades = getGradesForSchedule(scheduleId);
  if (isCustomGradeId(gradeId) && gradeId) {
    return buildCustomWageGrade(gradeId, baseSalary, customOtRate);
  }
  return (
    scheduleGrades.find((g) => g.id === gradeId) ??
    scheduleGrades[scheduleGrades.length - 1] ??
    RMG_2026_GRADES[3]
  );
}

export const INITIAL_COMPANIES: Company[] = [
  {
    id: 'comp-1',
    name: 'Desh Knitwear & Apparels Ltd.',
    branches: ['Gazipur Unit-1', 'Ashulia Unit-2', 'Savar EPZ'],
    min_wage_grade: 'Grade 4',
  },
  {
    id: 'comp-2',
    name: 'Padma Denim & Garments Ltd.',
    branches: ['Chattogram CEPZ', 'Narayanganj BSCIC'],
    min_wage_grade: 'Grade 4',
  },
  {
    id: 'comp-3',
    name: 'Jamuna Green Textile Mills',
    branches: ['Bhaluka Mymensingh', 'Tongi Industrial Area'],
    min_wage_grade: 'Grade 3',
  },
];

export const OFFICIAL_HELPLINES: Helpline[] = [
  {
    id: 'hl-1',
    title: 'DIFE Labor Inspection & Wage Helpline',
    title_bn: 'কলকারখানা ও প্রতিষ্ঠান পরিদর্শন অধিদপ্তর (মজুরি হেল্পলাইন)',
    number: '16357',
    category: 'wage_dispute',
  },
  {
    id: 'hl-2',
    title: 'Industrial Police Control Room',
    title_bn: 'শিল্পাঞ্চল পুলিশ (Industrial Police)',
    number: '01320182000',
    category: 'safety',
  },
  {
    id: 'hl-3',
    title: 'Women & Children Repression Prevention',
    title_bn: 'নারী ও শিশু নির্যাতন প্রতিরোধ হেল্পলাইন',
    number: '109',
    category: 'safety',
  },
  {
    id: 'hl-4',
    title: 'Bangladesh National Emergency Service',
    title_bn: 'জাতীয় জরুরি সেবা',
    number: '999',
    category: 'emergency',
  },
  {
    id: 'hl-5',
    title: 'National Legal Aid Helpline',
    title_bn: 'জাতীয় আইনগত সহায়তা হেল্পলাইন',
    number: '16430',
    category: 'legal_aid',
  },
  {
    id: 'hl-6',
    title: 'BLAST Worker Legal Aid Cell',
    title_bn: 'ব্লাস্ট শ্রমিক আইনি সহায়তা সেল',
    number: '01715220220',
    category: 'legal_aid',
  },
];

export const INITIAL_ADS: AdPlacement[] = [
  {
    id: 'ad-1',
    title: 'bKash Worker Salary Protection & Savings',
    description: 'Zero-fee cash-out tips and monthly DPS savings guide for RMG workers.',
    image_url: '',
    target_url: '/info',
    placement: 'dashboard',
    is_active: true,
  },
];

export function createInitialSeedData(
  monthYear: string,
  todayIso?: string
): {
  profile: WorkerProfile;
  attendance: AttendanceRecord[];
  overtime: OvertimeRecord[];
  leaves: LeaveRequest[];
  paySlips: PaySlip[];
} {
  const d = (day: number) => `${monthYear}-${String(day).padStart(2, '0')}`;
  const [yr, mo] = monthYear.split('-').map(Number);
  const prevDt = new Date(Date.UTC(yr, mo - 2, 1));
  const prevMonthYear = `${prevDt.getUTCFullYear()}-${String(prevDt.getUTCMonth() + 1).padStart(2, '0')}`;
  const p = (day: number) => `${prevMonthYear}-${String(day).padStart(2, '0')}`;

  // Clamp sample current-month days so demo data never creates fake future entries
  const parsedTodayDay =
    todayIso && todayIso.startsWith(`${monthYear}-`)
      ? Number(todayIso.slice(8, 10))
      : 10;
  const maxCurrentDay = Number.isFinite(parsedTodayDay) && parsedTodayDay >= 1
    ? Math.min(28, parsedTodayDay)
    : 10;

  const candidateDays: Array<{
    day: number;
    status: AttendanceRecord['status'];
    note: string;
    isHolidayAdjustment: boolean;
    otHours: number;
    snackBill: boolean;
    nightBill: boolean;
    otAmount: number;
  }> = [
    {
      day: 1,
      status: 'present',
      note: 'Line 3 Sewing',
      isHolidayAdjustment: false,
      otHours: 2,
      snackBill: true,
      nightBill: false,
      otAmount: 216.54,
    },
    {
      day: 2,
      status: 'present',
      note: 'Line 3 Sewing',
      isHolidayAdjustment: false,
      otHours: 3,
      snackBill: true,
      nightBill: false,
      otAmount: 304.81,
    },
    {
      day: 3,
      status: 'present',
      note: 'Shipment Prep',
      isHolidayAdjustment: false,
      otHours: 2.5,
      snackBill: true,
      nightBill: false,
      otAmount: 260.68,
    },
    {
      day: 4,
      status: 'friday_duty',
      note: 'Urgent Export Order',
      isHolidayAdjustment: false,
      otHours: 4,
      snackBill: true,
      nightBill: false,
      otAmount: 393.08,
    },
    {
      day: 5,
      status: 'present',
      note: 'Line 3 Sewing',
      isHolidayAdjustment: false,
      otHours: 5,
      snackBill: true,
      nightBill: false,
      otAmount: 481.35,
    },
    {
      day: 7,
      status: 'present',
      note: 'Line 3 Sewing',
      isHolidayAdjustment: false,
      otHours: 2,
      snackBill: false,
      nightBill: false,
      otAmount: 176.54,
    },
    {
      day: 8,
      status: 'present',
      note: 'Quality Inspection',
      isHolidayAdjustment: false,
      otHours: 7,
      snackBill: true,
      nightBill: true,
      otAmount: 757.89,
    },
    {
      day: 9,
      status: 'present',
      note: 'Line 3 Sewing',
      isHolidayAdjustment: false,
      otHours: 0,
      snackBill: false,
      nightBill: false,
      otAmount: 0,
    },
    {
      day: 10,
      status: 'present',
      note: 'Buyer Audit Prep',
      isHolidayAdjustment: false,
      otHours: 2,
      snackBill: false,
      nightBill: false,
      otAmount: 176.54,
    },
  ];

  // Include 1st day up to yesterday when mid-month (or day 1 if today is the 1st)
  const activeCurrentDays = candidateDays.filter((item) =>
    maxCurrentDay === 1 ? item.day === 1 : item.day < maxCurrentDay
  );

  const currentAttendance: AttendanceRecord[] = activeCurrentDays.map((item, idx) => ({
    id: `att-demo-${idx + 1}`,
    user_id: 'worker-local-01',
    date: d(item.day),
    status: item.status,
    note: item.note,
    is_holiday_adjustment: item.isHolidayAdjustment,
  }));

  const currentOvertime: OvertimeRecord[] = activeCurrentDays
    .filter((item) => item.otHours > 0 || item.snackBill || item.nightBill)
    .map((item, idx) => ({
      id: `ot-demo-${idx + 1}`,
      user_id: 'worker-local-01',
      date: d(item.day),
      hours: item.otHours,
      snack_bill: item.snackBill,
      night_bill: item.nightBill,
      calculated_amount: item.otAmount,
      hourly_ot_rate: 88.27,
      allowance_pay: (item.snackBill ? 40 : 0) + (item.nightBill ? 100 : 0),
      calculated_amount_includes_allowances: true,
    }));

  // Sample previous-month records so History accordion & Reports have coherent prior-month data
  const prevAttendance: AttendanceRecord[] = [
    { id: 'att-demo-prev-1', user_id: 'worker-local-01', date: p(24), status: 'present', note: 'Line 3 Sewing', is_holiday_adjustment: false },
    { id: 'att-demo-prev-2', user_id: 'worker-local-01', date: p(25), status: 'present', note: 'Line 3 Sewing', is_holiday_adjustment: false },
  ];
  const prevOvertime: OvertimeRecord[] = [
    {
      id: 'ot-demo-prev-1',
      user_id: 'worker-local-01',
      date: p(24),
      hours: 3,
      snack_bill: true,
      night_bill: false,
      calculated_amount: 304.81,
      hourly_ot_rate: 88.27,
      allowance_pay: 40,
      calculated_amount_includes_allowances: true,
    },
    {
      id: 'ot-demo-prev-2',
      user_id: 'worker-local-01',
      date: p(25),
      hours: 2,
      snack_bill: false,
      night_bill: false,
      calculated_amount: 176.54,
      hourly_ot_rate: 88.27,
      allowance_pay: 0,
      calculated_amount_includes_allowances: true,
    },
  ];

  const leaveDay = maxCurrentDay > 1 ? Math.min(maxCurrentDay - 1, 6) : 1;

  return {
    profile: {
      id: 'worker-local-01',
      full_name: 'রহিমা আক্তার / Rahima Akter',
      company_id: 'comp-1',
      branch: 'Gazipur Unit-1',
      worker_id: 'DKL-2024-4082',
      join_date: '2024-02-01',
      wage_schedule_id: 'rmg-2026',
      grade_id: 'grade-4',
      designation: 'general-helper',
      gender: 'female',
      blood_group: 'O+',
      base_salary: 17000,
      custom_ot_rate: null,
      dearness_allowance: 0,
      snack_bill_rate: 40,
      night_bill_rate: 100,
      attendance_bonus: 300,
      target_bonus: 250,
      festival_bonus: 9180,
      emergency_contact_name: 'করিম মিয়া / Karim Mia',
      emergency_contact_phone: '01711-004521',
    },
    attendance: [...currentAttendance, ...prevAttendance],
    overtime: [...currentOvertime, ...prevOvertime],
    leaves: [
      {
        id: 'lv-demo-1',
        user_id: 'worker-local-01',
        leave_type: 'casual',
        start_date: maxCurrentDay === 1 ? p(18) : d(leaveDay),
        end_date: maxCurrentDay === 1 ? p(18) : d(leaveDay),
        status: 'approved',
        reason: 'Family medical checkup',
      },
    ],
    paySlips: [
      {
        id: 'ps-seed-prev',
        user_id: 'worker-local-01',
        month_year: prevMonthYear,
        basic_salary: 17000,
        ot_amount: 1941.94,
        allowances: 360,
        festival_bonus: 0,
        attendance_bonus: 300,
        target_bonus: 250,
        advance_deduction: 500,
        other_deduction: 0,
        deductions: 500,
        net_salary: 19351.94,
        ot_hours: 22,
        present_days: 26,
        absent_days: 0,
        company_name: 'Desh Knitwear & Apparels Ltd.',
        worker_name: 'রহিমা আক্তার / Rahima Akter',
        worker_id: 'DKL-2024-4082',
        grade_name: 'Grade 4 — General Helper (2026 Minimum Floor)',
        designation: 'General Helper',
        join_date: '2024-02-01',
        locked: true,
        generated_at: `${prevMonthYear}-28T18:00:00.000Z`,
      },
    ],
  };
}

