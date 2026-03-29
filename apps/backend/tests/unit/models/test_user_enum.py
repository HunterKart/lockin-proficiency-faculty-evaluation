from app.models.user import User, UserStatus


def test_user_status_enum_uses_lowercase_values() -> None:
    status_column = User.__table__.c.status
    enum_type = status_column.type

    assert enum_type.enums == [member.value for member in UserStatus]
