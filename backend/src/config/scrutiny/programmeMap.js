import { POSTS, SCHOOLS } from '../catalog.js';
import { FULL_RULE_IDENTIFIER } from './policy.js';

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

const SCHOOL_ALIAS = new Map();
for (const s of SCHOOLS) {
  SCHOOL_ALIAS.set(norm(s.id), s.id);
  SCHOOL_ALIAS.set(norm(s.name), s.id);
  SCHOOL_ALIAS.set(norm(s.name.replace(/^School of\s+/i, '')), s.id);
}

export function resolveSchoolId(rawSchool) {
  const k = norm(rawSchool);
  return SCHOOL_ALIAS.get(k) || null;
}

function ugcOnly(programmeType, coverageStatus, source, explanation) {
  return {
    programmeType,
    coverageStatus,
    combinationPolicy: 'SINGLE_UGC',
    frameworks: {
      UGC: {
        scope: 'APPLICABLE',
        source: source || 'UGC 2018 §§3.3–3.11, 4.1 I–III',
        explanation: explanation || 'Governed by UGC Regulations 2018 direct recruitment standards.',
      },
      AICTE: {
        scope: 'NOT_APPLICABLE',
        source: 'AICTE 2019 §5.1 (Science & Humanities referral)',
        explanation:
          'Outside independent AICTE technical scope; AICTE §5.1 directs non-technical disciplines to applicable UGC minimum standards.',
      },
    },
  };
}

function aicteOnly(programmeType, coverageStatus, source, explanation) {
  return {
    programmeType,
    coverageStatus,
    combinationPolicy: 'SINGLE_AICTE',
    frameworks: {
      UGC: {
        scope: 'NOT_APPLICABLE',
        source: 'Programme mapping (AICTE technical route)',
        explanation:
          'Mapped to the programme’s AICTE 2019 technical recruitment route for this cycle.',
      },
      AICTE: {
        scope: 'APPLICABLE',
        source: source || 'AICTE 2019 §5.1, §5.2(c)(i), §5.2(d)(i)',
        explanation: explanation || 'Governed by AICTE Norms 2019 direct recruitment standards.',
      },
    },
  };
}

// Explicit inventory by (schoolId, normalized department).
// Never infers framework from school name or legacy `general` flag alone.
const PROGRAMME_ENTRIES = {
  'SET|computer science': aicteOnly(
    'engineering',
    'implemented',
    'AICTE 2019 §5.1 Engineering/Tech, §5.2(c)(i), §5.2(d)(i)',
    'Engineering & Technology programme context (SET) uses AICTE 2019 Engineering routes.'
  ),
  'SET|electronics and communication': aicteOnly(
    'engineering',
    'implemented',
    'AICTE 2019 §5.1 Engineering/Tech, §5.2(c)(i), §5.2(d)(i)',
    'Engineering & Technology programme context (SET) uses AICTE 2019 Engineering routes.'
  ),
  'SET|electrical engineering': aicteOnly(
    'engineering',
    'implemented',
    'AICTE 2019 §5.1 Engineering/Tech, §5.2(c)(i), §5.2(d)(i)',
    'Engineering & Technology programme context (SET) uses AICTE 2019 Engineering routes.'
  ),
  'SET|mechanical engineering': aicteOnly(
    'engineering',
    'implemented',
    'AICTE 2019 §5.1 Engineering/Tech, §5.2(c)(i), §5.2(d)(i)',
    'Engineering & Technology programme context (SET) uses AICTE 2019 Engineering routes.'
  ),
  'SET|mathematics': ugcOnly(
    'science_humanities',
    'implemented',
    'UGC 2018 §§3.3–3.11, 4.1 I–III',
    'Basic Sciences discipline inside SET; AICTE 2019 §5.1 Science & Humanities refers Mathematics to UGC standards.'
  ),
  'SET|physics': ugcOnly(
    'science_humanities',
    'implemented',
    'UGC 2018 §§3.3–3.11, 4.1 I–III',
    'Basic Sciences discipline inside SET; AICTE 2019 §5.1 Science & Humanities refers Physics to UGC standards.'
  ),
  'SSM|computer science': ugcOnly(
    'science_humanities',
    'implemented',
    'UGC 2018 §§3.3–3.11, 4.1 I–III',
    'Science programme context (SSM) is resolved under UGC 2018 norms, distinct from SET Computer Science.'
  ),
  'SSM|data science': ugcOnly(
    'science_humanities',
    'implemented',
    'UGC 2018 §§3.3–3.11, 4.1 I–III',
    'Science programme context (SSM) is resolved under UGC 2018 norms. Re-map explicitly if advertised as Engineering/MCA.'
  ),
  'SSM|bioinformatics': ugcOnly('science_humanities', 'implemented'),
  'SSM|biotechnology': ugcOnly('science_humanities', 'implemented'),
  'SBM|mba': aicteOnly(
    'management',
    'implemented',
    'AICTE 2019 §5.1 Management, §5.2(c)(i), §5.2(d)(i)',
    'Management (MBA) programme uses AICTE 2019 Management routes, including post-qualification experience for Assistant Professor.'
  ),
  'SHSS|psychology': ugcOnly('science_humanities', 'implemented'),
  'SHSS|economics': ugcOnly('science_humanities', 'implemented'),
  'SHSS|public policy': ugcOnly('science_humanities', 'implemented'),
  'SDA|design': aicteOnly(
    'design',
    'evidence_dependent',
    'AICTE 2019 §5.1 Design (supplemental equivalence proof required)',
    'Design programme follows AICTE 2019 §5.1 Design provisions; specialized degree equivalence/portfolio verification is flagged for review.'
  ),
  'SDA|film making': ugcOnly(
    'arts_media',
    'evidence_dependent',
    'UGC 2018 discipline-specific Visual/Performing Arts & media review',
    'Mapped to UGC norms; specialized film/media professional-degree equivalence requires manual verification.'
  ),
  'SEIY|sanskrit': ugcOnly('science_humanities', 'implemented'),
  'SEIY|german': ugcOnly('science_humanities', 'implemented'),
  'SEIY|iks': ugcOnly(
    'science_humanities',
    'evidence_dependent',
    'UGC 2018 allied-discipline review',
    'IKS mapped to UGC norms; allied master’s/doctoral discipline relevance requires manual verification.'
  ),
  'SEIY|yoga': ugcOnly(
    'science_humanities',
    'evidence_dependent',
    'UGC 2018 dedicated Yoga discipline provisions',
    'Yoga mapped to UGC norms; dedicated discipline qualification equivalence requires manual verification.'
  ),
};

function routeIdsFor(framework, programmeType, post) {
  if (framework === 'UGC') {
    if (post === 'Assistant Professor') return ['UGC.AP.A', 'UGC.AP.B'];
    if (post === 'Associate Professor') return ['UGC.ASSOC.A'];
    if (post === 'Professor') return ['UGC.PROF.A', 'UGC.PROF.B'];
    return [];
  }
  if (framework === 'AICTE') {
    if (post === 'Assistant Professor') {
      if (programmeType === 'engineering') return ['AICTE.ENG.AP.A', 'AICTE.ENG.AP.B'];
      if (programmeType === 'management') return ['AICTE.MGMT.AP.A'];
      if (programmeType === 'design') return ['AICTE.DESIGN.AP.A'];
      if (programmeType === 'pharmacy') return ['AICTE.PHARMACY.AP.A'];
      if (programmeType === 'mca') return ['AICTE.MCA.AP.A'];
      if (programmeType === 'architecture') return ['AICTE.ARCH.AP.A'];
      return [];
    }
    if (post === 'Associate Professor') return ['AICTE.ASSOC.A'];
    if (post === 'Professor') return ['AICTE.PROF.A'];
    return [];
  }
  return [];
}

export function resolveProgrammeMapping({
  school,
  department,
  post,
  cutoffDate,
  cycle = 'default',
  mappingOverride = null,
}) {
  const schoolId = resolveSchoolId(school);
  const deptClean = String(department ?? '').replace(/\s+/g, ' ').trim();
  const postClean = String(post ?? '').replace(/\s+/g, ' ').trim();
  const validPost = POSTS.includes(postClean);

  if (mappingOverride) {
    return {
      schoolId: mappingOverride.schoolId || schoolId || String(school || ''),
      department: deptClean,
      post: postClean,
      cycle,
      cutoffDate,
      ruleIdentifier: FULL_RULE_IDENTIFIER,
      ...mappingOverride,
      frameworks: {
        UGC: {
          ...mappingOverride.frameworks.UGC,
          routeIds:
            mappingOverride.frameworks.UGC.routeIds ||
            (mappingOverride.frameworks.UGC.scope === 'APPLICABLE'
              ? routeIdsFor('UGC', mappingOverride.programmeType, postClean)
              : []),
          mappingSource: mappingOverride.mappingSource || 'override',
          cutoffDate,
          ruleIdentifier: FULL_RULE_IDENTIFIER,
        },
        AICTE: {
          ...mappingOverride.frameworks.AICTE,
          routeIds:
            mappingOverride.frameworks.AICTE.routeIds ||
            (mappingOverride.frameworks.AICTE.scope === 'APPLICABLE'
              ? routeIdsFor('AICTE', mappingOverride.programmeType, postClean)
              : []),
          mappingSource: mappingOverride.mappingSource || 'override',
          cutoffDate,
          ruleIdentifier: FULL_RULE_IDENTIFIER,
        },
      },
    };
  }

  const key = schoolId && deptClean ? `${schoolId}|${norm(deptClean)}` : '';
  const entry = key ? PROGRAMME_ENTRIES[key] : null;

  if (!entry || !validPost) {
    const missingParts = [];
    if (!schoolId) missingParts.push(`unrecognized school "${school || '—'}"`);
    if (!deptClean) missingParts.push('missing department');
    else if (schoolId && !entry) missingParts.push(`unmapped department "${deptClean}" under ${schoolId}`);
    if (!validPost) missingParts.push(`unrecognized post "${post || '—'}"`);

    const reason = `Programme mapping unresolved (${missingParts.join('; ')}). Confirm applicable UGC/AICTE framework before assigning an eligibility outcome.`;
    return {
      schoolId: schoolId || String(school || ''),
      department: deptClean,
      post: postClean,
      cycle,
      cutoffDate,
      ruleIdentifier: FULL_RULE_IDENTIFIER,
      programmeType: 'unmapped',
      coverageStatus: 'unresolved',
      combinationPolicy: 'UNRESOLVED',
      frameworks: {
        UGC: {
          scope: 'UNRESOLVED',
          routeIds: [],
          source: 'Programme mapping table',
          mappingSource: 'unmapped',
          explanation: reason,
          cutoffDate,
          ruleIdentifier: FULL_RULE_IDENTIFIER,
        },
        AICTE: {
          scope: 'UNRESOLVED',
          routeIds: [],
          source: 'Programme mapping table',
          mappingSource: 'unmapped',
          explanation: reason,
          cutoffDate,
          ruleIdentifier: FULL_RULE_IDENTIFIER,
        },
      },
    };
  }

  return {
    schoolId,
    department: deptClean,
    post: postClean,
    cycle,
    cutoffDate,
    ruleIdentifier: FULL_RULE_IDENTIFIER,
    programmeType: entry.programmeType,
    coverageStatus: entry.coverageStatus,
    combinationPolicy: entry.combinationPolicy,
    frameworks: {
      UGC: {
        ...entry.frameworks.UGC,
        routeIds:
          entry.frameworks.UGC.scope === 'APPLICABLE'
            ? routeIdsFor('UGC', entry.programmeType, postClean)
            : [],
        mappingSource: 'catalog-programme-map',
        cutoffDate,
        ruleIdentifier: FULL_RULE_IDENTIFIER,
      },
      AICTE: {
        ...entry.frameworks.AICTE,
        routeIds:
          entry.frameworks.AICTE.scope === 'APPLICABLE'
            ? routeIdsFor('AICTE', entry.programmeType, postClean)
            : [],
        mappingSource: 'catalog-programme-map',
        cutoffDate,
        ruleIdentifier: FULL_RULE_IDENTIFIER,
      },
    },
  };
}

export function listCoverageMatrix() {
  return SCHOOLS.flatMap((s) =>
    s.departments.flatMap((d) =>
      POSTS.map((post) => {
        const m = resolveProgrammeMapping({
          school: s.id,
          department: d.name,
          post,
          cutoffDate: '2026-12-01',
        });
        return {
          schoolId: s.id,
          schoolName: s.name,
          department: d.name,
          post,
          programmeType: m.programmeType,
          ugcScope: m.frameworks.UGC.scope,
          ugcRoutes: m.frameworks.UGC.routeIds,
          aicteScope: m.frameworks.AICTE.scope,
          aicteRoutes: m.frameworks.AICTE.routeIds,
          combinationPolicy: m.combinationPolicy,
          coverageStatus: m.coverageStatus,
        };
      })
    )
  );
}
