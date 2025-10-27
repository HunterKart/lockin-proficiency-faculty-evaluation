"""Repository for university registrations operations."""
from typing import List, Optional, Dict, Any
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import update, and_, func

from app.db.models.university import University, UniversityRegistrationRequest, UniversityRegistrationRequestStatusHistory


async def get_university_requests(
    db: AsyncSession,
    status: Optional[str] = None,
    offset: int = 0,
    limit: Optional[int] = None
) -> List[UniversityRegistrationRequest]:
    """
    Get all university registration requests, with optional filters and pagination.
    
    Args:
        db: Database session
        status: Filter by request status
        offset: Number of records to skip
        limit: Maximum number of records to return
        
    Returns:
        List of UniversityRegistrationRequest objects
    """
    query = select(UniversityRegistrationRequest)
    
    if status:
        query = query.where(UniversityRegistrationRequest.status == status)
    
    # Order by submission date (newest first)
    query = query.order_by(UniversityRegistrationRequest.submitted_at.desc())
    
    if offset > 0:
        query = query.offset(offset)
    
    if limit is not None:
        query = query.limit(limit)
    
    result = await db.execute(query)
    return result.scalars().all()


async def get_university_request_by_id(
    db: AsyncSession,
    request_id: int
) -> Optional[UniversityRegistrationRequest]:
    """
    Get a university registration request by ID.
    
    Args:
        db: Database session
        request_id: ID of the registration request
        
    Returns:
        UniversityRegistrationRequest object if found, None otherwise
    """
    query = select(UniversityRegistrationRequest).where(UniversityRegistrationRequest.registration_request_id == request_id)
    result = await db.execute(query)
    return result.scalars().first()


async def create_university_request(
    db: AsyncSession,
    request_data: Dict[str, Any]
) -> UniversityRegistrationRequest:
    """
    Create a new university registration request.
    
    Args:
        db: Database session
        request_data: Dictionary with registration request data
        
    Returns:
        Created UniversityRegistrationRequest object
    """
    db_request = UniversityRegistrationRequest(
        university_name=request_data.university_name,
        acronym=request_data.acronym,
        street=request_data.street,
        barangay=request_data.barangay,
        city=request_data.city,
        province=request_data.province,
        postal_code=request_data.postal_code,
        region=request_data.region,
        contact_email=request_data.contact_email,
        contact_person_name=request_data.contact_person_name,
        contact_person_position=request_data.contact_person_position,
        contact_person_email=request_data.contact_person_email,
        status='submitted',
        is_active=True
    )
    
    db.add(db_request)
    await db.commit()
    await db.refresh(db_request)
    
    return db_request


async def update_university_request_status(
    db: AsyncSession,
    request_id: int,
    new_status: str,
    changed_by_user_id: int,
    note: Optional[str] = None
) -> Optional[UniversityRegistrationRequest]:
    """
    Update the status of a university registration request.
    
    Args:
        db: Database session
        request_id: ID of the registration request
        new_status: New status to set
        changed_by_user_id: ID of the user/admin who changed the status
        note: Optional note about the status change
        
    Returns:
        Updated UniversityRegistrationRequest object if found, None otherwise
    """
    # Get the request
    request = await get_university_request_by_id(db, request_id)
    
    if not request:
        return None
    
    old_status = request.status
    
    # Update date fields based on status
    now = datetime.now()
    updates = {
        "status": new_status
    }
    
    if new_status == "in review":
        updates["reviewed_at"] = now
    elif new_status == "approved":
        updates["approved_at"] = now
    elif new_status == "rejected":
        updates["rejected_at"] = now
    
    # Update the request
    stmt = (
        update(UniversityRegistrationRequest)
        .where(UniversityRegistrationRequest.registration_request_id == request_id)
        .values(**updates)
    )
    await db.execute(stmt)
    
    # Create status history entry
    history = UniversityRegistrationRequestStatusHistory(
        registration_request_id=request_id,
        old_status=old_status,
        new_status=new_status,
        changed_by_user_id=changed_by_user_id,
        note=note
    )
    db.add(history)
    
    await db.commit()
    await db.refresh(request)
    
    return request


async def create_university_from_request(
    db: AsyncSession,
    request_id: int
) -> Optional[University]:
    """
    Create a university record from an approved registration request.
    
    Args:
        db: Database session
        request_id: ID of the approved registration request
        
    Returns:
        Created University object if successful, None otherwise
    """
    # Get the request
    request = await get_university_request_by_id(db, request_id)
    
    if not request or request.status != "approved":
        return None
    
    # Check if university already exists
    query = select(University).where(University.registration_request_id == request_id)
    result = await db.execute(query)
    existing = result.scalars().first()
    
    if existing:
        return existing
    
    # Create university
    university = University(
        name=request.university_name,
        acronym=request.acronym,
        street=request.street,
        barangay=request.barangay,
        city=request.city,
        province=request.province,
        postal_code=request.postal_code,
        region=request.region,
        contact_email=request.contact_email,
        status="active",
        registration_request_id=request_id,
        is_active=True
    )
    
    db.add(university)
    await db.commit()
    await db.refresh(university)
    
    return university


async def get_all_universities(
    db: AsyncSession,
    status: Optional[str] = "active",
    offset: int = 0,
    limit: Optional[int] = None
) -> List[University]:
    """
    Get all universities, with optional filters and pagination.
    
    Args:
        db: Database session
        status: Filter by university status (default "active")
        offset: Number of records to skip
        limit: Maximum number of records to return
        
    Returns:
        List of University objects
    """
    query = select(University)
    
    if status:
        query = query.where(University.status == status)
    
    # Order by name
    query = query.order_by(University.name)
    
    if offset > 0:
        query = query.offset(offset)
    
    if limit is not None:
        query = query.limit(limit)
    
    result = await db.execute(query)
    return result.scalars().all()


async def count_universities(
    db: AsyncSession,
    status: Optional[str] = None
) -> int:
    """
    Count total universities with optional filter.
    
    Args:
        db: Database session
        status: Filter by university status
        
    Returns:
        Count of universities
    """
    query = select(func.count()).select_from(University)
    
    if status:
        query = query.where(University.status == status)
    
    result = await db.execute(query)
    return result.scalar()