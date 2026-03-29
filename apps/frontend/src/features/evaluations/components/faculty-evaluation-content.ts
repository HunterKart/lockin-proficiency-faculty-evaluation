export type FacultyEvaluationSection = {
  id: string
  title: string
  weight: number
  criteria: readonly string[]
}

export const LIKERT_SCALE_OPTIONS = [
  { value: 1, label: 'Strongly Disagree' },
  { value: 2, label: 'Disagree' },
  { value: 3, label: 'Neutral' },
  { value: 4, label: 'Agree' },
  { value: 5, label: 'Strongly Agree' },
] as const

export const FACULTY_EVALUATION_SECTIONS: readonly FacultyEvaluationSection[] = [
  {
    id: 'preparation',
    title: 'Preparation',
    weight: 15,
    criteria: [
      'Provides a copy of the syllabus/course guide/lesson guide and relevant instructional materials beforehand for the students to prepare and study in advance.',
      'Organize course contents through modules, chapters and units.',
      'Provides calendar of activities at the start of the semester or on a monthly or weekly basis to guide on their course activities and requirements.',
      'Presents expectations and university standard grading system and policies.',
      'Presents course policies and classroom procedures.',
    ],
  },
  {
    id: 'teaching-learning-process',
    title: 'Teaching and Learning Process',
    weight: 35,
    criteria: [
      'Checks attendance and punctuality regularly.',
      'Presents the intended learning outcomes (ILO) before the start of the class.',
      'Facilitates the review of the previous learning and relates it to the present lesson.',
      'Demonstrates mastery of the course content.',
      'Integrates current developments or research findings into the discussions.',
      'Explains difficult terms, concepts, or problems in simpler terms.',
      'Ensures that the teaching and learning activities are aligned with the intended learning outcomes.',
      'Encourages students to participate through interesting learning activities or thought-provoking questions.',
      'Exposes students to a variety of teaching strategies that are appropriately tailored to individual learning levels.',
      'Utilizes appropriate online and offline applications and/or multimedia resources to enhance the teaching-learning process.',
      'Adapts to the learning pace of the students.',
      'Relates the contents and activities of the course to real-life situations.',
      'Encourages students to collaborate with one another and with the teacher.',
      'Provides students opportunities to engage in active learning (i.e., peer review, interactive simulations, web research, problem/project-based learning and multimedia presentations).',
      'Entertains questions and gives appropriate responses.',
      'Handles inappropriate discussions or other unacceptable behaviors.',
      'Explains assignments and their corresponding due dates.',
    ],
  },
  {
    id: 'assessment',
    title: 'Assessment',
    weight: 25,
    criteria: [
      "Assesses students' understanding through varied assessment methods (i.e., paper and pencil tests, performance tasks, recitations, etc.).",
      'Returns corrected/rated outputs when necessary.',
      "Provides timely feedback to students' outputs and performances.",
      'Explains to students the scoring rubrics or criteria to be used in rating assignments, projects, performance tasks, recitations, and other activities.',
      'Gives formative assessments to provide students with opportunities to practice the concepts and skills.',
      'Gives summative assessments, such as but not limited to major exams, projects, portfolios, and presentations.',
      "Keeps track of students' progress through appropriate record-keeping systems or mechanisms.",
      'Gives midterm and final grades on time based on the school calendar.',
    ],
  },
  {
    id: 'learning-environment',
    title: 'Learning Environment',
    weight: 10,
    criteria: [
      'Ensures that the classroom/environment is clean and conducive for learning.',
      'Manages classroom structure to engage students individually and in groups.',
      "Addresses students' needs, cultural and gender diversity.",
      'Establishes safe and secure learning environments to enhance learning.',
      'Maintains learning environments that promote fairness, respect, and care.',
      'Uses LMS to manage learning activities and to supplement learning to ensure continuity in times of face-to-face class disruptions.',
      'Provides consultation hours for students.',
    ],
  },
  {
    id: 'teachers-professionalism',
    title: "Teacher's Professionalism",
    weight: 15,
    criteria: [
      'Starts and ends classes on time.',
      'Attends classes regularly.',
      'Appears neat, well-groomed and dresses appropriately for the class.',
      'Has a well-modulated and audible voice, proper intonation, appropriate facial expressions and body gestures as seen during classes.',
      'Refrains from using foul and vulgar words both spoken and written at all times.',
      "Shows respect, care and concern for students' welfare.",
      'Shows passion, enthusiasm and excitement in communicating with students.',
      'Treats class members/learners/students equitably and respectfully.',
      "Responds constructively to the students' questions, opinions and other inputs.",
      'Upholds confidentiality at all times and refrains from sharing sensitive information (i.e., grades, contact information, address, etc.) to other members of the class.',
      'Respects privacy and observes class schedule or appropriate time for correspondence.',
      'Encourages mutual respect among students.',
    ],
  },
]

export const REQUIRED_OPEN_ENDED_QUESTION = 'What are your general comments to the teacher?'

export type FlattenedFacultyCriterion = {
  criterionNumber: number
  id: string
  sectionId: string
  text: string
}

export function flattenFacultyEvaluationCriteria(
  sections: readonly FacultyEvaluationSection[],
): FlattenedFacultyCriterion[] {
  let criterionNumber = 0

  return sections.flatMap((section) =>
    section.criteria.map((text, index) => {
      criterionNumber += 1
      return {
        criterionNumber,
        id: `${section.id}-${index + 1}`,
        sectionId: section.id,
        text,
      }
    }),
  )
}
