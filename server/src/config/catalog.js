// Single source of truth for schools, departments, categories, posts, and enums.
// Pure functions take deptCfg ({ add, hide }) explicitly so there is no hidden mutable global state.
const eng = (name) => ({ name, track: 'engineering' });
const sci = (name) => ({ name, track: 'general' });

export const SCHOOLS = [
  {
    id: 'SET',
    name: 'School of Engineering and Technology',
    departments: [
      eng('Computer Science'),
      eng('Electronics and Communication'),
      sci('Mathematics'),
      sci('Physics'), // M.Sc. disciplines: ME/MTech rule not applicable (confirm with Registrar)
      eng('Electrical Engineering'),
      eng('Mechanical Engineering'),
    ],
  },
  {
    id: 'SSM',
    name: 'School of Science and Mathematics',
    departments: [
      sci('Computer Science'),
      sci('Bioinformatics'),
      sci('Data Science'),
      sci('Biotechnology'),
    ],
  },
  {
    id: 'SBM',
    name: 'School of Business and Management',
    departments: [
      {
        name: 'MBA',
        track: 'general',
        specializations: [
          'Finance',
          'HR',
          'Marketing',
          'Operations and Supply Chain Management',
        ],
      },
    ],
  },
  {
    id: 'SHSS',
    name: 'School of Humanities and Social Sciences',
    departments: [sci('Psychology'), sci('Economics'), sci('Public Policy')],
  },
  {
    id: 'SDA',
    name: 'School of Design and Art',
    departments: [
      {
        name: 'Design',
        track: 'general',
        specializations: [
          'Interior Space and Furniture Design',
          'User Experience Design',
          'Product Design',
          'Visual Communication Design',
          'Animation Design',
        ],
      },
      sci('Film Making'),
    ],
  },
  {
    id: 'SEIY',
    name: 'School of Education, IKS and Yoga',
    departments: [sci('Sanskrit'), sci('IKS'), sci('Yoga'), sci('German')],
  },
];

export const RELIGIONS = [
  'Hindu',
  'Muslim',
  'Christian',
  'Sikh',
  'Buddhist',
  'Jain',
  'Parsi',
  'Jewish',
  'Other',
  'Prefer not to say',
];

// caste: needs caste certificate + validity | ncl: non-creamy layer certificate optional
export const CATEGORIES = [
  { name: 'Open' },
  { name: 'SC', caste: true },
  { name: 'ST', caste: true },
  { name: 'VJ/DT (NT-A)', caste: true, ncl: true },
  { name: 'NT-B', caste: true, ncl: true },
  { name: 'NT-C', caste: true, ncl: true },
  { name: 'NT-D', caste: true, ncl: true },
  { name: 'OBC', caste: true, ncl: true },
  { name: 'SBC', caste: true, ncl: true },
];

export const POSTS = ['Assistant Professor', 'Associate Professor', 'Professor'];
export const UG_DEGREES = [
  'B.E.',
  'B.Tech.',
  'B.Sc.',
  'B.A.',
  'B.Com.',
  'BBA',
  'B.Des.',
  'B.F.A.',
  'Other',
];
export const PG_DEGREES = [
  'M.E.',
  'M.Tech.',
  'M.Sc.',
  'M.A.',
  'MBA',
  'M.Des.',
  'M.Phil',
  'Other',
];
export const CLASSES = ['Distinction', 'First Class', 'Higher Second', 'Second Class', 'Pass'];
export const PHD_STATUSES = ['Awarded', 'Pursuing', 'None'];
export const NET_SET_STATUSES = ['None', 'NET', 'SET', 'SLET'];
export const EXP_TYPES = ['Teaching', 'Industry', 'Research'];
export const EXP_DESIGNATIONS = [
  'Professor',
  'Associate Professor',
  'Assistant Professor',
  'Lecturer',
  'Research Associate / Scientist',
  'Post-doctoral Fellow',
  'Industry role',
  'Other',
];
export const EXP_ORG_TYPES = [
  'University',
  'College',
  'Accredited Research Institution',
  'Industry',
  'Other',
];
export const PROJECT_LEVELS = ['Local', 'State', 'National', 'International'];
export const PROJECT_ROLES = ['PI', 'Co-PI', 'Investigator'];
export const PATENT_TYPES = ['Design', 'Product', 'Other'];
export const PATENT_ORIGINS = ['Indian', 'International'];
export const PATENT_STATUSES = ['Filed', 'Published', 'Granted'];

const EMPTY_DEPTS = { add: [], hide: [] };

export function allSchools(deptCfg = EMPTY_DEPTS, includeHidden = false) {
  const add = deptCfg?.add || [];
  const hide = deptCfg?.hide || [];
  return SCHOOLS.map((s) => ({
    ...s,
    departments: [
      ...s.departments,
      ...add
        .filter((x) => x.school === s.id)
        .map((x) => ({
          name: x.name,
          track: x.track === 'engineering' ? 'engineering' : 'general',
          ...(x.specializations?.length ? { specializations: x.specializations } : {}),
          added: true,
        })),
    ].filter((d) => includeHidden || !hide.includes(`${s.id}|${d.name}`)),
  }));
}

export function findDept(schoolId, deptName, deptCfg = EMPTY_DEPTS) {
  const school = allSchools(deptCfg, true).find((x) => x.id === schoolId);
  const dept = school?.departments.find((x) => x.name === deptName);
  return { school, dept };
}

export function isHidden(schoolId, deptName, deptCfg = EMPTY_DEPTS) {
  return (deptCfg?.hide || []).includes(`${schoolId}|${deptName}`);
}
