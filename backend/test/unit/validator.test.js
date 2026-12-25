import test from 'node:test';
import assert from 'node:assert/strict';
import { validateApplication } from '../../src/validators/application.schema.js';
import { emptyFormConfig, sanitizeConfig } from '../../src/services/formConfig.service.js';

const edu = (pct = 75, degree = 'M.Tech.') => ({
  degree,
  discipline: 'CSE',
  institute: 'COEP',
  university: 'SPPU',
  board: 'MSBSHSE',
  year: 2010,
  marks: pct,
  outOf: 100,
  percentage: pct,
  class: 'First Class',
});

const validPayload = (over = {}) => ({
  school: 'SET',
  department: 'Computer Science',
  post: 'Associate Professor',
  personal: {
    firstName: 'Asha',
    middleName: '',
    surname: 'Kulkarni',
    fullName: 'Asha Kulkarni',
    dob: '1985-05-10',
    mobile1: '9876543210',
    mobile2: '',
    email: 'asha@example.com',
    religion: 'Hindu',
    category: 'Open',
    caste: '',
    pan: 'ABCDE1234F',
    aadhaar: '123412341234',
    addressCorr: 'Pune',
    addressPerm: 'Pune',
  },
  education: {
    ssc: edu(85),
    hsc: edu(82),
    ug: edu(74, 'B.Tech.'),
    pg: edu(78, 'M.Tech.'),
    phd: { status: 'Awarded', subject: 'CS', institute: 'IIT', university: 'IIT', awardDate: '2017-06-01' },
    netSet: { status: 'None', year: '' },
  },
  experience: [
    { type: 'Teaching', designation: 'Assistant Professor', organization: 'COEP', orgType: 'College', from: '2015-01-01', to: '2020-01-01', current: false },
  ],
  publications: {
    journal: { scopus: 8, wos: 2, ugc: 1, nonIndexed: 0 },
    conference: { intl: { count: 2, scopus: true, scopusCount: 2 }, national: { count: 0, scopus: false, scopusCount: '' } },
    quartile: { q1: 1, q2: 2, q3: 0, q4: 0 },
    uniqueQualifyingJournals: 9,
    citations: 100,
    hIndex: 6,
    i10Index: 4,
    scholarLink: 'https://scholar.google.com/example',
  },
  projects: [{ title: 'AI Lab', organization: 'DST', level: 'National', amount: 500000, durationMonths: 24, role: 'PI' }],
  patents: [{ title: 'Sensor', type: 'Product', origin: 'Indian', status: 'Granted', commercialized: 'No' }],
  responsibilities: [{ portfolio: 'HoD', organization: 'COEP', from: '2020', to: '2022' }],
  custom: {},
  ...over,
});

test('valid payload passes Zod + domain validation', () => {
  const res = validateApplication(validPayload(), emptyFormConfig());
  assert.equal(res.valid, true, JSON.stringify(res.errors));
  assert.equal(res.errors.length, 0);
});

test('rejects null / malformed payloads cleanly without throwing', () => {
  assert.equal(validateApplication(null, emptyFormConfig()).valid, false);
  assert.equal(validateApplication([], emptyFormConfig()).valid, false);
});

test('enforces ug/pg degree, marks <= outOf, netSet year, and nested arrays', () => {
  const bad = validPayload();
  bad.education.ug.degree = '';
  bad.education.pg.marks = 120;
  bad.education.pg.outOf = 100;
  bad.education.netSet = { status: 'NET', year: '' };
  bad.experience = [{ type: 'InvalidType', designation: 'Professor', organization: '', orgType: 'BadOrg', from: '2022-01-01', to: '2020-01-01' }];
  bad.projects = [{ title: '', organization: '', level: 'Mars', amount: -5, durationMonths: 0 }];
  bad.patents = [{ title: 'P', type: 'Other', typeOther: '', origin: 'Indian', status: 'Filed', commercialized: 'Yes', commercializationDetails: '' }];
  bad.responsibilities = [{ portfolio: '', organization: '' }];
  bad.publications.scholarLink = 'javascript:alert(1)';
  bad.publications.journal.scopus = -1;

  const res = validateApplication(bad, emptyFormConfig());
  assert.equal(res.valid, false);
  const text = res.errors.join(' | ');
  assert.match(text, /UG – Degree/);
  assert.match(text, /marks obtained cannot exceed/);
  assert.match(text, /NET \/ SET \/ SLET: year/);
  assert.match(text, /Experience 1: invalid type/);
  assert.match(text, /Experience 1: "To" date cannot be before "From" date/);
  assert.match(text, /Project 1: amount/);
  assert.match(text, /Patent 1: please specify the type/);
  assert.match(text, /Patent 1: commercialisation details/);
  assert.match(text, /Responsibility 1: portfolio/);
  assert.match(text, /Google Scholar link/);
  assert.match(text, /Journal Scopus/);
  assert.ok(res.errorSteps.includes(2));
  assert.ok(res.errorSteps.includes(3));
  assert.ok(res.errorSteps.includes(4));
  assert.ok(res.errorSteps.includes(5));
});

test('rejects removed SEIY school and forces UGC general track for SSM/SHSS/SDA custom departments', () => {
  const seiyRes = validateApplication(validPayload({ school: 'SEIY', department: 'Sanskrit' }), emptyFormConfig());
  assert.equal(seiyRes.valid, false);
  assert.ok(seiyRes.errors.some((e) => /Invalid school\/department/i.test(e)));

  const badAdd = sanitizeConfig({
    depts: { add: [{ school: 'SEIY', name: 'New Dept', track: 'general' }], hide: [] },
  });
  assert.ok(badAdd.error);

  const forcedUgc = sanitizeConfig({
    depts: {
      add: [
        { school: 'SSM', name: 'Applied Physics', track: 'engineering' },
        { school: 'SHSS', name: 'Sociology', track: 'engineering' },
        { school: 'SDA', name: 'Animation', track: 'engineering' },
        { school: 'SET', name: 'Civil Engineering', track: 'engineering' },
      ],
      hide: ['SEIY|Sanskrit'],
    },
  });
  assert.equal(forcedUgc.error, undefined);
  const byName = Object.fromEntries(forcedUgc.config.depts.add.map((d) => [d.name, d.track]));
  assert.equal(byName['Applied Physics'], 'general');
  assert.equal(byName['Sociology'], 'general');
  assert.equal(byName['Animation'], 'general');
  assert.equal(byName['Civil Engineering'], 'engineering');
  assert.deepEqual(forcedUgc.config.depts.hide, []);
});
