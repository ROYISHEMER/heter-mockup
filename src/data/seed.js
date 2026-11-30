// Sample data for the Heter mockup. Everything here is fictional.
// All quantities are in kg unless a field name says otherwise.

export const DEMO_DATE = '2026-12-02'

export const campus = {
  id: 'CAMPUS-N',
  name: 'קמפוס צפון',
  permitNo: 'היתר רעלים 41-20877',
  permitValidUntil: '2027-08-31',
}

export const users = {
  researcher: {
    id: 'u-noa', name: 'ד״ר נועה ברק', role: 'חוקרת, מעבדה 214',
    // Permissions she already holds today in the ERP. Heter adds none.
    permissions: ['requisition.create', 'inventory.update'],
  },
  safety: {
    id: 'u-avi', name: 'אבי שגיא', role: 'אחראי רעלים, מחלקת הבטיחות',
    permissions: ['exception.approve', 'material.approve', 'sku.approve', 'inventory.verify'],
  },
}

export const lab = {
  id: 'L214',
  name: 'מעבדה 214 · כימיה אורגנית',
  building: 'בניין 7, קומה 2',
  manager: 'ד״ר יעל אורן',
  annualCountSubmitted: '2026-01-18',
  annualDeclarationSubmitted: '2026-01-18',
  authorizedMaterials: [
    'ethanol', 'acetone', 'methanol', 'acetonitrile', 'dcm', 'chloroform', 'formaldehyde37',
    'sodiumAzide',
  ],
  trainings: [
    { id: 'TR-CARC', name: 'עבודה עם חומרים מסרטנים', userId: 'u-noa', validUntil: '2027-03-15' },
  ],
}

// Poison groups: the campus permit ceiling is a hard limit set by the regulator.
// campusUsedKg counts inventory + open POs + pending requisitions across all labs,
// before the current requisition.
export const poisonGroups = {
  FL: {
    id: 'FL',
    name: 'נוזלים דליקים',
    campusPermitKg: 6000,
    campusUsedKg: 4312,
    annualLimitKg: 20000,
    annualYtdKg: 13450,
  },
  TOX: {
    id: 'TOX',
    name: 'חומרים רעילים',
    campusPermitKg: 1200,
    campusUsedKg: 1037.6,
    annualLimitKg: 3000,
    annualYtdKg: 2140,
  },
  AZ: {
    id: 'AZ',
    name: 'אזידים',
    campusPermitKg: 5,
    campusUsedKg: 4.75,
    annualLimitKg: 8,
    annualYtdKg: 3.2,
  },
}

// Who holds the azide group across the campus (sums to campusUsedKg).
export const campusHolders = {
  AZ: [
    { lab: 'מעבדה 118 · ביוכימיה', kg: 1.9 },
    { lab: 'מעבדה 305 · ביולוגיה מולקולרית', kg: 1.4 },
    { lab: 'מעבדה 402 · כימיה אנליטית', kg: 0.85 },
    { lab: 'מעבדה 127 · מיקרוביולוגיה', kg: 0.5 },
    { lab: 'מעבדה 214 · כימיה אורגנית', kg: 0.1 },
  ],
}

// Lab-level quota per poison group (internal allocation by the safety department).
export const labGroupQuotaKg = { FL: 150, TOX: 45, AZ: 1 }

// Materials: the substance, separate from its packaging.
// densityKgPerL is null for solids. countedFraction is the share of the mass that
// counts against the poison groups (solutions and mixtures count only in part).
export const materials = {
  ethanol: {
    id: 'ethanol', name: 'אתנול מוחלט', en: 'Ethanol absolute', cas: '64-17-5',
    densityKgPerL: 0.8, countedFraction: 1, groups: ['FL'],
    skus: [{ size: 2.5, unit: 'L', sku: 'CHM-10021-2500' }, { size: 0.5, unit: 'L', sku: 'CHM-10021-0500' }],
  },
  acetone: {
    id: 'acetone', name: 'אצטון', en: 'Acetone', cas: '67-64-1',
    densityKgPerL: 0.791, countedFraction: 1, groups: ['FL'],
    skus: [{ size: 2.5, unit: 'L', sku: 'CHM-10007-2500' }],
  },
  methanol: {
    id: 'methanol', name: 'מתנול', en: 'Methanol', cas: '67-56-1',
    densityKgPerL: 0.792, countedFraction: 1, groups: ['FL', 'TOX'],
    skus: [{ size: 1, unit: 'L', sku: 'CHM-10033-1000' }, { size: 2.5, unit: 'L', sku: 'CHM-10033-2500' }],
  },
  acetonitrile: {
    id: 'acetonitrile', name: 'אצטוניטריל', en: 'Acetonitrile', cas: '75-05-8',
    densityKgPerL: 0.786, countedFraction: 1, groups: ['FL'],
    skus: [{ size: 2.5, unit: 'L', sku: 'CHM-10044-2500' }],
  },
  dcm: {
    id: 'dcm', name: 'דיכלורומתאן', en: 'Dichloromethane', cas: '75-09-2',
    densityKgPerL: 1.326, countedFraction: 1, groups: ['TOX'],
    skus: [{ size: 2.5, unit: 'L', sku: 'CHM-10052-2500' }],
  },
  chloroform: {
    id: 'chloroform', name: 'כלורופורם', en: 'Chloroform', cas: '67-66-3',
    densityKgPerL: 1.489, countedFraction: 1, groups: ['TOX'],
    skus: [{ size: 1, unit: 'L', sku: 'CHM-10058-1000' }],
  },
  formaldehyde37: {
    id: 'formaldehyde37', name: 'פורמלדהיד, תמיסה 37%', en: 'Formaldehyde solution 37%',
    cas: '50-00-0', densityKgPerL: 1.09, countedFraction: 0.37, groups: ['TOX'],
    requiresTraining: 'TR-CARC',
    skus: [{ size: 1, unit: 'L', sku: 'CHM-10071-1000' }],
  },
  sodiumAzide: {
    id: 'sodiumAzide', name: 'נתרן אזיד', en: 'Sodium azide', cas: '26628-22-8',
    densityKgPerL: null, countedFraction: 1, groups: ['AZ', 'TOX'],
    skus: [{ size: 0.1, unit: 'kg', sku: 'CHM-10203-0100' }],
  },
}

// A material that is NOT in the catalog yet. The AI proposes this record from the
// supplier's safety data sheet; the safety department confirms it before it counts.
export const proposedMaterials = {
  thf: {
    id: 'thf', name: 'טטרהידרופוראן', en: 'Tetrahydrofuran, stabilized', cas: '109-99-9',
    densityKgPerL: 0.889, countedFraction: 1, groups: ['FL'],
    proposedLabQuotaKg: 10,
    note: 'יוצר פרוקסידים באחסון ממושך. מומלץ תאריך פתיחה על המכל.',
    source: 'גיליון בטיחות של הספק, סעיפים 2, 9 ו-14',
  },
}

// What the lab holds per material, in counted kg. Each commitment is a document
// in the ERP: an open purchase order, or a requisition still in approval.
export const labStock = {
  ethanol: {
    quotaKg: 50, inventoryKg: 12, inventoryUpdatedAt: '2026-09-14',
    commitments: [
      { id: 'PO-88231', stage: 'open_po', kg: 20, date: '2026-11-12' },
      { id: 'REQ-5519', stage: 'pending', kg: 15, date: '2026-11-26' },
    ],
  },
  acetone: {
    quotaKg: 40, inventoryKg: 10, inventoryUpdatedAt: '2026-11-02',
    commitments: [{ id: 'PO-88102', stage: 'open_po', kg: 5, date: '2026-11-05' }],
  },
  methanol: { quotaKg: 25, inventoryKg: 6, inventoryUpdatedAt: '2026-11-20', commitments: [] },
  acetonitrile: { quotaKg: 30, inventoryKg: 9, inventoryUpdatedAt: '2026-11-20', commitments: [] },
  dcm: { quotaKg: 30, inventoryKg: 8, inventoryUpdatedAt: '2026-11-18', commitments: [] },
  chloroform: {
    quotaKg: 25, inventoryKg: 14, inventoryUpdatedAt: '2026-11-18',
    commitments: [{ id: 'PO-88175', stage: 'open_po', kg: 5, date: '2026-11-09' }],
  },
  formaldehyde37: { quotaKg: 5, inventoryKg: 0.4, inventoryUpdatedAt: '2026-10-28', commitments: [] },
  sodiumAzide: { quotaKg: 1, inventoryKg: 0.1, inventoryUpdatedAt: '2026-10-28', commitments: [] },
}

// Inventory update policy. These values are EXAMPLES: the organisation sets them.
// An update above the threshold waits for verification and does not count until then.
export const declarationPolicy = {
  reasonRequired: true,
  verificationAboveKg: 10,
  maxSelfUpdatesPer30Days: 1,
  eventTypes: {
    consumption: 'צריכה שלא דווחה',
    transfer: 'העברה למעבדה אחרת',
    disposal: 'פינוי כפסולת',
    count_correction: 'תיקון ספירה',
    received_external: 'קבלת חומר מחוץ לקמפוס שלא דרך רכש (מתנה, שיתוף פעולה)',
    received_internal: 'קבלת חומר ממעבדה אחרת בקמפוס',
  },
  // The kind of event must agree with the direction of the change.
  loweringEventTypes: ['consumption', 'transfer', 'disposal', 'count_correction'],
  raisingEventTypes: ['count_correction', 'received_external', 'received_internal'],
  // Moves between labs on the same campus do not change the campus permit total.
  campusNeutralEventTypes: ['transfer', 'received_internal'],
}

// The supplier quote the researcher uploads. `raw` is the text as it appears in the
// PDF; the rest is what the AI extracts and matches. All fictional.
export const quote = {
  id: 'Q-2026-4471',
  supplier: 'אלפא-כם אספקה למעבדות בע״מ',
  date: '2026-11-30',
  fileName: 'Quote-Q-2026-4471.pdf',
  lines: [
    {
      n: 1, raw: 'Ethanol absolute ≥99.8% AR, 2.5L glass', qty: 4,
      pack: { size: 2.5, unit: 'L' }, unitPriceIls: 185,
      match: { materialId: 'ethanol', type: 'exact', by: 'מספר CAS 64-17-5 מופיע בהצעה' },
    },
    {
      n: 2, raw: 'MeOH HPLC grade 1L', qty: 6,
      pack: { size: 1, unit: 'L' }, unitPriceIls: 62,
      match: { materialId: 'methanol', type: 'exact', by: 'מספר CAS 67-56-1 מופיע בהצעה' },
    },
    {
      n: 3, raw: 'Dichloromethane stab. amylene 2.5L', qty: 4,
      pack: { size: 2.5, unit: 'L' }, unitPriceIls: 240,
      match: { materialId: 'dcm', type: 'exact', by: 'מספר CAS 75-09-2 מופיע בהצעה' },
    },
    {
      n: 4, raw: 'Formalin 37% 1L', qty: 2,
      pack: { size: 1, unit: 'L' }, unitPriceIls: 95,
      match: {
        materialId: 'formaldehyde37', type: 'needs_confirmation', by: 'התאמה לפי שם בלבד, אין CAS בשורה',
        doubt: 'השם "פורמלין" משמש גם לתמיסה מדוללת 10%. יש לאשר שמדובר בתמיסה 37%.',
      },
    },
    {
      n: 5, raw: 'Sodium azide ReagentPlus 100g', qty: 5,
      pack: { size: 0.1, unit: 'kg' }, unitPriceIls: 310,
      match: { materialId: 'sodiumAzide', type: 'exact', by: 'מספר CAS 26628-22-8 מופיע בהצעה' },
    },
    {
      n: 6, raw: 'Acetonitrile HPLC gradient 4L', qty: 2,
      pack: { size: 4, unit: 'L' }, unitPriceIls: 520,
      match: { materialId: 'acetonitrile', type: 'exact', by: 'מספר CAS 75-05-8 מופיע בהצעה' },
    },
    {
      n: 7, raw: 'Tetrahydrofuran stab. BHT 1L', qty: 2,
      pack: { size: 1, unit: 'L' }, unitPriceIls: 145,
      match: { materialId: null, proposedId: 'thf', type: 'no_match', by: 'CAS 109-99-9 לא קיים בקטלוג' },
    },
    {
      n: 8, raw: 'Nitrile gloves M, box of 100', qty: 10,
      pack: { size: 1, unit: 'box' }, unitPriceIls: 38,
      match: { hazardous: false, type: 'not_hazardous', by: 'ציוד מתכלה, אינו חומר מסוכן' },
    },
  ],
}
