"""API endpoints for superadmin user management."""
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query, Path, Body, UploadFile, File, Form

from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps_superadmin import get_current_super_admin
from app.core.security import get_password_hash
from app.db.repositories.user_management import (
    get_users_by_university, 
    count_users_by_university,
    create_user,
    update_user,
    update_user_status,
    delete_user,
    process_bulk_import
)
from app.db.repositories.school_terms import SchoolTermRepository
from app.db.repositories.activity_logs import log_super_admin_activity
from app.db.session import get_db
from app.db.models.user import SuperAdmin
from app.schemas.superadmin import UserOut, UserCreate, UserUpdate, UserCreateBulk, UserStatusUpdate, BulkImportResult


router = APIRouter()


@router.get("/universities/{university_id}/users", response_model=Dict[str, Any])
async def get_users(
    university_id: int = Path(..., description="University ID"),
    role: Optional[str] = Query(None, description="Filter by user role"),
    status: Optional[str] = Query(None, description="Filter by user status"),
    search: Optional[str] = Query(None, description="Search term for name, email or ID"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(10, ge=1, le=100, description="Items per page"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get users from a specific university with filtering and pagination.
    """
    # Calculate offset from page and page_size
    offset = (page - 1) * page_size
    
    # Build filters dictionary
    filters = {}
    if role:
        filters["role"] = role
    if status:
        filters["status"] = status
    if search:
        filters["search_term"] = search
    
    # Get users
    users = await get_users_by_university(
        db,
        university_id=university_id,
        filters=filters,
        offset=offset,
        limit=page_size
    )
    
    # Get total count for pagination
    total = await count_users_by_university(
        db,
        university_id=university_id,
        filters=filters
    )
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "user_list_view",
        f"Super admin {super_admin.username} viewed users list for university ID: {university_id}"
    )
    
    return {
        "items": users,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": (total + page_size - 1) // page_size  # Ceiling division
    }


@router.post("/universities/{university_id}/users", response_model=UserOut)
async def create_new_user(
    university_id: int = Path(..., description="University ID"),
    user_data: UserCreate = Body(...),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> UserOut:
    """
    Create a new user.
    """
    # Ensure university_id in path matches the one in the request body
    if user_data.university_id != university_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="University ID in path does not match the one in the request body"
        )
    
    # Hash the password
    password_hash = get_password_hash(user_data.password)
    
    try:
        # Create the user (now returns a dictionary with all user data including roles)
        user_dict = await create_user(db, user_data, password_hash)
        
        # Log the activity
        await log_super_admin_activity(
            db,
            super_admin.super_admin_id,
            "user_create",
            f"Super admin {super_admin.username} created user {user_dict['username']} in university ID: {university_id}"
        )
    except ValueError as e:
        # Handle duplicate user errors
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e)
        )
    
    return user_dict


@router.post("/universities/{university_id}/users/bulk-import", response_model=BulkImportResult)
async def bulk_import_users(
    university_id: int = Path(..., description="University ID"),
    file: UploadFile = File(..., description="CSV file with user data"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> BulkImportResult:
    """
    Import users in bulk from a CSV file.
    """
    # Read CSV file content
    csv_content = await file.read()
    csv_content_str = csv_content.decode("utf-8")
    
    # Process the bulk import
    result = await process_bulk_import(
        db,
        university_id=university_id,
        csv_content=csv_content_str,
        hash_password_func=get_password_hash
    )
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "user_bulk_import",
        f"Super admin {super_admin.username} imported {result['success_count']} users with {result['error_count']} errors in university ID: {university_id}"
    )
    
    return result


@router.post("/import-csv")
async def import_csv(
    file: UploadFile = File(...),
    import_type: str = Form(...),
    university_id: int = Form(...),
    school_term_id: Optional[int] = Form(None),
    department_id: Optional[int] = Form(None),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
):
    """
    Universal CSV import for superadmin - same as admin but with university selection.
    """
    if not file.filename.endswith('.csv'):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File must be a CSV file"
        )
    
    if import_type != 'universal_import':
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only universal_import is supported"
        )
    
    # Validate department_id if provided
    if department_id:
        from app.db.models.department import MajorDepartment
        from sqlalchemy import select
        department = await db.execute(
            select(MajorDepartment).where(
                MajorDepartment.major_department_id == department_id,
                MajorDepartment.university_id == university_id
            )
        )
        if not department.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Department with ID {department_id} not found"
            )
    
    try:
        # Import the same logic as admin import but with university_id parameter
        from app.api.v1.endpoints.admin_periods import import_csv as admin_import_csv
        from app.db.models.user import User
        
        # Create a mock current_user object with the university_id
        class MockUser:
            def __init__(self, university_id):
                self.university_id = university_id
        
        mock_user = MockUser(university_id)
        
        # Call the admin import function with the mock user
        result = await admin_import_csv(
            file=file,
            import_type=import_type,
            school_term_id=school_term_id,
            department_id=department_id,
            db=db,
            current_user=mock_user
        )
        
        # Log the activity
        await log_super_admin_activity(
            db,
            super_admin.super_admin_id,
            "universal_import",
            f"Super admin {super_admin.username} imported {result['imported_count']} records with {result['errors_count']} errors for university ID: {university_id}"
        )
        
        return result
        
    except Exception as e:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Import failed: {str(e)}"
        )


@router.get("/universities/{university_id}/terms")
async def get_university_terms(
    university_id: int = Path(..., description="University ID"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
):
    """
    Get school terms for a specific university.
    """
    try:
        terms = await SchoolTermRepository.get_all(db, university_id)
        return terms
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to fetch school terms: {str(e)}"
        )


@router.get("/universities/{university_id}/departments")
async def get_university_departments(
    university_id: int = Path(..., description="University ID"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
):
    """
    Get departments for a specific university.
    """
    try:
        from app.db.models.department import MajorDepartment
        from sqlalchemy import select
        
        departments_query = select(
            MajorDepartment.major_department_id,
            MajorDepartment.name,
            MajorDepartment.acronym
        ).where(MajorDepartment.university_id == university_id).order_by(MajorDepartment.name)
        
        departments_result = await db.execute(departments_query)
        departments = [
            {
                "major_department_id": row.major_department_id,
                "name": row.name,
                "acronym": row.acronym
            }
            for row in departments_result.fetchall()
        ]
        
        return departments
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to fetch departments: {str(e)}"
        )


@router.put("/users/{user_id}", response_model=UserOut)
async def update_user_info(
    user_id: int = Path(..., description="User ID"),
    user_update: UserUpdate = Body(...),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> UserOut:
    """
    Update user information.
    """
    # Convert Pydantic model to dict
    update_data = user_update.dict(exclude_unset=True)
    
    # Update user
    user = await update_user(db, user_id, update_data)
    
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found"
        )
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "user_update",
        f"Super admin {super_admin.username} updated information for user ID {user_id}"
    )
    
    return user

@router.patch("/users/{user_id}/status", response_model=UserOut)
async def update_user_status_endpoint(
    user_id: int = Path(..., description="User ID"),
    status_update: UserStatusUpdate = Body(...),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> UserOut:
    """
    Update a user's status.
    """
    # Update user status
    user = await update_user_status(db, user_id, status_update.status)
    
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found"
        )
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "user_status_update",
        f"Super admin {super_admin.username} updated status of user ID {user_id} to {status_update.status}"
    )
    
    return user

@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user_endpoint(
    user_id: int = Path(..., description="User ID"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> None:
    """
    Permanently delete a user.
    """
    # Delete the user
    result = await delete_user(db, user_id)
    
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found or could not be deleted"
        )
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "user_delete",
        f"Super admin {super_admin.username} permanently deleted user ID {user_id}"
    )
    
    return None
