export const publicPaths = {
  home: '/',
  about: '/about',
  signup: '/signup',
  signupRegisterUniversity: '/signup/register-university',
  signupUniversityActivation: '/signup/university-activation/$token',
  signupUniversityAdminActivation: '/signup/university-admin-activation/$token',
  signupVerifyInvitation: '/signup/university/verify-invitation',
  signupAccountDetails: '/signup/university/account-details',
  signupSetPassword: '/signup/university/set-password',
  signupEmailVerification: '/signup/university/email-verification',
  signupSuccess: '/signup/university/success',
  signupUniversityMissing: '/signup/university/missing',
  signupUniversityRegister: '/signup/university/register',
  login: '/login',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  contact: '/contact',
} as const

export type PublicPathKey = keyof typeof publicPaths
