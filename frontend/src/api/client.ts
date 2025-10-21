import axios from 'axios'

const baseURL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'

export const apiClient = axios.create({
  baseURL,
  withCredentials: true,
})

apiClient.interceptors.request.use((config) => {
  // Future auth tokens can be appended here.
  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    // Re-throw to allow calling hooks to handle errors explicitly.
    return Promise.reject(error)
  },
)
