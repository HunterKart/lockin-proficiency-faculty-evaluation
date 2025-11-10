import { apiClient } from '@/api/client'

export type CountryOption = {
  code: string
  name: string
}

export type StateOption = {
  id: number
  code: string | null
  name: string
}

export type CityOption = {
  id: number
  name: string
}

export async function getCountries(): Promise<CountryOption[]> {
  const response = await apiClient.get<CountryOption[]>('/api/v1/geo/countries')
  return response.data
}

export async function getStatesByCountry(countryIso2: string): Promise<StateOption[]> {
  const response = await apiClient.get<StateOption[]>(`/api/v1/geo/countries/${countryIso2}/states`)
  return response.data
}

export async function getCitiesByState(
  countryIso2: string,
  stateIso2: string,
  options: { stateId?: number | null; query?: string } = {},
): Promise<CityOption[]> {
  const params = new URLSearchParams()
  if (options.stateId != null) {
    params.set('stateId', String(options.stateId))
  }
  if (options.query) {
    params.set('q', options.query)
  }
  const queryString = params.toString()
  const path = `/api/v1/geo/countries/${countryIso2}/states/${stateIso2 || '_none_'}/cities`
  const response = await apiClient.get<CityOption[]>(queryString ? `${path}?${queryString}` : path)
  return response.data
}

export async function getCitiesByCountry(
  countryIso2: string,
  options: { query?: string } = {},
): Promise<CityOption[]> {
  const params = new URLSearchParams()
  if (options.query) {
    params.set('q', options.query)
  }
  const path = `/api/v1/geo/countries/${countryIso2}/cities`
  const response = await apiClient.get<CityOption[]>(
    params.size > 0 ? `${path}?${params.toString()}` : path,
  )
  return response.data
}
