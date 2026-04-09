from fastapi import APIRouter

from app.api.v1.endpoints import (
    academic,
    admin_email,
    admin_tickets,
    auth,
    evaluations,
    evaluations_analysis,
    evaluations_analysis_results,
    faculty_directory,
    geo,
    health,
    me_evaluations,
    notifications,
    public_contact,
    public_manual_signup,
    public_university_admin_invitations,
    public_university_registration,
    reports,
    super_admin_dashboard,
    super_admin_notifications,
    super_admin_registration_requests,
    super_admin_universities,
    university_admin_access_codes,
    university_admin_university_setup,
    university_admin_users,
    users,
)

api_router = APIRouter()

api_router.include_router(health.router)
api_router.include_router(public_contact.router)
api_router.include_router(geo.router)
api_router.include_router(public_university_admin_invitations.router)
api_router.include_router(public_university_registration.router)
api_router.include_router(public_manual_signup.router)
api_router.include_router(auth.router)
api_router.include_router(admin_email.router)
api_router.include_router(academic.router)
api_router.include_router(evaluations.router)
api_router.include_router(evaluations_analysis.router)
api_router.include_router(evaluations_analysis_results.router)
api_router.include_router(faculty_directory.router)
api_router.include_router(reports.router)
api_router.include_router(me_evaluations.router)
api_router.include_router(notifications.router)
api_router.include_router(users.router)
api_router.include_router(admin_tickets.router)
api_router.include_router(super_admin_registration_requests.router)
api_router.include_router(super_admin_universities.router)
api_router.include_router(super_admin_dashboard.router)
api_router.include_router(super_admin_notifications.router)
api_router.include_router(university_admin_access_codes.router)
api_router.include_router(university_admin_university_setup.router)
api_router.include_router(university_admin_users.router)
