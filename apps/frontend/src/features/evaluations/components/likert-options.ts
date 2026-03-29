import type { LikertScale } from '@/api/evaluations/templates'

export type LikertScaleOption = {
  value: number
  label: string
}

const SCALE_OPTIONS: Record<LikertScale, LikertScaleOption[]> = {
  '4_point': [
    { value: 1, label: 'Strongly disagree' },
    { value: 2, label: 'Disagree' },
    { value: 3, label: 'Agree' },
    { value: 4, label: 'Strongly agree' },
  ],
  '5_point': [
    { value: 1, label: 'Strongly disagree' },
    { value: 2, label: 'Disagree' },
    { value: 3, label: 'Neutral' },
    { value: 4, label: 'Agree' },
    { value: 5, label: 'Strongly agree' },
  ],
  '7_point': [
    { value: 1, label: 'Strongly disagree' },
    { value: 2, label: 'Disagree' },
    { value: 3, label: 'Somewhat disagree' },
    { value: 4, label: 'Neutral' },
    { value: 5, label: 'Somewhat agree' },
    { value: 6, label: 'Agree' },
    { value: 7, label: 'Strongly agree' },
  ],
}

export function getLikertScaleOptions(scale: LikertScale): LikertScaleOption[] {
  return SCALE_OPTIONS[scale]
}
