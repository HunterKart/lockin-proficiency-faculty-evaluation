"""Repository for SuperAdmin operations."""
from typing import List, Optional

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import or_, and_

from app.db.models.user import SuperAdmin
from app.db.models.university import UniversityRegistrationRequest, University, UniversityRegistrationRequestStatusHistory
from app.schemas.superadmin import SuperAdminCreate, SuperAdminUpdate


async def get_super_admin_by_username(db: AsyncSession, username: str) -> Optional[SuperAdmin]:
    """
    Get a super admin by username.
    
    Args:
        db: Database session
        username: Username to search for
        
    Returns:
        SuperAdmin object if found, None otherwise
    """
    query = select(SuperAdmin).where(SuperAdmin.username == username)
    result = await db.execute(query)
    return result.scalars().first()


async def get_super_admin_by_email(db: AsyncSession, email: str) -> Optional[SuperAdmin]:
    """
    Get a super admin by email.
    
    Args:
        db: Database session
        email: Email to search for
        
    Returns:
        SuperAdmin object if found, None otherwise
    """
    query = select(SuperAdmin).where(SuperAdmin.email == email)
    result = await db.execute(query)
    return result.scalars().first()


async def get_super_admin_by_id(db: AsyncSession, super_admin_id: int) -> Optional[SuperAdmin]:
    """
    Get a super admin by ID.
    
    Args:
        db: Database session
        super_admin_id: ID of the super admin to retrieve
        
    Returns:
        SuperAdmin object if found, None otherwise
    """
    query = select(SuperAdmin).where(SuperAdmin.super_admin_id == super_admin_id)
    result = await db.execute(query)
    return result.scalars().first()


async def get_all_super_admins(db: AsyncSession) -> List[SuperAdmin]:
    """
    Get all super admins.
    
    Args:
        db: Database session
        
    Returns:
        List of SuperAdmin objects
    """
    query = select(SuperAdmin)
    result = await db.execute(query)
    return result.scalars().all()


async def create_super_admin(db: AsyncSession, super_admin: SuperAdminCreate) -> SuperAdmin:
    """
    Create a new super admin.
    
    Args:
        db: Database session
        super_admin: SuperAdminCreate object with super admin details
        
    Returns:
        Created SuperAdmin object
    """
    db_super_admin = SuperAdmin(
        username=super_admin.username,
        email=super_admin.email,
        password_hash=super_admin.password_hash,
        super_admin_pin_code=super_admin.super_admin_pin_code,
        last_name=super_admin.last_name,
        first_name=super_admin.first_name,
        middle_name=super_admin.middle_name,
        profile_photo_path=super_admin.profile_photo_path,
        status=super_admin.status,
        is_active=True
    )
    db.add(db_super_admin)
    await db.commit()
    await db.refresh(db_super_admin)
    return db_super_admin


async def update_super_admin(db: AsyncSession, super_admin_id: int, super_admin: SuperAdminUpdate) -> Optional[SuperAdmin]:
    """
    Update an existing super admin.
    
    Args:
        db: Database session
        super_admin_id: ID of the super admin to update
        super_admin: SuperAdminUpdate object with updated super admin details
        
    Returns:
        Updated SuperAdmin object if found, None otherwise
    """
    db_super_admin = await get_super_admin_by_id(db, super_admin_id)
    if not db_super_admin:
        return None
    
    update_data = super_admin.dict(exclude_unset=True)
    for key, value in update_data.items():
        setattr(db_super_admin, key, value)
    
    await db.commit()
    await db.refresh(db_super_admin)
    return db_super_admin


async def update_super_admin_status(db: AsyncSession, super_admin_id: int, status: str) -> Optional[SuperAdmin]:
    """
    Update super admin status.
    
    Args:
        db: Database session
        super_admin_id: ID of the super admin to update
        status: New status
        
    Returns:
        Updated SuperAdmin object if found, None otherwise
    """
    db_super_admin = await get_super_admin_by_id(db, super_admin_id)
    if not db_super_admin:
        return None
    
    db_super_admin.status = status
    await db.commit()
    await db.refresh(db_super_admin)
    return db_super_admin


async def update_super_admin_last_login(db: AsyncSession, super_admin_id: int) -> Optional[SuperAdmin]:
    """
    Update super admin last login time to current time.
    
    Args:
        db: Database session
        super_admin_id: ID of the super admin to update
        
    Returns:
        Updated SuperAdmin object if found, None otherwise
    """
    from datetime import datetime
    
    db_super_admin = await get_super_admin_by_id(db, super_admin_id)
    if not db_super_admin:
        return None
    
    db_super_admin.last_login = datetime.now()
    await db.commit()
    await db.refresh(db_super_admin)
    return db_super_admin
