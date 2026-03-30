export type EvaluationDepartmentDefinition = {
  value: string
  code: string
  label: string
  departmentHead: string
  shortLabel: string
  delta: number
}

export const UNIVERSITY_DEPARTMENT_DEFINITIONS: EvaluationDepartmentDefinition[] = [
  {
    value: 'CBA',
    code: 'CBA',
    label: 'College of Business and Accountancy',
    departmentHead: 'Mr. Lucilito Atillo',
    shortLabel: 'Business & Accountancy',
    delta: 0.02,
  },
  {
    value: 'CCS',
    code: 'CCS',
    label: 'College of Computer Studies',
    departmentHead: 'Dr. Janette Tanquis',
    shortLabel: 'Computer Studies',
    delta: 0.18,
  },
  {
    value: 'CCJ',
    code: 'CCJ',
    label: 'College of Criminal Justice / Criminology',
    departmentHead: 'Mr. Paulino V. Pioquinto',
    shortLabel: 'Criminal Justice',
    delta: -0.12,
  },
  {
    value: 'CCA',
    code: 'CCA',
    label: 'College of Customs Administration',
    departmentHead: 'Mr. Richmond Linao',
    shortLabel: 'Customs Admin',
    delta: -0.06,
  },
  {
    value: 'NURSING',
    code: 'NURSING',
    label: 'College of Nursing',
    departmentHead: 'Dr. Carmen P. Villarante',
    shortLabel: 'Nursing',
    delta: 0.14,
  },
  {
    value: 'CTE',
    code: 'CTE',
    label: 'College of Teacher Education',
    departmentHead: 'Ms. Elna Ballista Sabornido',
    shortLabel: 'Teacher Education',
    delta: 0.06,
  },
  {
    value: 'CTH',
    code: 'CTH',
    label: 'College of Tourism and Hospitality',
    departmentHead: 'Dr. Grayfield T. Bajao',
    shortLabel: 'Tourism & Hospitality',
    delta: -0.03,
  },
  {
    value: 'ENG',
    code: 'ENG',
    label: 'Engineering',
    departmentHead: 'Engr. Roland B. Fernandez',
    shortLabel: 'Engineering',
    delta: 0.1,
  },
  {
    value: 'JHS',
    code: 'JHS',
    label: 'Junior High School',
    departmentHead: 'Ms. Gloria P. Deniega',
    shortLabel: 'Junior High',
    delta: -0.1,
  },
  {
    value: 'MARITIME',
    code: 'MARITIME',
    label: 'Maritime',
    departmentHead: 'Capt. Efren G. Caballes',
    shortLabel: 'Maritime',
    delta: -0.01,
  },
  {
    value: 'SHS',
    code: 'SHS',
    label: 'Senior High School',
    departmentHead: 'Dr. Danielita Patindol',
    shortLabel: 'Senior High',
    delta: -0.07,
  },
].sort((left, right) => left.label.localeCompare(right.label))
