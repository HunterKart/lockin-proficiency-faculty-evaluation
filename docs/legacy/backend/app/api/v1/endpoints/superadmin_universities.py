"""API endpoints for superadmin university registration management."""
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query, Path, Body, UploadFile, File
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps_superadmin import get_current_super_admin
from app.db.repositories.university_registrations import (
    get_university_request_by_id,
    get_university_requests,
    create_university_request,
    update_university_request_status,
    create_university_from_request,
    get_all_universities,
    count_universities
)
from app.db.repositories.activity_logs import log_super_admin_activity
from app.db.repositories.users import get_user_by_id
from app.db.session import get_db
from app.db.models.user import SuperAdmin
from app.db.models.university import University
from app.schemas.superadmin import (
    UniversityRegistrationRequestOut,
    UniversityRegistrationRequestCreate,
    UniversityRegistrationStatusUpdate
)


router = APIRouter()


@router.get("/universities", response_model=Dict[str, Any])
async def get_universities_list(
    status: Optional[str] = Query(None, description="Filter by university status"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(10, ge=1, le=100, description="Items per page"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get all universities with filtering and pagination.
    """
    # Calculate offset
    offset = (page - 1) * page_size
    
    # Get universities
    universities = await get_all_universities(
        db,
        status=status,
        offset=offset,
        limit=page_size
    )
    
    # Get total count for pagination
    total = await count_universities(db, status=status)
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "university_list_view",
        f"Super admin {super_admin.username} viewed universities list"
    )
    
    # Transform university objects to include id and name for dropdown
    university_list = [
        {"id": university.university_id, "name": university.name}
        for university in universities
    ]
    
    return {
        "items": university_list,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": (total + page_size - 1) // page_size  # Ceiling division
    }


@router.get("/registration-requests", response_model=Dict[str, Any])
async def get_university_registration_requests(
    status: Optional[str] = Query(None, description="Filter by request status"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(10, ge=1, le=100, description="Items per page"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get university registration requests with filtering and pagination.
    """
    # Calculate offset
    offset = (page - 1) * page_size
    
    # Get requests
    requests = await get_university_requests(
        db,
        status=status,
        offset=offset,
        limit=page_size
    )
    
    # Get total count for pagination
    # For simplicity, we'll just fetch all requests and count them
    # In a real-world scenario, you'd use a COUNT query
    all_requests = await get_university_requests(db, status=status)
    total = len(all_requests)
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "registration_request_list_view",
        f"Super admin {super_admin.username} viewed university registration requests"
    )
    
    return {
        "items": requests,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": (total + page_size - 1) // page_size  # Ceiling division
    }


@router.get("/registration-requests/{request_id}", response_model=UniversityRegistrationRequestOut)
async def get_university_registration_request(
    request_id: int = Path(..., description="Registration request ID"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> UniversityRegistrationRequestOut:
    """
    Get a specific university registration request.
    """
    request = await get_university_request_by_id(db, request_id)
    
    if not request:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Registration request not found"
        )
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "registration_request_view",
        f"Super admin {super_admin.username} viewed registration request ID: {request_id}"
    )
    
    return request


@router.post("/registration-requests", response_model=UniversityRegistrationRequestOut)
async def create_university_registration_request_endpoint(
    request_data: UniversityRegistrationRequestCreate = Body(...),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> UniversityRegistrationRequestOut:
    """
    Create a new university registration request.
    """
    # Create the request
    request = await create_university_request(db, request_data)
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "registration_request_create",
        f"Super admin {super_admin.username} created registration request for {request_data.university_name}"
    )
    
    return request


@router.patch("/registration-requests/{request_id}/status", response_model=UniversityRegistrationRequestOut)
async def update_registration_status(
    request_id: int = Path(..., description="Registration request ID"),
    status_update: UniversityRegistrationStatusUpdate = Body(...),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> UniversityRegistrationRequestOut:
    """
    Update the status of a university registration request.
    """
    # Update the status
    updated_request = await update_university_request_status(
        db,
        request_id,
        status_update.status,
        super_admin.super_admin_id,
        status_update.note
    )
    
    if not updated_request:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Registration request not found"
        )
    
    # If status is 'approved', create a university record
    if status_update.status == "approved":
        university = await create_university_from_request(db, request_id)
        if not university:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Failed to create university from request"
            )
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "registration_status_update",
        f"Super admin {super_admin.username} updated status of request ID {request_id} to {status_update.status}"
    )
    
    return updated_request


@router.post("/registration-requests/{request_id}/upload-documents", response_model=Dict[str, str])
async def upload_supporting_documents(
    request_id: int = Path(..., description="Registration request ID"),
    file: UploadFile = File(..., description="Supporting documents file"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> Dict[str, str]:
    """
    Upload supporting documents for a registration request.
    """
    # Check if request exists
    request = await get_university_request_by_id(db, request_id)
    
    if not request:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Registration request not found"
        )
    
    # In a real implementation, you would:
    # 1. Save the file to a storage location (e.g., disk, S3)
    # 2. Update the request with the file path
    
    # For this example, we'll just pretend to save it
    file_path = f"uploads/registration_requests/{request_id}/{file.filename}"
    
    # Update the request with the file path (mock implementation)
    request.supporting_documents_path = file_path
    await db.commit()
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "document_upload",
        f"Super admin {super_admin.username} uploaded documents for request ID {request_id}"
    )
    
    return {"file_path": file_path}


@router.post("/registration-requests/{request_id}/upload-import-file", response_model=Dict[str, str])
async def upload_import_file(
    request_id: int = Path(..., description="Registration request ID"),
    file: UploadFile = File(..., description="Import data file (CSV/Excel)"),
    super_admin: SuperAdmin = Depends(get_current_super_admin),
    db: AsyncSession = Depends(get_db)
) -> Dict[str, str]:
    """
    Upload initial import file for a registration request.
    """
    # Check if request exists
    request = await get_university_request_by_id(db, request_id)
    
    if not request:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Registration request not found"
        )
    
    # In a real implementation, you would:
    # 1. Save the file to a storage location (e.g., disk, S3)
    # 2. Update the request with the file path
    # 3. Validate the file format
    
    # For this example, we'll just pretend to save it
    file_path = f"uploads/registration_requests/{request_id}/import/{file.filename}"
    
    # Update the request with the file path (mock implementation)
    request.initial_import_file_path = file_path
    await db.commit()
    
    # Log the activity
    await log_super_admin_activity(
        db,
        super_admin.super_admin_id,
        "import_file_upload",
        f"Super admin {super_admin.username} uploaded import file for request ID {request_id}"
    )
    
    return {"file_path": file_path}