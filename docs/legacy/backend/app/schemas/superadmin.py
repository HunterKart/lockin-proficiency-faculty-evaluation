"""Pydantic schemas for superadmin operations."""
from typing import Optional, List, Dict, Any, Union
from datetime import datetime, date
from pydantic import BaseModel, EmailStr, Field, validator, model_validator
import re


class SuperAdminToken(BaseModel):
    """Token schema for SuperAdmin authentication."""
    access_token: str
    token_type: str = "bearer"


class SuperAdminBase(BaseModel):
    """Base schema for SuperAdmin."""
    username: str
    email: EmailStr
    last_name: str
    first_name: str
    middle_name: Optional[str] = None
    profile_photo_path: Optional[str] = None
    status: str = "active"


class SuperAdminCreate(SuperAdminBase):
    """Schema for creating a SuperAdmin."""
    password: str
    super_admin_pin_code: str
    
    @validator("super_admin_pin_code")
    def validate_pin_code(cls, v):
        if not re.match(r"^\d{6}$", v):
            raise ValueError("PIN code must be exactly 6 digits")
        return v
    
    password_hash: Optional[str] = None


class SuperAdminUpdate(BaseModel):
    """Schema for updating a SuperAdmin."""
    username: Optional[str] = None
    email: Optional[EmailStr] = None
    last_name: Optional[str] = None
    first_name: Optional[str] = None
    middle_name: Optional[str] = None
    profile_photo_path: Optional[str] = None
    status: Optional[str] = None
    password: Optional[str] = None
    super_admin_pin_code: Optional[str] = None
    
    @validator("super_admin_pin_code")
    def validate_pin_code(cls, v):
        if v is not None and not re.match(r"^\d{6}$", v):
            raise ValueError("PIN code must be exactly 6 digits")
        return v


class SuperAdminOut(SuperAdminBase):
    """Schema for returning SuperAdmin information."""
    super_admin_id: int
    last_login: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    
    class Config:
        from_attributes = True


class UniversityRegistrationRequestBase(BaseModel):
    """Base schema for university registration requests."""
    university_name: str
    acronym: str
    street: Optional[str] = None
    barangay: str
    city: str
    province: Optional[str] = None
    postal_code: Optional[str] = None
    region: Optional[str] = None
    contact_email: EmailStr
    contact_person_name: str
    contact_person_position: str
    contact_person_email: EmailStr
    supporting_documents_path: Optional[str] = None
    initial_import_file_path: Optional[str] = None


class UniversityRegistrationRequestCreate(UniversityRegistrationRequestBase):
    """Schema for creating a university registration request."""
    pass


class UniversityRegistrationRequestUpdate(BaseModel):
    """Schema for updating a university registration request."""
    university_name: Optional[str] = None
    acronym: Optional[str] = None
    street: Optional[str] = None
    barangay: Optional[str] = None
    city: Optional[str] = None
    province: Optional[str] = None
    postal_code: Optional[str] = None
    region: Optional[str] = None
    contact_email: Optional[EmailStr] = None
    contact_person_name: Optional[str] = None
    contact_person_position: Optional[str] = None
    contact_person_email: Optional[EmailStr] = None
    supporting_documents_path: Optional[str] = None
    initial_import_file_path: Optional[str] = None


class UniversityRegistrationRequestOut(UniversityRegistrationRequestBase):
    """Schema for returning university registration request information."""
    registration_request_id: int
    status: str
    submitted_at: datetime
    reviewed_at: Optional[datetime] = None
    approved_at: Optional[datetime] = None
    rejected_at: Optional[datetime] = None
    
    class Config:
        from_attributes = True


class UniversityRegistrationStatusUpdate(BaseModel):
    """Schema for updating university registration status."""
    status: str
    note: Optional[str] = None
    
    @validator("status")
    def validate_status(cls, v):
        valid_statuses = {"submitted", "in review", "approved", "rejected", "cancelled"}
        if v not in valid_statuses:
            raise ValueError(f"Status must be one of: {', '.join(valid_statuses)}")
        return v


class UniversityStatusHistoryOut(BaseModel):
    """Schema for returning university registration status history."""
    status_history_id: int
    registration_request_id: int
    old_status: str
    new_status: str
    changed_by_user_id: int
    changed_at: datetime
    note: Optional[str] = None
    
    class Config:
        from_attributes = True


class ActivityLogCreate(BaseModel):
    """Schema for creating an activity log entry."""
    user_id: Optional[int] = None
    super_admin_id: Optional[int] = None
    activity_type: str
    activity_description: str
    
    @model_validator(mode='after')
    def check_user_or_super_admin(self) -> 'ActivityLogCreate':
        user_id = self.user_id
        super_admin_id = self.super_admin_id
        
        if user_id is None and super_admin_id is None:
            raise ValueError("Either user_id or super_admin_id must be provided")
        if user_id is not None and super_admin_id is not None:
            raise ValueError("Only one of user_id or super_admin_id should be provided")
        return self


class ActivityLogOut(BaseModel):
    """Schema for returning activity log information."""
    activity_log_id: int
    user_id: Optional[int] = None
    super_admin_id: Optional[int] = None
    activity_type: str
    activity_description: str
    created_at: datetime
    
    class Config:
        from_attributes = True


class ActivityLogFilter(BaseModel):
    """Schema for filtering activity logs."""
    user_id: Optional[int] = None
    super_admin_id: Optional[int] = None
    activity_type: Optional[str] = None
    date_from: Optional[date] = None
    date_to: Optional[date] = None


class UserRole(BaseModel):
    """Schema for user role."""
    role: str
    assigned_at: datetime
    is_active: bool
    
    class Config:
        from_attributes = True


class UserCreate(BaseModel):
    """Schema for creating a user."""
    university_id: int
    school_id: str
    username: str
    email: EmailStr
    password: str
    last_name: str
    first_name: str
    middle_name: Optional[str] = None
    profile_photo_path: Optional[str] = None
    status: str = "active"
    email_verified: bool = False
    roles: List[str]


class UserCreateBulk(BaseModel):
    """Schema for bulk creating users."""
    csv_content: str
    university_id: int


class UserOut(BaseModel):
    """Schema for returning user information."""
    user_id: int
    university_id: int
    school_id: str
    username: str
    email: EmailStr
    last_name: str
    first_name: str
    middle_name: Optional[str] = None
    profile_photo_path: Optional[str] = None
    status: str
    email_verified: bool
    last_login_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    roles: List[UserRole] = []
    
    class Config:
        from_attributes = True


class UserUpdate(BaseModel):
    """Schema for updating user information."""
    school_id: Optional[str] = None
    username: Optional[str] = None
    last_name: Optional[str] = None
    first_name: Optional[str] = None
    middle_name: Optional[str] = None
    status: Optional[str] = None
    roles: Optional[List[str]] = None
    
    @validator("status")
    def validate_status(cls, v):
        if v is not None:
            valid_statuses = {"active", "inactive", "archived", "locked", "suspended"}
            if v not in valid_statuses:
                raise ValueError(f"Status must be one of: {', '.join(valid_statuses)}")
        return v

class UserStatusUpdate(BaseModel):
    """Schema for updating user status."""
    status: str
    
    @validator("status")
    def validate_status(cls, v):
        valid_statuses = {"active", "inactive", "archived", "locked", "suspended"}
        if v not in valid_statuses:
            raise ValueError(f"Status must be one of: {', '.join(valid_statuses)}")
        return v


class BulkImportResult(BaseModel):
    """Schema for returning bulk import results."""
    success_count: int
    error_count: int
    errors: List[str]
    created_users: List[Dict[str, Any]]