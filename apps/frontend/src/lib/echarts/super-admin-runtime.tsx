import type { EChartsReactProps } from 'echarts-for-react/lib/types'
import ReactEChartsCore from 'echarts-for-react/lib/core'

import { echarts } from '@/lib/echarts/super-admin-instance'

export default function SuperAdminReactECharts(props: EChartsReactProps) {
  return <ReactEChartsCore echarts={echarts} {...props} />
}
