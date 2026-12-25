// Pure explanation & historical-label reconciliation templates for scrutiny preview.
// Never invents missing facts, scores, or regulation citations.

const NORM = (s) =>
  String(s ?? '')
    .replace(/[≥>=]+/g, '>=')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// Known normalized labels exported by server/src/services/excel.service.js
const WORKBOOK_LABEL_ALIASES = [
  { pattern: /^ph\.?\s*d\.?\s*awarded$/i, canonical: 'phd_awarded', mappedKeys: ['UGC.associate.phd', 'UGC.professor.phd', 'UGC.professor.professionalPhd', 'AICTE.associate.phd', 'AICTE.professor.phd'] },
  { pattern: /experience after ph\.?\s*d/i, canonical: 'post_phd_exp_2y', mappedKeys: ['AICTE.associate.postPhdExperience'], legacyOnlyOnUgc: true },
  { pattern: /master'?s.*55%|pg marks.*55%/i, canonical: 'pg_pct_55', mappedKeys: ['UGC.assistant.pgPct', 'UGC.associate.pgPct'] },
  { pattern: /master'?s.*engineering|m\.?\s*e\.?\s*\/\s*m\.?\s*tech/i, canonical: 'eng_pg_degree', mappedKeys: ['AICTE.eng.assistant.degrees'] },
  { pattern: /net\s*\/\s*set\s*\/\s*slet|net.*ph\.?\s*d/i, canonical: 'net_or_phd', mappedKeys: ['UGC.assistant.netOrExemption'] },
  { pattern: /(?:>=?\s*7|7\s*scopus).*(?:papers?|journals?|publications?)/i, canonical: 'pubs_7', mappedKeys: ['UGC.associate.publications'] },
  { pattern: /(?:>=?\s*10|10\s*publications?).*(?:papers?|journals?|publications?)/i, canonical: 'pubs_10', mappedKeys: ['UGC.professor.publications', 'AICTE.professor.publicationsOrGuidance'] },
  { pattern: /(?:>=?\s*6|6\s*distinct).*(?:papers?|journals?|publications?)/i, canonical: 'pubs_6', mappedKeys: ['AICTE.associate.publications'] },
  { pattern: /(?:>=?\s*8|8\s*years?).*(?:teaching|research|experience)/i, canonical: 'exp_8', mappedKeys: ['UGC.associate.experience', 'AICTE.associate.experience'] },
  { pattern: /(?:>=?\s*10|10\s*years?).*(?:teaching|research|experience)/i, canonical: 'exp_10', mappedKeys: ['UGC.professor.experience', 'UGC.professor.professionalExperience', 'AICTE.professor.experience'] },
  { pattern: /(?:>=?\s*3|3\s*years?).*associate professor/i, canonical: 'assoc_exp_3', mappedKeys: ['AICTE.professor.assocProfExperience'], legacyOnlyOnUgc: true },
  { pattern: /\b7\s+publications?\b/i, canonical: 'pubs_7', mappedKeys: ['UGC.associate.publications'] },
];

// Detect historical research-score-only criteria (faculty instruction excludes scores from active scrutiny)
export function isScoreOnlyReason(text) {
  const s = NORM(text);
  if (!s) return false;
  const mentionsScore = /\b(research\s*scores?|api\s*scores?|research\s*points?|75\s*points?|120\s*points?)\b/i.test(s);
  if (!mentionsScore) return false;
  // Never suppress a publication / experience / PhD requirement that happens to sit beside a score mention!
  const mentionsSubstance = /\b(papers?|journals?|publications?|ph\.?\s*d\.?|experience|years?|net|set|slet|master'?s?|first class|supervisions?|guided)\b/i.test(s);
  return !mentionsSubstance;
}

export function classifyWorkbookLabel(rawLabel) {
  const clean = String(rawLabel ?? '').trim();
  if (!clean) return null;
  if (isScoreOnlyReason(clean)) {
    return {
      raw: clean,
      canonical: 'suppressed_research_score',
      mappedKeys: [],
      recognized: true,
      suppressedScore: true,
      explanation: 'Historical research-score label suppressed from active comparisons per faculty instruction.',
    };
  }
  const normalized = NORM(clean);
  for (const rule of WORKBOOK_LABEL_ALIASES) {
    if (rule.pattern.test(normalized)) {
      return {
        raw: clean,
        canonical: rule.canonical,
        mappedKeys: rule.mappedKeys,
        legacyOnlyOnUgc: Boolean(rule.legacyOnlyOnUgc),
        recognized: true,
        suppressedScore: false,
        explanation: 'The workbook lists this criterion. See verified database evidence for the current framework outcome.',
      };
    }
  }
  return {
    raw: clean,
    canonical: null,
    mappedKeys: [],
    recognized: false,
    suppressedScore: false,
    explanation: 'The workbook lists this criterion. The underlying evidence could not be verified.',
  };
}

export function explainWorkbookOnlyReasons(reasons) {
  if (!Array.isArray(reasons)) return [];
  return reasons.map((raw) => {
    const info = classifyWorkbookLabel(raw);
    return {
      label: raw,
      recognized: Boolean(info?.recognized),
      suppressedScore: Boolean(info?.suppressedScore),
      explanation: info?.suppressedScore
        ? 'Historical research-score label suppressed from active comparisons per faculty instruction.'
        : 'The workbook lists this criterion. The underlying evidence could not be verified.',
    };
  });
}

// Legacy stored criterion key -> current framework criterion keys
const STORED_KEY_MAP = {
  phd: ['UGC.associate.phd', 'UGC.professor.phd', 'UGC.professor.professionalPhd', 'AICTE.associate.phd', 'AICTE.professor.phd'],
  postPhd: ['AICTE.associate.postPhdExperience'],
  pubs: ['UGC.associate.publications', 'UGC.professor.publications', 'AICTE.associate.publications', 'AICTE.professor.publicationsOrGuidance'],
  exp: ['UGC.associate.experience', 'UGC.professor.experience', 'UGC.professor.professionalExperience', 'AICTE.associate.experience', 'AICTE.professor.experience'],
  assoc: ['AICTE.professor.assocProfExperience'],
  pgPct: ['UGC.assistant.pgPct', 'UGC.associate.pgPct'],
  pg: ['AICTE.eng.assistant.degrees', 'AICTE.mgmt.assistant.degree'],
  netPhd: ['UGC.assistant.netOrExemption'],
};

export function sanitizeStoredCriteria(storedElig) {
  const list = Array.isArray(storedElig?.criteria) ? storedElig.criteria : [];
  return list
    .filter((c) => {
      if (!c || typeof c !== 'object') return false;
      const keyLow = String(c.key || '').toLowerCase();
      if (['researchscore', 'apiscore', 'score'].includes(keyLow)) return false;
      if (isScoreOnlyReason(c.label)) return false;
      return true;
    })
    .map((c) => ({
      key: String(c.key || ''),
      label: String(c.label || ''),
      required: c.required !== false,
      pass: c.pass === true ? true : c.pass === false ? false : null,
      actual: c.actual ?? null,
      needed: c.needed ?? null,
      resultLabel: c.pass === true ? 'Pass' : c.pass === false ? 'Fail' : 'Review',
    }));
}

export function formatCriterionValue(value, units) {
  if (value === null || value === undefined || value === '') return 'Not available';
  if (typeof value === 'number' && units === '%') return `${value}%`;
  if (typeof value === 'number' && units === 'years') return `${value} ${value === 1 ? 'yr' : 'yrs'}`;
  if (typeof value === 'number' && units === 'papers') return `${value} ${value === 1 ? 'paper' : 'papers'}`;
  if (typeof value === 'number' && units) return `${value} ${units}`;
  return String(value);
}

/**
 * Produce a concise, actionable plain-English reason string for an evaluated scrutiny result.
 * Ensures Manual Review rows always state exactly why review is needed and what to verify/ask for.
 */
export function buildReasonSummary(preview) {
  if (!preview) return 'No verified record available to evaluate.';

  const applicableEntries = ['UGC', 'AICTE']
    .map((fwKey) => ({ fwKey, fw: preview.frameworks?.[fwKey] }))
    .filter(({ fw }) => fw && fw.scope !== 'NOT_APPLICABLE');

  if (!applicableEntries.length) {
    return 'Manual Review — No applicable regulatory framework is mapped for this programme. [Action: Confirm applicable UGC 2018 or AICTE 2019 framework and update programme mapping.]';
  }

  const dual = applicableEntries.length > 1;
  const tag = (fwKey) => (dual ? `[${fwKey}] ` : '');

  if (preview.coverageStatus === 'unresolved') {
    const msg =
      applicableEntries[0].fw.explanation ||
      'Programme mapping is unresolved.';
    return `Manual Review — Unmapped department: ${msg} [Action: Confirm applicable UGC 2018 or AICTE 2019 framework and update programme mapping.]`;
  }

  const failed = [];
  const reviews = [];

  for (const { fwKey, fw } of applicableEntries) {
    for (const c of fw.criteria || []) {
      if (!c.required) continue;
      if (c.pass === false) failed.push({ fwKey, c });
      else if (c.pass === null) reviews.push({ fwKey, c });
    }
  }

  const formatFail = ({ fwKey, c }) => {
    const detail = c.explanation || `${c.label}: actual ${formatCriterionValue(c.actual, c.units)}, required ${formatCriterionValue(c.needed, c.units)}`;
    return `${tag(fwKey)}${c.label} — ${detail}`;
  };

  const formatReview = ({ fwKey, c }) => {
    const detail = c.explanation || 'Requires manual verification.';
    const action = c.missingProof
      ? ` [Verify / Ask for: ${c.missingProof}]`
      : ' [Verify supporting proof before deciding.]';
    return `${tag(fwKey)}Manual Review: ${c.label} — ${detail}${action}`;
  };

  if (preview.status === 'Eligible') {
    return 'Meets all required criteria';
  }

  const parts = [];
  if (preview.status === 'Not Eligible') {
    for (const item of failed) parts.push(formatFail(item));
    for (const item of reviews) parts.push(`Also check — ${formatReview(item)}`);
    if (!parts.length) {
      parts.push('Did not meet mandatory eligibility criteria.');
    }
    return parts.join('; ');
  }

  // Manual Review overall verdict: lead with the exact review item(s) + action to take
  if (preview.combinationReview) {
    parts.push(
      'Manual Review: Both UGC and AICTE apply, but the combination policy is unspecified. [Action: Confirm whether both frameworks are mandatory or either is sufficient.]'
    );
  }
  for (const item of reviews) parts.push(formatReview(item));
  for (const item of failed) {
    parts.push(`Alternative route not met: ${formatFail(item)}`);
  }
  if (!parts.length) {
    parts.push(
      'Manual Review: Supporting evidence requires admin verification before assigning Eligible or Not Eligible.'
    );
  }
  return parts.join('; ');
}

/**
 * Reconcile status & reason sets independently across workbook, stored assessment, and current preview.
 */
export function buildComparison({ workbook, stored, preview, hasFailedCriteriaColumn }) {
  if (!preview) {
    return {
      status: 'unavailable',
      reasons: 'unavailable',
      hasDiscrepancy: false,
      newlyIdentifiedKeys: [],
      resolvedKeys: [],
      inapplicableHistorical: [],
      unverifiedWorkbookLabels: [],
      suppressedScoreReasons: [],
    };
  }

  const previewOverall = preview.status; // 'Eligible' | 'Not Eligible' | 'Manual Review'
  const normStatus = (s) => {
    const low = NORM(s);
    if (low === 'eligible') return 'eligible';
    if (low === 'not eligible') return 'not_eligible';
    if (low === 'review' || low === 'manual review') return 'review';
    return 'unknown';
  };

  const wbNorm = normStatus(workbook?.status);
  const stNorm = normStatus(stored?.status);
  const prNorm = normStatus(previewOverall);

  const statusVsWorkbook =
    wbNorm === 'unknown' ? 'unavailable' : wbNorm === prNorm ? 'match' : 'changed';
  const statusVsStored =
    stNorm === 'unknown' ? 'unavailable' : stNorm === prNorm ? 'match' : 'changed';

  // Active current failing/review required criterion keys across applicable frameworks
  const activeFailingCriteria = ['UGC', 'AICTE'].flatMap((fw) =>
    (preview.frameworks?.[fw]?.criteria || []).filter((c) => c.required && c.pass !== true)
  );
  const activeFailingKeys = new Set(activeFailingCriteria.map((c) => c.key));

  // Suppress score-only historical reasons from active comparison
  const suppressedScoreReasons = [];
  const wbClassified = hasFailedCriteriaColumn && Array.isArray(workbook?.reasons)
    ? workbook.reasons
        .map(classifyWorkbookLabel)
        .filter((x) => {
          if (!x) return false;
          if (x.suppressedScore) {
            suppressedScoreReasons.push(x.raw);
            return false;
          }
          return true;
        })
    : null;

  const ugcOnlyMapping =
    preview.frameworks?.UGC?.scope === 'APPLICABLE' &&
    preview.frameworks?.AICTE?.scope !== 'APPLICABLE';

  const inapplicableHistorical = [];
  const unverifiedWorkbookLabels = [];
  const coveredKeys = new Set();

  if (wbClassified) {
    for (const item of wbClassified) {
      if (!item.recognized) {
        unverifiedWorkbookLabels.push(item.raw);
        continue;
      }
      if (item.legacyOnlyOnUgc && ugcOnlyMapping) {
        inapplicableHistorical.push({
          source: 'workbook',
          label: item.raw,
          reason:
            'Legacy AICTE/generic criterion is not applicable under the mapped UGC framework for this post.',
        });
        continue;
      }
      for (const k of item.mappedKeys) {
        if (activeFailingKeys.has(k)) coveredKeys.add(k);
      }
    }
  }

  // Also check stored criteria for mapped historical coverage & inapplicable legacy criteria
  const storedCriteria = Array.isArray(stored?.criteria) ? stored.criteria : [];
  const storedFailed = storedCriteria.filter((c) => c.required && c.pass !== true);
  const storedCoveredKeys = new Set();

  for (const sc of storedFailed) {
    if (sc.key === 'postPhd' && ugcOnlyMapping) {
      if (!inapplicableHistorical.some((x) => x.label === sc.label)) {
        inapplicableHistorical.push({
          source: 'stored',
          label: sc.label,
          reason:
            'No generic two-year post-Ph.D. check applies under UGC Associate Professor norms.',
        });
      }
      continue;
    }
    if (sc.key === 'assoc' && ugcOnlyMapping) {
      if (!inapplicableHistorical.some((x) => x.label === sc.label)) {
        inapplicableHistorical.push({
          source: 'stored',
          label: sc.label,
          reason:
            'Three years as Associate Professor is not a universal UGC Professor requirement.',
        });
      }
      continue;
    }
    const mapped = activeFailingKeys.has(sc.key)
      ? [sc.key]
      : STORED_KEY_MAP[sc.key] || [];
    for (const k of mapped) {
      if (activeFailingKeys.has(k)) storedCoveredKeys.add(k);
    }
  }

  const refCovered = wbClassified ? coveredKeys : storedCoveredKeys;
  const newlyIdentifiedKeys = [...activeFailingKeys].filter((k) => !refCovered.has(k));

  const resolvedKeys = [];
  if (wbClassified) {
    for (const item of wbClassified) {
      if (!item.recognized) continue;
      if (item.legacyOnlyOnUgc && ugcOnlyMapping) continue;
      const stillFailing = item.mappedKeys.some((k) => activeFailingKeys.has(k));
      if (!stillFailing) {
        resolvedKeys.push({ source: 'workbook', label: item.raw });
      }
    }
  } else {
    for (const sc of storedFailed) {
      if ((sc.key === 'postPhd' || sc.key === 'assoc') && ugcOnlyMapping) continue;
      const mapped = activeFailingKeys.has(sc.key)
        ? [sc.key]
        : STORED_KEY_MAP[sc.key] || [];
      if (mapped.length && !mapped.some((k) => activeFailingKeys.has(k))) {
        resolvedKeys.push({ source: 'stored', label: sc.label });
      }
    }
  }

  let reasonsOutcome;
  if (!hasFailedCriteriaColumn && !storedCriteria.length) {
    reasonsOutcome = 'unavailable';
  } else if (
    newlyIdentifiedKeys.length > 0 ||
    resolvedKeys.length > 0 ||
    inapplicableHistorical.length > 0 ||
    unverifiedWorkbookLabels.length > 0
  ) {
    reasonsOutcome = 'different';
  } else {
    reasonsOutcome = 'match';
  }

  const hasDiscrepancy =
    statusVsWorkbook === 'changed' ||
    statusVsStored === 'changed' ||
    reasonsOutcome === 'different';

  return {
    status: statusVsWorkbook === 'unavailable' ? statusVsStored : statusVsWorkbook,
    statusVsWorkbook,
    statusVsStored,
    reasons: reasonsOutcome,
    hasDiscrepancy,
    newlyIdentifiedKeys,
    resolvedKeys,
    inapplicableHistorical,
    unverifiedWorkbookLabels,
    suppressedScoreReasons,
  };
}
