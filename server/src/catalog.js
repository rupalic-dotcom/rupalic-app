// Single source of truth for schools / departments / posts. Served to the UI via /api/catalog.
// track: which eligibility rule-set applies to the department (see config.js)
const eng = (name) => ({ name, track: 'engineering' });
const sci = (name) => ({ name, track: 'general' });

export const SCHOOLS = [
  {
    id: 'SET', name: 'School of Engineering and Technology',
    departments: [
      eng('Computer Science'), eng('Electronics and Communication'),
      sci('Mathematics'), sci('Physics'), // M.Sc. disciplines: ME/MTech rule not applicable (confirm with Registrar)
      eng('Electrical Engineering'), eng('Mechanical Engineering'),
    ],
  },
  {
    id: 'SSM', name: 'School of Science and Mathematics',
    departments: [sci('Computer Science'), sci('Bioinformatics'), sci('Data Science'), sci('Biotechnology')],
  },
  {
    id: 'SBM', name: 'School of Business and Management',
    departments: [{
      name: 'MBA', track: 'general',
      specializations: ['Finance', 'HR', 'Marketing', 'Operations and Supply Chain Management'],
    }],
  },
  {
    id: 'SHSS', name: 'School of Humanities and Social Sciences',
    departments: [sci('Psychology'), sci('Economics'), sci('Public Policy')],
  },
  {
    id: 'SDA', name: 'School of Design and Art',
    departments: [
      {
        name: 'Design', track: 'general',
        specializations: ['Interior Space and Furniture Design', 'User Experience Design', 'Product Design',
          'Visual Communication Design', 'Animation Design'],
      },
      sci('Film Making'),
    ],
  },
  {
    id: 'SEIY', name: 'School of Education, IKS and Yoga',
    departments: [sci('Sanskrit'), sci('IKS'), sci('Yoga'), sci('German')],
  },
];

export const RELIGIONS = ['Hindu', 'Muslim', 'Christian', 'Sikh', 'Buddhist', 'Jain', 'Parsi', 'Jewish', 'Other', 'Prefer not to say'];
// caste: needs caste certificate + validity | ncl: non-creamy layer certificate may be uploaded (optional)
export const CATEGORIES = [
  { name: 'Open' },
  { name: 'SC', caste: true }, { name: 'ST', caste: true },
  { name: 'VJ/DT (NT-A)', caste: true, ncl: true }, { name: 'NT-B', caste: true, ncl: true }, { name: 'NT-C', caste: true, ncl: true }, { name: 'NT-D', caste: true, ncl: true },
  { name: 'OBC', caste: true, ncl: true }, { name: 'SBC', caste: true, ncl: true },
];

export const POSTS = ['Assistant Professor', 'Associate Professor', 'Professor'];

// Departments added / hidden by the administrator (Form settings). Set at startup and whenever the settings change.
let extra = { add: [], hide: [] };
export const setDeptConfig = (d) => { extra = { add: d?.add || [], hide: d?.hide || [] }; };
export function allSchools(includeHidden = false) {
  return SCHOOLS.map((s) => ({
    ...s,
    departments: [...s.departments, ...extra.add.filter((x) => x.school === s.id).map((x) => ({ name: x.name, track: x.track === 'engineering' ? 'engineering' : 'general', ...(x.specializations?.length ? { specializations: x.specializations } : {}), added: true }))]
      .filter((d) => includeHidden || !extra.hide.includes(`${s.id}|${d.name}`)),
  }));
}
export function findDept(schoolId, deptName) {
  const s = allSchools(true).find((x) => x.id === schoolId);
  const d = s?.departments.find((x) => x.name === deptName);
  return { school: s, dept: d };
}
export const isHidden = (schoolId, deptName) => extra.hide.includes(`${schoolId}|${deptName}`);
