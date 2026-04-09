let registrationPromise: Promise<void> | null = null

export function loadWordCloudChart(): Promise<void> {
  if (registrationPromise) {
    return registrationPromise
  }

  registrationPromise = import('./register')
    .then(() => undefined)
    .catch((error: unknown) => {
      registrationPromise = null
      throw error
    })

  return registrationPromise
}
