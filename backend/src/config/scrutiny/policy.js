import crypto from 'node:crypto';

export const POLICY_ID = 'faculty-scrutiny-2026-12-v4';

export const EXCLUDED_RESEARCH_SCORE_NOTE =
  'Research scores are excluded from this scrutiny preview by faculty instruction (23 December 2026). Publication counts, qualifying journal evidence, experience, and doctoral supervision checks remain mandatory where specified. This preview is advisory only and does not represent an amendment to UGC/AICTE regulations or a final compliance decision.';

export const RESEARCH_SCORE_EXCLUDED_KEYS = new Set([
  'researchscore',
  'apiscore',
  'research_score',
  'api_score',
  'score',
  'ugcscore',
  'aicteScore'.toLowerCase(),
]);

export const POLICY_RULES = Object.freeze({
  policyId: POLICY_ID,
  effectiveInstructionDate: '2026-12-23',
  researchScoresExcluded: true,
  sourceDocumentsPresentInCheckout: false,
  ugc: Object.freeze({
    source: 'UGC Regulations 2018 (printed pp. 58–61, §§3.3–3.11, 4.1 I–III)',
    ordinaryPgPercent: 55,
    relaxedPgPercent: 50,
    relaxationCategories: ['SC', 'ST', 'OBC', 'OBC-NCL', 'PwBD', 'DA'],
    phdPre1991CutoffDate: '1991-09-19',
    phdExemptionPre2009Date: '2009-07-11',
    assistantProfessor: {
      routeA: 'UGC.AP.A',
      routeB: 'UGC.AP.B',
      foreignRankingLimit: 500,
      foreignRankers: ['QS', 'THE', 'ARWU'],
    },
    associateProfessor: {
      routeA: 'UGC.ASSOC.A',
      minYears: 8,
      minPublications: 7,
      requiresPostPhdYears: false,
    },
    professor: {
      routeA: 'UGC.PROF.A',
      routeB: 'UGC.PROF.B',
      minYears: 10,
      minPublications: 10,
      minGuidedPhds: 1,
      requiresAssocProfYears: false,
    },
  }),
  aicte: Object.freeze({
    source: 'AICTE Norms 2019 (printed pp. 33–36, §5.1, §5.2(c)(i), §5.2(d)(i))',
    engAssistantProfessor: {
      routeA: 'AICTE.ENG.AP.A',
      routeB: 'AICTE.ENG.AP.B',
      ugDegrees: ['B.E.', 'B.Tech.', 'B.S.'],
      pgDegrees: ['M.E.', 'M.Tech.', 'M.S.'],
      integratedDegrees: ['Integrated M.Tech.', 'M.Tech. (Integrated)', 'Integrated M.E.'],
    },
    mgmtAssistantProfessor: {
      routeA: 'AICTE.MGMT.AP.A',
      pgDegrees: ['MBA', 'PGDM', 'CA', 'ICWA', 'CMA', 'M.Com.'],
      nonMasterEquivalenceDegrees: ['PGDM', 'CA', 'ICWA', 'CMA'],
      minPostQualificationYears: 2,
    },
    associateProfessor: {
      routeA: 'AICTE.ASSOC.A',
      minYears: 8,
      minPostPhdYears: 2,
      minPublications: 6,
    },
    professor: {
      routeA: 'AICTE.PROF.A',
      minYears: 10,
      minAssocProfYears: 3,
      pubOptionA: 10,
      pubOptionB: 6,
      minGuidedPhdsOptionB: 2,
    },
  }),
});

export const POLICY_SCOPE_OVERRIDES = Object.freeze({
  ugcOnlySchools: Object.freeze(['SSM', 'SHSS', 'SDA']),
  removedSchools: Object.freeze(['SEIY']),
  sdaDesignFramework: 'SINGLE_UGC',
  sdaCoverageStatus: 'implemented',
});

export const POLICY_FINGERPRINT = crypto
  .createHash('sha256')
  .update(JSON.stringify({ rules: POLICY_RULES, scope: POLICY_SCOPE_OVERRIDES }))
  .digest('hex')
  .slice(0, 12);

export const FULL_RULE_IDENTIFIER = `${POLICY_ID}:${POLICY_FINGERPRINT}`;

// Checked-in clause matrix (source PDFs were absent in checkout; clauses derived from project specification)
export const RULE_SOURCE_MATRIX = Object.freeze([
  { key: 'UGC.assistant.pgPct', document: 'UGC 2018', clause: '§§3.4–3.6, 4.1 I(A)', page: '58–59', route: 'UGC.AP.A', evidence: 'education.pg.percentage, personal.category, education.pg.year, evidence.relaxationVerified', status: 'spec-derived' },
  { key: 'UGC.assistant.netOrExemption', document: 'UGC 2018', clause: '§§3.3, 3.10, 4.1 I(A)', page: '58–59', route: 'UGC.AP.A', evidence: 'education.netSet.status, education.phd.status, evidence.phdExemptionVerified, evidence.setJurisdictionValid', status: 'spec-derived' },
  { key: 'UGC.assistant.foreignPhd', document: 'UGC 2018', clause: '§4.1 I(B)', page: '59', route: 'UGC.AP.B', evidence: 'education.phd.status, evidence.foreignTop500Phd, evidence.foreignRankEvidence', status: 'spec-derived' },
  { key: 'UGC.associate.goodRecord', document: 'UGC 2018', clause: '§4.1 II', page: '59–60', route: 'UGC.ASSOC.A', evidence: 'evidence.goodAcademicRecord', status: 'spec-derived' },
  { key: 'UGC.associate.phd', document: 'UGC 2018', clause: '§4.1 II', page: '59–60', route: 'UGC.ASSOC.A', evidence: 'education.phd.status, education.phd.awardDate', status: 'spec-derived' },
  { key: 'UGC.associate.pgPct', document: 'UGC 2018', clause: '§§3.4–3.6, 4.1 II', page: '58–60', route: 'UGC.ASSOC.A', evidence: 'education.pg.percentage, personal.category, evidence.relaxationVerified', status: 'spec-derived' },
  { key: 'UGC.associate.experience', document: 'UGC 2018', clause: '§§3.11, 4.1 II', page: '58–60', route: 'UGC.ASSOC.A', evidence: 'experience[] (verified dates), cutoffDate', status: 'spec-derived' },
  { key: 'UGC.associate.publications', document: 'UGC 2018', clause: '§4.1 II', page: '59–60', route: 'UGC.ASSOC.A', evidence: 'publications.uniqueQualifyingJournals, evidence.qualifyingJournalEvidence', status: 'spec-derived' },
  { key: 'UGC.professor.phd', document: 'UGC 2018', clause: '§4.1 III(A)', page: '60–61', route: 'UGC.PROF.A', evidence: 'education.phd.status, education.phd.awardDate', status: 'spec-derived' },
  { key: 'UGC.professor.scholarlyStanding', document: 'UGC 2018', clause: '§4.1 III(A)', page: '60–61', route: 'UGC.PROF.A', evidence: 'evidence.scholarlyStanding', status: 'spec-derived' },
  { key: 'UGC.professor.experience', document: 'UGC 2018', clause: '§§3.11, 4.1 III(A)', page: '58–61', route: 'UGC.PROF.A', evidence: 'experience[], cutoffDate', status: 'spec-derived' },
  { key: 'UGC.professor.publications', document: 'UGC 2018', clause: '§4.1 III(A)', page: '60–61', route: 'UGC.PROF.A', evidence: 'publications.uniqueQualifyingJournals, evidence.qualifyingJournalEvidence', status: 'spec-derived' },
  { key: 'UGC.professor.doctoralGuidance', document: 'UGC 2018', clause: '§4.1 III(A)', page: '60–61', route: 'UGC.PROF.A', evidence: 'evidence.guidedPhds, evidence.doctoralGuidanceVerified', status: 'spec-derived' },
  { key: 'UGC.professor.professionalPhd', document: 'UGC 2018', clause: '§4.1 III(B)', page: '61', route: 'UGC.PROF.B', evidence: 'education.phd.status', status: 'spec-derived' },
  { key: 'UGC.professor.professionalExperience', document: 'UGC 2018', clause: '§4.1 III(B)', page: '61', route: 'UGC.PROF.B', evidence: 'experience[], cutoffDate', status: 'spec-derived' },
  { key: 'UGC.professor.significantContribution', document: 'UGC 2018', clause: '§4.1 III(B)', page: '61', route: 'UGC.PROF.B', evidence: 'evidence.outstandingProfessionalBackground, evidence.significantContribution', status: 'spec-derived' },
  { key: 'AICTE.eng.assistant.degrees', document: 'AICTE 2019', clause: '§5.1 Engineering/Tech', page: '33', route: 'AICTE.ENG.AP.A', evidence: 'education.ug.degree, education.pg.degree, education.pg.discipline', status: 'spec-derived' },
  { key: 'AICTE.eng.assistant.firstClass', document: 'AICTE 2019', clause: '§5.1 Engineering/Tech', page: '33', route: 'AICTE.ENG.AP.A', evidence: 'education.ug.class, education.pg.class, evidence.firstClassEquivalent', status: 'spec-derived' },
  { key: 'AICTE.eng.assistant.directPhd', document: 'AICTE 2019', clause: '§5.1 appended note', page: '33–34', route: 'AICTE.ENG.AP.B', evidence: 'education.phd.status, evidence.iniDirectPhd, evidence.nationalExamQualified', status: 'spec-derived' },
  { key: 'AICTE.mgmt.assistant.degree', document: 'AICTE 2019', clause: '§5.1 Management', page: '33–34', route: 'AICTE.MGMT.AP.A', evidence: 'education.ug.degree, education.pg.degree, evidence.qualificationEquivalenceVerified', status: 'spec-derived' },
  { key: 'AICTE.mgmt.assistant.firstClass', document: 'AICTE 2019', clause: '§5.1 Management', page: '33–34', route: 'AICTE.MGMT.AP.A', evidence: 'education.pg.class, evidence.firstClassEquivalent', status: 'spec-derived' },
  { key: 'AICTE.mgmt.assistant.experience', document: 'AICTE 2019', clause: '§5.1 Management', page: '33–34', route: 'AICTE.MGMT.AP.A', evidence: 'experience[], education.pg.awardDate/year, cutoffDate', status: 'spec-derived' },
  { key: 'AICTE.associate.phd', document: 'AICTE 2019', clause: '§5.2(c)(i)', page: '35', route: 'AICTE.ASSOC.A', evidence: 'education.phd.status, education.phd.awardDate', status: 'spec-derived' },
  { key: 'AICTE.associate.firstClass', document: 'AICTE 2019', clause: '§5.2(c)(i)', page: '35', route: 'AICTE.ASSOC.A', evidence: 'education.ug.class, education.pg.class, evidence.firstClassEquivalent', status: 'spec-derived' },
  { key: 'AICTE.associate.publications', document: 'AICTE 2019', clause: '§5.2(c)(i)', page: '35', route: 'AICTE.ASSOC.A', evidence: 'publications.uniqueQualifyingJournals, evidence.qualifyingJournalEvidence', status: 'spec-derived' },
  { key: 'AICTE.associate.experience', document: 'AICTE 2019', clause: '§5.2(c)(i)', page: '35', route: 'AICTE.ASSOC.A', evidence: 'experience[], cutoffDate', status: 'spec-derived' },
  { key: 'AICTE.associate.postPhdExperience', document: 'AICTE 2019', clause: '§5.2(c)(i)', page: '35', route: 'AICTE.ASSOC.A', evidence: 'experience[], education.phd.awardDate, cutoffDate', status: 'spec-derived' },
  { key: 'AICTE.professor.phd', document: 'AICTE 2019', clause: '§5.2(d)(i)', page: '36', route: 'AICTE.PROF.A', evidence: 'education.phd.status, education.phd.awardDate', status: 'spec-derived' },
  { key: 'AICTE.professor.firstClass', document: 'AICTE 2019', clause: '§5.2(d)(i)', page: '36', route: 'AICTE.PROF.A', evidence: 'education.ug.class, education.pg.class, evidence.firstClassEquivalent', status: 'spec-derived' },
  { key: 'AICTE.professor.experience', document: 'AICTE 2019', clause: '§5.2(d)(i)', page: '36', route: 'AICTE.PROF.A', evidence: 'experience[], cutoffDate', status: 'spec-derived' },
  { key: 'AICTE.professor.assocProfExperience', document: 'AICTE 2019', clause: '§5.2(d)(i)', page: '36', route: 'AICTE.PROF.A', evidence: 'experience[] (Associate Professor designation), cutoffDate', status: 'spec-derived' },
  { key: 'AICTE.professor.publicationsOrGuidance', document: 'AICTE 2019', clause: '§5.2(d)(i)', page: '36', route: 'AICTE.PROF.A', evidence: 'evidence.assocProfPublications, evidence.guidedPhds, publications.uniqueQualifyingJournals', status: 'spec-derived' },
]);
