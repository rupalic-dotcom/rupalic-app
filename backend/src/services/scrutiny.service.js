import { getAll, getOne } from '../db/pool.js';
import { SCHOOLS } from '../config/catalog.js';
import { getConfig } from './formConfig.service.js';
import { resolveSchoolId } from '../config/scrutiny/programmeMap.js';
import {
  EXCLUDED_RESEARCH_SCORE_NOTE,
  FULL_RULE_IDENTIFIER,
  POLICY_ID,
} from '../config/scrutiny/policy.js';
import {
  FAILURE_CATEGORY,
  FRAMEWORK_STATUS,
  evaluateScrutiny,
  parseStrictIsoDate,
} from './scrutinyEvaluator.service.js';
import {
  buildComparison,
  buildReasonSummary,
  explainWorkbookOnlyReasons,
  sanitizeStoredCriteria,
} from './scrutinyExplanation.service.js';

const DB_FETCH_BATCH_SIZE = 200;

const normText = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

function emptyFrameworkCounts() {
  return {
    [FRAMEWORK_STATUS.ELIGIBLE]: 0,
    [FRAMEWORK_STATUS.NOT_ELIGIBLE]: 0,
    [FRAMEWORK_STATUS.REVIEW]: 0,
    [FRAMEWORK_STATUS.NOT_APPLICABLE]: 0,
  };
}

function emptyFailureCategories() {
  return {
    [FAILURE_CATEGORY.UGC_ONLY]: 0,
    [FAILURE_CATEGORY.AICTE_ONLY]: 0,
    [FAILURE_CATEGORY.BOTH]: 0,
    [FAILURE_CATEGORY.NO_FAILURE]: 0,
    [FAILURE_CATEGORY.PENDING_REVIEW]: 0,
  };
}

const REMOVED_SCHOOL_KEYS = new Set(['seiy', 'school of education, iks and yoga', 'education, iks and yoga']);

function isRemovedSchool(rawSchool) {
  return REMOVED_SCHOOL_KEYS.has(normText(rawSchool));
}

function isScopeCompatible(wbRow, dbRow) {
  const wbSchoolId = resolveSchoolId(wbRow.school);
  const dbSchoolId = resolveSchoolId(dbRow.school) || dbRow.school;
  if (!wbSchoolId || wbSchoolId !== dbSchoolId) return false;
  if (normText(wbRow.department) !== normText(dbRow.department)) return false;
  if (normText(wbRow.post) !== normText(dbRow.post)) return false;
  return true;
}

/**
 * Fetch matching database rows in bounded parameterized batches.
 * Errors propagate cleanly (never silently treated as unmatched rows).
 */
async function fetchApplicationsByAppNo(uniqueAppNos, fetchFn) {
  const byAppNo = new Map();
  for (let i = 0; i < uniqueAppNos.length; i += DB_FETCH_BATCH_SIZE) {
    const chunk = uniqueAppNos.slice(i, i + DB_FETCH_BATCH_SIZE);
    const rows = fetchFn
      ? await fetchFn(chunk)
      : await getAll(
          `SELECT id, app_no, school, department, specialization, post, name,
                  elig_status, elig, data, created_at
           FROM applications
           WHERE app_no = ANY($1::text[])`,
          [chunk]
        );
    for (const r of rows) {
      if (!byAppNo.has(r.app_no)) byAppNo.set(r.app_no, []);
      byAppNo.get(r.app_no).push(r);
    }
  }
  return byAppNo;
}

/**
 * Reconcile imported workbook rows against PostgreSQL records and run Phase 1A/1B scrutiny.
 * Strictly read-only: never modifies applications, decisions, or Master Excel exports.
 */
export async function runScrutinyBatch({
  imported,
  cutoffDate,
  cycle = 'default',
  fetchByAppNo = null,
  deptCfgOverride = null,
  mappingOverrides = null,
  evidenceByAppNo = null,
}) {
  const cutoffUtc = parseStrictIsoDate(cutoffDate);
  if (!cutoffUtc) {
    const err = new Error('Invalid cutoffDate. Provide a valid calendar date in YYYY-MM-DD format.');
    err.status = 400;
    throw err;
  }
  const cutoffDateStr = cutoffUtc.toISOString().slice(0, 10);

  // Load ONE consistent department configuration for the entire batch
  const cfg = deptCfgOverride ? { depts: deptCfgOverride } : await getConfig();
  const deptCfg = cfg?.depts || { add: [], hide: [] };

  const wbRows = imported?.rows || [];
  const hasFailedCriteriaColumn = Boolean(imported?.hasFailedCriteriaColumn);

  // Collect valid non-duplicated application numbers for bounded batched DB lookup
  const eligibleForLookup = new Set();
  for (const r of wbRows) {
    const flagCodes = new Set((r.importFlags || []).map((f) => f.code));
    if (
      r.appNo &&
      !flagCodes.has('DUPLICATE_APP_NO') &&
      !flagCodes.has('MISSING_APP_NO') &&
      !flagCodes.has('FORMULA_CELL')
    ) {
      eligibleForLookup.add(r.appNo);
    }
  }

  const dbByAppNo = eligibleForLookup.size
    ? await fetchApplicationsByAppNo([...eligibleForLookup], fetchByAppNo)
    : new Map();

  const recordedTotals = { Eligible: 0, 'Not Eligible': 0, Review: 0, Unknown: 0 };
  const previewTotals = { Eligible: 0, 'Not Eligible': 0, 'Manual Review': 0 };
  const failureCategories = emptyFailureCategories();
  const frameworkCounts = {
    UGC: emptyFrameworkCounts(),
    AICTE: emptyFrameworkCounts(),
  };

  let matched = 0;
  let evaluated = 0;
  let unavailable = 0;
  let needsReview = 0;
  let discrepancies = 0;

  const outputRows = [];

  for (const wbRow of wbRows) {
    const canonical = wbRow.workbook?.canonicalStatus || 'Unknown';
    recordedTotals[canonical] = (recordedTotals[canonical] || 0) + 1;

    const reviewFlags = new Set();
    const importWarnings = (wbRow.importFlags || []).map((f) => f.message);
    for (const f of wbRow.importFlags || []) {
      reviewFlags.add(f.code);
    }

    const flagCodes = new Set((wbRow.importFlags || []).map((f) => f.code));
    const cannotLookup =
      !wbRow.appNo ||
      flagCodes.has('DUPLICATE_APP_NO') ||
      flagCodes.has('MISSING_APP_NO') ||
      flagCodes.has('FORMULA_CELL');

    const wbPayload = {
      status: wbRow.workbook.status,
      canonicalStatus: canonical,
      reasons: wbRow.workbook.reasons,
      reasonExplanations: explainWorkbookOnlyReasons(wbRow.workbook.reasons),
    };

    if (isRemovedSchool(wbRow.school)) {
      reviewFlags.add('SCHOOL_REMOVED');
      importWarnings.push('School of Education, IKS and Yoga (SEIY) has been removed from recruitment.');
      unavailable += 1;
      needsReview += 1;
      outputRows.push({
        rowNumber: wbRow.rowNumber,
        appNo: wbRow.appNo || '',
        name: wbRow.workbookName || '',
        school: wbRow.school || '',
        department: wbRow.department || '',
        specialization: wbRow.specialization || '',
        post: wbRow.post || '',
        match: 'removed',
        appDetailId: null,
        workbook: wbPayload,
        stored: null,
        preview: null,
        comparison: {
          status: 'unavailable',
          statusVsWorkbook: 'unavailable',
          statusVsStored: 'unavailable',
          reasons: 'unavailable',
          hasDiscrepancy: false,
          newlyIdentifiedKeys: [],
          resolvedKeys: [],
          inapplicableHistorical: [],
          unverifiedWorkbookLabels: [],
          suppressedScoreReasons: [],
        },
        reviewFlags: [...reviewFlags],
        importWarnings,
      });
      continue;
    }

    if (cannotLookup) {
      unavailable += 1;
      needsReview += 1;
      outputRows.push({
        rowNumber: wbRow.rowNumber,
        appNo: wbRow.appNo || '',
        name: wbRow.workbookName || '',
        school: wbRow.school || '',
        department: wbRow.department || '',
        specialization: wbRow.specialization || '',
        post: wbRow.post || '',
        match: 'invalid',
        appDetailId: null,
        workbook: wbPayload,
        stored: null,
        preview: null,
        comparison: {
          status: 'unavailable',
          statusVsWorkbook: 'unavailable',
          statusVsStored: 'unavailable',
          reasons: 'unavailable',
          hasDiscrepancy: false,
          newlyIdentifiedKeys: [],
          resolvedKeys: [],
          inapplicableHistorical: [],
          unverifiedWorkbookLabels: [],
          suppressedScoreReasons: [],
        },
        reviewFlags: [...reviewFlags],
        importWarnings,
      });
      continue;
    }

    const candidates = dbByAppNo.get(wbRow.appNo) || [];
    if (candidates.length === 0) {
      reviewFlags.add('NO_VERIFIED_MATCH');
      unavailable += 1;
      needsReview += 1;
      outputRows.push({
        rowNumber: wbRow.rowNumber,
        appNo: wbRow.appNo,
        name: wbRow.workbookName || '',
        school: wbRow.school,
        department: wbRow.department,
        specialization: wbRow.specialization,
        post: wbRow.post,
        match: 'unmatched',
        appDetailId: null,
        workbook: wbPayload,
        stored: null,
        preview: null,
        comparison: {
          status: 'unavailable',
          statusVsWorkbook: 'unavailable',
          statusVsStored: 'unavailable',
          reasons: 'unavailable',
          hasDiscrepancy: false,
          newlyIdentifiedKeys: [],
          resolvedKeys: [],
          inapplicableHistorical: [],
          unverifiedWorkbookLabels: [],
          suppressedScoreReasons: [],
        },
        reviewFlags: [...reviewFlags],
        importWarnings,
      });
      continue;
    }

    if (candidates.length > 1) {
      reviewFlags.add('AMBIGUOUS_DB_MATCH');
      unavailable += 1;
      needsReview += 1;
      outputRows.push({
        rowNumber: wbRow.rowNumber,
        appNo: wbRow.appNo,
        name: wbRow.workbookName || '',
        school: wbRow.school,
        department: wbRow.department,
        specialization: wbRow.specialization,
        post: wbRow.post,
        match: 'conflict',
        appDetailId: null,
        workbook: wbPayload,
        stored: null,
        preview: null,
        comparison: {
          status: 'unavailable',
          statusVsWorkbook: 'unavailable',
          statusVsStored: 'unavailable',
          reasons: 'unavailable',
          hasDiscrepancy: false,
          newlyIdentifiedKeys: [],
          resolvedKeys: [],
          inapplicableHistorical: [],
          unverifiedWorkbookLabels: [],
          suppressedScoreReasons: [],
        },
        reviewFlags: [...reviewFlags],
        importWarnings,
      });
      continue;
    }

    const dbRow = candidates[0];
    if (!isScopeCompatible(wbRow, dbRow)) {
      // Do NOT disclose the conflicting DB record's name, data, or stored result
      reviewFlags.add('CONFLICTING_RECORD_SCOPE');
      unavailable += 1;
      needsReview += 1;
      outputRows.push({
        rowNumber: wbRow.rowNumber,
        appNo: wbRow.appNo,
        name: wbRow.workbookName || '',
        school: wbRow.school,
        department: wbRow.department,
        specialization: wbRow.specialization,
        post: wbRow.post,
        match: 'conflict',
        appDetailId: null,
        workbook: wbPayload,
        stored: null,
        preview: null,
        comparison: {
          status: 'unavailable',
          statusVsWorkbook: 'unavailable',
          statusVsStored: 'unavailable',
          reasons: 'unavailable',
          hasDiscrepancy: false,
          newlyIdentifiedKeys: [],
          resolvedKeys: [],
          inapplicableHistorical: [],
          unverifiedWorkbookLabels: [],
          suppressedScoreReasons: [],
        },
        reviewFlags: [...reviewFlags],
        importWarnings,
      });
      continue;
    }

    // Verified unambiguous match!
    matched += 1;
    const rawData = typeof dbRow.data === 'string' ? JSON.parse(dbRow.data) : dbRow.data;
    const rawStoredElig = typeof dbRow.elig === 'string' ? JSON.parse(dbRow.elig) : dbRow.elig || {};

    const storedView = {
      status: dbRow.elig_status || 'Unknown',
      track: rawStoredElig.track || null,
      criteria: sanitizeStoredCriteria(rawStoredElig),
    };

    const preview = evaluateScrutiny(rawData, {
      cutoffDate: cutoffDateStr,
      cycle,
      school: dbRow.school,
      department: dbRow.department,
      specialization: dbRow.specialization,
      post: dbRow.post,
      deptCfg,
      mappingOverride: mappingOverrides?.[wbRow.appNo] || null,
      evidence: evidenceByAppNo?.[wbRow.appNo] || {},
    });

    evaluated += 1;
    previewTotals[preview.status] = (previewTotals[preview.status] || 0) + 1;
    failureCategories[preview.failureCategory] += 1;
    frameworkCounts.UGC[preview.frameworks.UGC.status] += 1;
    frameworkCounts.AICTE[preview.frameworks.AICTE.status] += 1;

    if (preview.coverageStatus === 'unresolved') reviewFlags.add('UNMAPPED_PROGRAMME');
    if (preview.combinationReview) reviewFlags.add('COMBINATION_POLICY_REVIEW');
    if (preview.status === 'Manual Review') reviewFlags.add('MANUAL_REVIEW_REQUIRED');
    if (!hasFailedCriteriaColumn) reviewFlags.add('WORKBOOK_REASONS_ABSENT');

    preview.reasonSummary = buildReasonSummary(preview);

    const comparison = buildComparison({
      workbook: wbPayload,
      stored: storedView,
      preview,
      hasFailedCriteriaColumn,
    });

    if (comparison.hasDiscrepancy) discrepancies += 1;
    if (comparison.unverifiedWorkbookLabels.length > 0) reviewFlags.add('UNVERIFIED_WORKBOOK_LABEL');
    if (reviewFlags.size > 0) needsReview += 1;

    outputRows.push({
      rowNumber: wbRow.rowNumber,
      appNo: dbRow.app_no,
      name: dbRow.name || wbRow.workbookName || '',
      school: dbRow.school,
      department: dbRow.department,
      specialization: dbRow.specialization || '',
      post: dbRow.post,
      match: 'matched',
      appDetailId: dbRow.id,
      workbook: wbPayload,
      stored: storedView,
      preview,
      comparison,
      reviewFlags: [...reviewFlags],
      importWarnings,
    });
  }

  return {
    advisory: true,
    cutoffDate: cutoffDateStr,
    policyId: POLICY_ID,
    ruleIdentifier: FULL_RULE_IDENTIFIER,
    researchScoreNote: EXCLUDED_RESEARCH_SCORE_NOTE,
    warnings: imported?.warnings || [],
    summary: {
      rows: wbRows.length,
      matched,
      evaluated,
      unavailable,
      unmatched: unavailable,
      needsReview,
      discrepancies,
      recorded: recordedTotals,
      preview: previewTotals,
      failureCategories,
      frameworkCounts,
    },
    rows: outputRows,
  };
}

/**
 * Evaluate a single stored database application against UGC/AICTE scrutiny rules.
 * Strictly read-only and never returns PAN, Aadhaar, email, mobile, or raw form JSON.
 */
export async function runSingleApplicationScrutiny({
  applicationId,
  cutoffDate = null,
  cycle = 'default',
  deptCfgOverride = null,
}) {
  const id = Number(applicationId);
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error('Invalid application id.');
    err.status = 400;
    throw err;
  }

  const effectiveCutoff = cutoffDate || new Date().toISOString().slice(0, 10);
  const cutoffUtc = parseStrictIsoDate(effectiveCutoff);
  if (!cutoffUtc) {
    const err = new Error('Invalid cutoffDate. Provide a valid calendar date in YYYY-MM-DD format.');
    err.status = 400;
    throw err;
  }
  const cutoffDateStr = cutoffUtc.toISOString().slice(0, 10);

  const dbRow = await getOne(
    `SELECT id, app_no, school, department, specialization, post, name,
            elig_status, elig, data, created_at
     FROM applications
     WHERE id = $1`,
    [id]
  );
  if (!dbRow) {
    const err = new Error('Application not found.');
    err.status = 404;
    throw err;
  }

  const cfg = deptCfgOverride ? { depts: deptCfgOverride } : await getConfig();
  const deptCfg = cfg?.depts || { add: [], hide: [] };

  const rawData = typeof dbRow.data === 'string' ? JSON.parse(dbRow.data) : dbRow.data;
  const rawStoredElig = typeof dbRow.elig === 'string' ? JSON.parse(dbRow.elig) : dbRow.elig || {};

  const storedView = {
    status: dbRow.elig_status || 'Unknown',
    track: rawStoredElig.track || null,
    criteria: sanitizeStoredCriteria(rawStoredElig),
  };

  const preview = evaluateScrutiny(rawData, {
    cutoffDate: cutoffDateStr,
    cycle,
    school: dbRow.school,
    department: dbRow.department,
    specialization: dbRow.specialization,
    post: dbRow.post,
    deptCfg,
  });

  const reviewFlags = [];
  if (preview.coverageStatus === 'unresolved') reviewFlags.push('UNMAPPED_PROGRAMME');
  if (preview.combinationReview) reviewFlags.push('COMBINATION_POLICY_REVIEW');
  if (preview.status === 'Manual Review') reviewFlags.push('MANUAL_REVIEW_REQUIRED');
  preview.reasonSummary = buildReasonSummary(preview);

  const comparison = buildComparison({
    workbook: null,
    stored: storedView,
    preview,
    hasFailedCriteriaColumn: false,
  });

  const schoolId = resolveSchoolId(dbRow.school) || dbRow.school;
  const schoolObj = SCHOOLS.find((s) => s.id === schoolId);

  return {
    advisory: true,
    cutoffDate: cutoffDateStr,
    policyId: POLICY_ID,
    ruleIdentifier: FULL_RULE_IDENTIFIER,
    researchScoreNote: EXCLUDED_RESEARCH_SCORE_NOTE,
    application: {
      id: dbRow.id,
      appNo: dbRow.app_no,
      name: dbRow.name || '',
      school: dbRow.school,
      schoolName: schoolObj?.name || dbRow.school,
      department: dbRow.department,
      specialization: dbRow.specialization || '',
      post: dbRow.post,
      eligStatus: dbRow.elig_status || 'Unknown',
      createdAt: dbRow.created_at,
    },
    stored: storedView,
    preview,
    comparison,
    reviewFlags,
  };
}
