// ---------- Eligibility rules (edit here when UGC / AICTE norms change) ----------
// Source basis: UGC Regulations 2018 (in force) and the structure given by the university:
//  - Engineering Asst. Prof: ME/MTech mandatory (AICTE norm; UGC draft-2025 also exempts ME/MTech from NET)
//  - Assoc. Prof: PhD, >=2 yrs post-PhD, >=7 indexed papers, >=8 yrs teaching/research
//  - Professor: PhD, >=10 yrs teaching/research incl. >=3 yrs as Assoc. Prof, >=10 papers
export const RULES = {
  qualifyingIndexes: ['Scopus', 'Web of Science', 'UGC CARE'],
  institutionTypesCounted: ['University', 'College', 'Accredited Research Institution'],
  'Assistant Professor': {
    engineering: {
      pgDegrees: ['M.E.', 'M.Tech.'],
      pgRequired: true,
      phdPreferred: true,
      minPgPercent: null,
    },
    general: { minPgPercent: 55, netOrPhd: true },
  },
  'Associate Professor': {
    phdRequired: true,
    minPostPhdYears: 2,
    minPubs: 7,
    minExpYears: 8,
  },
  Professor: {
    phdRequired: true,
    minExpYears: 10,
    minAssocProfYears: 3,
    minPubs: 10,
  },
};
