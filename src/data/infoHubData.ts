export interface LaborLawItem {
  id: string;
  sectionTag_en: string;
  sectionTag_bn: string;
  title_en: string;
  title_bn: string;
  summary_en: string;
  summary_bn: string;
  details_en: string[];
  details_bn: string[];
  keywords: string[];
}

export interface WageBoardRow {
  gradeNumber: number;
  gradeLabel_en: string;
  gradeLabel_bn: string;
  roleSummary_en: string;
  roleSummary_bn: string;
  basic: number;
  houseRent: number;
  medical: number;
  transport: number;
  food: number;
  totalGross: number;
  isMinimumFloor?: boolean;
  isEstimatedSplit?: boolean;
}

export const LABOR_LAWS: LaborLawItem[] = [
  {
    id: 'working-hours-ot',
    sectionTag_en: 'Sec. 100, 102, 108 & Rule 102',
    sectionTag_bn: 'ধারা ১০০, ১০২, ১০৮ ও বিধি ১০২',
    title_en: 'Working Hours, Overtime & Policy Bills',
    title_bn: 'কর্মঘণ্টা, ওভারটাইম (২০৮ ঘণ্টা) ও টিফিন/নাইট বিল',
    summary_en: '8 regular hours/day (48 hrs/week), max 2 hrs OT/day at 2× ordinary rate (208-hr divisor).',
    summary_bn: 'দৈনিক ৮ ঘণ্টা (সপ্তাহে ৪৮ ঘণ্টা) সাধারণ কাজ এবং প্রতিদিন সর্বোচ্চ ২ ঘণ্টা দ্বিগুণ হারে ওটি।',
    details_en: [
      'Regular duty is 8 hours per day (excluding rest/meal break) and 48 hours per week.',
      'Overtime cannot exceed 2 hours per day (total 10 hours/day, max 60 hours/week; yearly average max 56 hours/week).',
      'Under Bangladesh Labour Act Sec. 108 & Labour Rules 2015 Rule 102, hourly OT pay is 2 × ((Basic Wage + dearness/ad-hoc pay, if any) ÷ 208).',
      'Tiffin/Snack Bill and Night Bill are factory-policy / employer-specific allowances (not universal statutory amounts) — customize your factory rates in Profile Edit.',
    ],
    details_bn: [
      'নিয়মিত ডিউটি প্রতিদিন ৮ ঘণ্টা (খাবার ও বিশ্রামের বিরতি বাদে) এবং সপ্তাহে ৪৮ ঘণ্টা।',
      'দৈনিক ওভারটাইম সর্বোচ্চ ২ ঘণ্টা (সর্বোচ্চ ১০ ঘণ্টা/দিন, সপ্তাহে ৬০ ঘণ্টা ও বাৎসরিক গড় ৫৬ ঘণ্টা)।',
      'বাংলাদেশ শ্রম আইন ধারা ১০৮ ও শ্রম বিধিমালা ২০১৫-এর বিধি ১০২ অনুযায়ী ওটি রেট: ২ × ((মূল মজুরি + মহার্ঘ/অ্যাডহক ভাতা যদি থাকে) ÷ ২০৮)।',
      'নাস্তা/টিফিন বিল ও নাইট বিল কারখানার নিজস্ব নীতিমালাভিত্তিক ভাতা (সর্বজনীন সরকারি বাধ্যবাধকতা নয়)—প্রোফাইল থেকে আপনার কারখানার হার সেট করতে পারেন।',
    ],
    keywords: ['overtime', 'ot', '8 hours', '48 hours', '208', 'rule 102', 'sec 108', 'snack', 'night', 'ওভারটাইম', 'কর্মঘণ্টা', '২০৮', 'টিফিন'],
  },
  {
    id: 'maternity-leave',
    sectionTag_en: 'Sec. 45–50 · 2026 Amendment',
    sectionTag_bn: 'ধারা ৪৫–৫০ · ২০২৬ সংশোধনী',
    title_en: 'Maternity Leave (120 Days Paid)',
    title_bn: 'মাতৃত্বকালীন ছুটি (১২০ দিন সবেতন)',
    summary_en: '120 days total paid maternity leave: 60 days before and 60 days after childbirth (Act No. 43 of 2026).',
    summary_bn: 'সন্তান জন্মের আগে ৬০ দিন এবং পরে ৬০ দিন — মোট ১২০ দিন পূর্ণ বেতনসহ ছুটি (২০২৬ সনের ৪৩ নং আইন)।',
    details_en: [
      'Under Bangladesh Labour (Amendment) Act, 2026 (Act No. 43 of 2026, effective 10 April 2026), female workers with at least 6 months of continuous service receive 120 days (60 pre-natal + 60 post-natal) of full-pay maternity leave.',
      'Pre-amendment records remain eligible for the legacy 112-day (16-week) rule for historical periods.',
      'Factories cannot terminate or assign heavy/hazardous tasks during the protected maternity period.',
      'Benefits are paid based on average daily wages earned during the preceding 3 months.',
    ],
    details_bn: [
      'বাংলাদেশ শ্রম (সংশোধন) আইন, ২০২৬ (২০২৬ সনের ৪৩ নং আইন, ১০ এপ্রিল ২০২৬ থেকে কার্যকর) অনুযায়ী কমপক্ষে ৬ মাস নিরবচ্ছিন্ন চাকরির পর নারী শ্রমিকরা পূর্ণ বেতনসহ ১২০ দিন (প্রসবের আগে ৬০ দিন + পরে ৬০ দিন) মাতৃত্বকালীন ছুটি পান।',
      'সংশোধন-পূর্ব সময়ের জন্য পুরোনো ১১২ দিন (১৬ সপ্তাহ)-এর নিয়ম প্রযোজ্য থাকে।',
      'এই সময়ে শ্রমিককে ছাঁটাই করা বা ঝুঁকিপূর্ণ ভারী কাজে নিয়োগ দেওয়া আইনত নিষিদ্ধ।',
      'পূর্ববর্তী ৩ মাসের গড় দৈনিক মজুরির ভিত্তিতে পূর্ণ প্রসূতি কল্যাণ ভাতা পরিশোধ করতে হয়।',
    ],
    keywords: ['maternity', '120 days', '60+60', '16 weeks', '112 days', 'pregnancy', 'women', 'মাতৃত্বকালীন', '১২০ দিন', '১৬ সপ্তাহ', '১১২ দিন'],
  },
  {
    id: 'annual-leave',
    sectionTag_en: 'Sec. 117 & 119 · BLA',
    sectionTag_bn: 'ধারা ১১৭ ও ১১৯ · শ্রম আইন',
    title_en: 'Annual Leave (Earned Leave)',
    title_bn: 'বাৎসরিক অর্জিত ছুটি (Earned Leave)',
    summary_en: 'Adult workers earn 1 paid day per 18 workdays (factory/commercial/shop/road transport), 1:22 (tea), or 1:11 (newspaper). Adolescent rate (Sec. 117(2)) is 1:14/1:15 factory, 1:14 commercial/shop, 1:18 tea. Ordinary cap: 40d (factory/road transport) or 60d (tea/shop/commercial).',
    summary_bn: 'প্রাপ্তবয়স্ক শ্রমিকরা প্রতি ১৮ কর্মদিবসে ১ দিন (কারখানা/বাণিজ্যিক/দোকান/পরিবহন), চা-বাগানে ১:২২ ও সংবাদপত্রে ১:১১ হারে অর্জিত ছুটি পান। কিশোর শ্রমিক (ধারা ১১৭(২)): কারখানা ১:১৪/১:১৫, দোকান/বাণিজ্যিক ১:১৪, চা-বাগান ১:১৮। সাধারণ সীমা: ৪০ দিন (কারখানা/পরিবহন) বা ৬০ দিন (চা-বাগান/দোকান/বাণিজ্যিক)।',
    details_en: [
      'Adult workers (BLA Sec. 117(1)): After 1 full year of continuous service, earn 1 paid day per 18 workdays in factories, commercial/industrial establishments, shops, and road transport (1 per 22 in tea plantations; 1 per 11 in newspaper establishments).',
      'Adolescent workers (BLA Sec. 117(2)): 1 per 14 workdays in commercial/industrial establishments & shops, 1 per 18 in tea plantations, and 1 per 14 (2026 amendment refs; BLA 2006 text cites 1:15) in factories — selectable separately in Leave Policy Settings.',
      'Ordinary accumulation cap (Sec. 117(5) adult): 40 days for factories/road transport and 60 days for tea/shop/commercial/industrial establishments. Adolescent caps (Sec. 117(6)): 60 days (factory/tea) and 80 days (commercial/shop). Newspaper/custom caps are configurable.',
      'Refused leave (Sec. 117(7)) is preserved separately beyond the ordinary cap and does not disappear. Encashment upon separation follows Sec. 119 (average full-time wages excluding OT & bonus).',
      'Leave salary must be paid in advance if 4 or more consecutive days of earned leave are approved.',
    ],
    details_bn: [
      'প্রাপ্তবয়স্ক শ্রমিক (ধারা ১১৭(১)): ১ বছর নিরবচ্ছিন্ন চাকরির পর কারখানা, বাণিজ্যিক/শিল্প প্রতিষ্ঠান, দোকান ও সড়ক পরিবহনে প্রতি ১৮ কর্মদিবসে ১ দিন (চা-বাগানে ২২ দিনে ও সংবাদপত্রে ১১ দিনে ১ দিন) সবেতন অর্জিত ছুটি প্রাপ্য।',
      'কিশোর শ্রমিক (ধারা ১১৭(২)): দোকান ও বাণিজ্যিক/শিল্প প্রতিষ্ঠানে ১৪ দিনে, চা-বাগানে ১৮ দিনে এবং কারখানায় ১৪ দিনে (মূল ২০০৬ আইনে ১৫ দিন; ২০২৬ রেফারেন্সে ১৪ দিন) ১ দিন — নীতি সেটিংস থেকে আলাদাভাবে নির্বাচনযোগ্য।',
      'সাধারণ জমা সীমা (ধারা ১১৭(৫) প্রাপ্তবয়স্ক): কারখানা ও পরিবহনে ৪০ দিন এবং চা-বাগান/দোকান/বাণিজ্যিক/শিল্প প্রতিষ্ঠানে ৬০ দিন। কিশোর সীমা (ধারা ১১৭(৬)): কারখানা/চা-বাগানে ৬০ দিন ও দোকান/বাণিজ্যিকে ৮০ দিন। সংবাদপত্র/কাস্টম সীমা পরিবর্তনযোগ্য।',
      'মালিক কর্তৃক না-মঞ্জুরকৃত ছুটি (ধারা ১১৭(৭)) সাধারণ সীমার বাইরেও সংরক্ষিত থাকে। বিদায়কালে ধারা ১১৯ অনুযায়ী ওটি ও বোনাস বাদে পূর্ণ বেতনে নগদায়ন প্রাপ্য।',
      'টানা ৪ দিন বা তার বেশি অর্জিত ছুটি মঞ্জুর হলে ছুটির বেতন অগ্রিম পরিশোধ করতে হয়।',
    ],
    keywords: ['annual', 'earned', '18 days', '14 days', '15 days', '22 days', '11 days', '40 days', '60 days', '80 days', 'adolescent', 'adult', 'leave', 'encash', 'বাৎসরিক', 'অর্জিত ছুটি', '১৮ দিন', '১৪ দিন', '১৫ দিন', '৪০ দিন', '৬০ দিন', 'কিশোর', 'প্রাপ্তবয়স্ক'],
  },
  {
    id: 'final-settlement-gratuity',
    sectionTag_en: 'Sec. 2(10), 20, 26, 27(4), 30 & 123 · 2026',
    sectionTag_bn: 'ধারা ২(১০), ২০, ২৬, ২৭(৪), ৩০ ও ১২৩ · ২০২৬',
    title_en: 'Final Settlement, Gratuity & Exit Benefits',
    title_bn: 'চূড়ান্ত পাওনা, গ্র্যাচুইটি ও সার্ভিস বেনিফিট',
    summary_en: '1+ yr resignation pays 7/15/30d/yr; retrenchment/termination pays 30d/yr; gratuity pays 30d (<10y) or 45d (10+y) on Basic+DA. Post-separation wages & full settlement due in 30 working days (Sec. 30 & 123(2)); regular monthly wages in 7 working days (Sec. 123(1)).',
    summary_bn: '১+ বছরে পদত্যাগে ৭/১৫/৩০ দিন, ছাঁটাই-অবসানে ৩০ দিন এবং গ্র্যাচুইটি নীতিতে ৩০ (<১০ বছর) ও ৪৫ দিন (১০+ বছর)। চাকরি অবসানে বকেয়া মজুরি ও চূড়ান্ত পাওনা ৩০ কর্মদিবসে (ধারা ৩০ ও ১২৩(২)); নিয়মিত মাসিক মজুরি ৭ কর্মদিবসে (ধারা ১২৩(১))।',
    details_en: [
      'Under amended Sec. 27(4), permanent workers resigning after 1+ year receive 7 days’ Basic+DA/yr (1–3 yrs), 15 days/yr (>3 to <10 yrs), or 30 days/yr (10+ yrs).',
      'Retrenchment (Sec. 20), Employer Termination (Sec. 26), and Retirement (Sec. 28) pay 30 days’ Basic+DA/yr after 1+ year, plus statutory notice pay if required advance notice is not served.',
      'Under Sec. 2(10), factory gratuity provides at least 30 days’ Basic+DA/yr under 10 years and steps up to 45 days’ Basic+DA/yr at 10+ completed years.',
      'Under Sec. 123(1), regular monthly wages must be paid within 7 working days of the wage period. Under Sec. 30 and Sec. 123(2), all post-separation wages and final settlement dues must be cleared within 30 working days of separation.',
    ],
    details_bn: [
      'সংশোধিত ধারা ২৭(৪) অনুযায়ী ১+ বছর স্থায়ী চাকরির পর পদত্যাগে ১–৩ বছরে ৭ দিন, ৩ বছরের বেশি–১০ বছরের কমে ১৫ দিন এবং ১০+ বছরে ৩০ দিন/বছর (মূল বেসিক + মহার্ঘ ভাতা) প্রাপ্য।',
      'ছাঁটাই (ধারা ২০), মালিক কর্তৃক অবসান (ধারা ২৬) ও অবসরে (ধারা ২৮) ১+ বছর পর থেকেই প্রতি বছর ৩০ দিনের মূল বেসিক+মহার্ঘ ভাতা ও নোটিশ ঘাটতিতে নোটিশ পে প্রাপ্য।',
      'ধারা ২(১০) অনুযায়ী গ্র্যাচুইটি থাকলে ১০ বছরের কমে প্রতি বছর ৩০ দিন এবং ১০+ বছর পূর্ণ হলে ৪৫ দিনের মূল বেসিক+মহার্ঘ ভাতা হারে গ্র্যাচুইটি প্রাপ্য।',
      'ধারা ১২৩(১) অনুযায়ী নিয়মিত মাসিক মজুরি পরবর্তী ৭ কর্মদিবসে এবং ধারা ৩০ ও ধারা ১২৩(২) অনুযায়ী চাকরি অবসানের পর সকল বকেয়া মজুরি ও চূড়ান্ত পাওনা ৩০ কর্মদিবসের মধ্যে পরিশোধ বাধ্যতামূলক।',
    ],
    keywords: ['settlement', 'gratuity', 'resignation', 'retrenchment', 'termination', 'severance', '30 working days', '7 working days', 'sec 30', 'sec 123', '45 days', 'চূড়ান্ত পাওনা', 'গ্র্যাচুইটি', 'পদত্যাগ', 'ছাঁটাই', '৩০ কর্মদিবস', 'ধারা ৩০', 'ধারা ১২৩'],
  },
  {
    id: 'festival-holidays',
    sectionTag_en: 'Sec. 118(1) · 2026 Amendment',
    sectionTag_bn: 'ধারা ১১৮(১) · ২০২৬ সংশোধনী',
    title_en: 'Festival Holidays (13 Paid Days/Year)',
    title_bn: 'উৎসব ছুটি (বছরে ১৩ দিন সবেতন)',
    summary_en: '13 days of paid festival holidays/year under the 2026 Labour (Amendment) Act. Work on a holiday pays double + 1 day off.',
    summary_bn: '২০২৬ শ্রম (সংশোধন) আইন অনুযায়ী বছরে ১৩ দিন সবেতন উৎসব ছুটি। ছুটিতে কাজ করলে ১ দিন বিকল্প ছুটি ও ২ দিনের মজুরি।',
    details_en: [
      'Under Section 118(1) as amended by the Bangladesh Labour (Amendment) Act, 2026 (Act No. 43 of 2026), statutory paid festival holidays increased from 11 to 13 days per calendar year.',
      'If factory urgency requires work on a festival holiday, you are legally entitled to 1 compensatory paid off-day plus 2 days of substitute wages.',
      'Festival bonuses (Eid bonus) must be paid prior to the festival.',
    ],
    details_bn: [
      'বাংলাদেশ শ্রম (সংশোধন) আইন, ২০২৬ (২০২৬ সালের ৪৩ নং আইন) এর ধারা ১১৮(১) অনুযায়ী বার্ষিক সবেতন উৎসব ছুটি ১১ দিন থেকে বাড়িয়ে ১৩ দিন করা হয়েছে।',
      'জরুরি শিপমেন্টের কারণে উৎসব ছুটিতে কাজ করলে ১ দিন সবেতন বিকল্প ছুটি এবং ২ দিনের সমপরিমাণ মজুরি প্রাপ্য।',
      'উৎসব শুরুর আগেই ঈদ/উৎসব বোনাস পরিশোধ করতে হয়।',
    ],
    keywords: ['festival', '13 days', '11 days', '2026', 'eid', 'holiday', 'compensatory', 'উৎসব', '১৩ দিন', '১১ দিন', 'ঈদ'],
  },
  {
    id: 'sick-casual-leave',
    sectionTag_en: 'Sec. 115 & 116',
    sectionTag_bn: 'ধারা ১১৫ ও ১১৬',
    title_en: 'Sick Leave (14 Days) & Casual Leave (10 Days)',
    title_bn: 'অসুস্থতা ছুটি (১৪ দিন) ও নৈমিত্তিক ছুটি (১০ দিন)',
    summary_en: '14 days paid Sick Leave and 10 days paid Casual Leave in every calendar year.',
    summary_bn: 'প্রতি বছর পূর্ণ বেতনে ১৪ দিন অসুস্থতাজনিত ছুটি এবং ১০ দিন নৈমিত্তিক ছুটি প্রাপ্য।',
    details_en: [
      'Sick Leave: 14 days per year on full wages (requires a registered doctor or factory medical officer certificate).',
      'Casual Leave: 10 days per year on full wages for urgent personal or family needs.',
      'Neither sick leave nor casual leave carries over into the next calendar year, so use them when needed.',
    ],
    details_bn: [
      'অসুস্থতা ছুটি: প্রতি বছর পূর্ণ বেতনে ১৪ দিন (রেজিস্টার্ড ডাক্তার বা ফ্যাক্টরি মেডিকেল অফিসারের সনদ প্রযোজ্য)।',
      'নৈমিত্তিক (Casual) ছুটি: জরুরি ব্যক্তিগত বা পারিবারিক প্রয়োজনে বছরে পূর্ণ বেতনে ১০ দিন।',
      'অসুস্থতা ও নৈমিত্তিক ছুটি পরবর্তী বছরে যোগ হয় না, তাই প্রয়োজনের সময় আবেদন করুন।',
    ],
    keywords: ['sick', 'casual', '14 days', '10 days', 'medical', 'অসুস্থতা', 'নৈমিত্তিক'],
  },
  {
    id: 'wage-payment-deadline',
    sectionTag_en: 'Sec. 123 & 125',
    sectionTag_bn: 'ধারা ১২৩ ও ১২৫',
    title_en: 'Monthly Wage Deadline & Payslip Rights',
    title_bn: 'বেতন পরিশোধের সময়সীমা ও পে-স্লিপ অধিকার',
    summary_en: 'Wages and overtime must be paid within 7 working days after the month ends.',
    summary_bn: 'মাস শেষ হওয়ার পরবর্তী ৭ কর্মদিবসের মধ্যে মাসিক বেতন ও ওভারটাইম পরিশোধ করা বাধ্যতামূলক।',
    details_en: [
      'Factories must pay full monthly salary and overtime within 7 working days of the next month.',
      'Workers have the right to receive a clear wage slip showing basic salary, OT hours, allowances, and deductions.',
      'Illegal salary deductions or withholding earned wages can be reported toll-free to DIFE at 16357.',
    ],
    details_bn: [
      'মাস শেষ হওয়ার ৭ কর্মদিবসের মধ্যে মূল বেতন, ভাতা ও ওভারটাইম একসাথে পরিশোধ করতে হবে।',
      'প্রতিটি শ্রমিকের মূল বেতন, ওটি ঘণ্টা ও কর্তনের স্পষ্ট হিসাবসহ পে-স্লিপ পাওয়ার অধিকার রয়েছে।',
      'বেতন আটকে রাখলে বা অন্যায্যভাবে কাটলে ১৬৩৫৭ নম্বরে কল করে বিনামূল্যে অভিযোগ করা যায়।',
    ],
    keywords: ['salary', 'payday', '7 working days', 'deduction', 'payslip', 'বেতন', '৭ কর্মদিবস'],
  },
];

export const WAGE_BOARD_2026_GRADES: WageBoardRow[] = [
  {
    gradeNumber: 1,
    gradeLabel_en: 'Grade 1',
    gradeLabel_bn: 'গ্রেড ১',
    roleSummary_en: 'Senior Operator / Master',
    roleSummary_bn: 'সিনিয়র অপারেটর / মাস্টার',
    basic: 11900,
    houseRent: 5950,
    medical: 950,
    transport: 700,
    food: 2000,
    totalGross: 21500,
    isEstimatedSplit: true,
  },
  {
    gradeNumber: 2,
    gradeLabel_en: 'Grade 2',
    gradeLabel_bn: 'গ্রেড ২',
    roleSummary_en: 'Sewing / Knitting / QC Operator',
    roleSummary_bn: 'সুইং / নিটিং / কোয়ালিটি অপারেটর',
    basic: 11000,
    houseRent: 5500,
    medical: 950,
    transport: 650,
    food: 1900,
    totalGross: 20000,
    isEstimatedSplit: true,
  },
  {
    gradeNumber: 3,
    gradeLabel_en: 'Grade 3',
    gradeLabel_bn: 'গ্রেড ৩',
    roleSummary_en: 'Junior Operator / Ironman',
    roleSummary_bn: 'জুনিয়র অপারেটর / আয়রনম্যান',
    basic: 10500,
    houseRent: 5250,
    medical: 950,
    transport: 650,
    food: 1850,
    totalGross: 19200,
    isEstimatedSplit: true,
  },
  {
    gradeNumber: 4,
    gradeLabel_en: 'Grade 4',
    gradeLabel_bn: 'গ্রেড ৪',
    roleSummary_en: 'General Helper (2026 Minimum Floor)',
    roleSummary_bn: 'সাধারণ হেল্পার (২০২৬ ন্যূনতম মজুরি)',
    basic: 9180,
    houseRent: 4590,
    medical: 900,
    transport: 600,
    food: 1730,
    totalGross: 17000,
    isMinimumFloor: true,
    isEstimatedSplit: true,
  },
];

export const WAGE_BOARD_2023_GRADES: WageBoardRow[] = [
  {
    gradeNumber: 1,
    gradeLabel_en: 'Grade 1',
    gradeLabel_bn: 'গ্রেড ১',
    roleSummary_en: 'Senior Pattern Master / Quality Chief',
    roleSummary_bn: 'সিনিয়র প্যাটার্ন মাস্টার / কোয়ালিটি চিফ',
    basic: 8390,
    houseRent: 4195,
    medical: 750,
    transport: 450,
    food: 1250,
    totalGross: 15035,
  },
  {
    gradeNumber: 2,
    gradeLabel_en: 'Grade 2',
    gradeLabel_bn: 'গ্রেড ২',
    roleSummary_en: 'Senior Sewing / Cutting Operator',
    roleSummary_bn: 'সিনিয়র সুইং / কাটিং অপারেটর',
    basic: 7882,
    houseRent: 3941,
    medical: 750,
    transport: 450,
    food: 1250,
    totalGross: 14273,
  },
  {
    gradeNumber: 3,
    gradeLabel_en: 'Grade 3',
    gradeLabel_bn: 'গ্রেড ৩',
    roleSummary_en: 'Senior Machine Operator',
    roleSummary_bn: 'সিনিয়র মেশিন অপারেটর',
    basic: 7400,
    houseRent: 3700,
    medical: 750,
    transport: 450,
    food: 1250,
    totalGross: 13550,
  },
  {
    gradeNumber: 4,
    gradeLabel_en: 'Grade 4',
    gradeLabel_bn: 'গ্রেড ৪',
    roleSummary_en: 'General Sewing / Iron Operator',
    roleSummary_bn: 'সাধারণ সুইং / আয়রন অপারেটর',
    basic: 7050,
    houseRent: 3525,
    medical: 750,
    transport: 450,
    food: 1250,
    totalGross: 13025,
  },
  {
    gradeNumber: 5,
    gradeLabel_en: 'Grade 5',
    gradeLabel_bn: 'গ্রেড ৫',
    roleSummary_en: 'Junior Operator / Quality Checker',
    roleSummary_bn: 'জুনিয়র অপারেটর / কোয়ালিটি চেকার',
    basic: 6880,
    houseRent: 3440,
    medical: 750,
    transport: 450,
    food: 1250,
    totalGross: 12770,
  },
  {
    gradeNumber: 6,
    gradeLabel_en: 'Grade 6',
    gradeLabel_bn: 'গ্রেড ৬',
    roleSummary_en: 'Experienced Helper / Packer',
    roleSummary_bn: 'অভিজ্ঞ হেল্পার / প্যাকার',
    basic: 6760,
    houseRent: 3380,
    medical: 750,
    transport: 450,
    food: 1250,
    totalGross: 12590,
  },
  {
    gradeNumber: 7,
    gradeLabel_en: 'Grade 7',
    gradeLabel_bn: 'গ্রেড ৭',
    roleSummary_en: 'General Helper (2023 Minimum Floor)',
    roleSummary_bn: 'সাধারণ হেল্পার (২০২৩ ন্যূনতম মজুরি)',
    basic: 6700,
    houseRent: 3350,
    medical: 750,
    transport: 450,
    food: 1250,
    totalGross: 12500,
    isMinimumFloor: true,
  },
];
