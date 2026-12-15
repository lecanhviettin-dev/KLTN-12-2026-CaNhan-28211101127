import os
import uuid
from typing import Any, Dict, Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db

bearer_scheme = HTTPBearer(auto_error=False)


def _decode_jwt_token(token: str) -> Optional[Dict[str, Any]]:
    secret_key = (
        getattr(settings, "SECRET_KEY", None)
        or getattr(settings, "JWT_SECRET_KEY", None)
        or os.getenv("SECRET_KEY")
        or os.getenv("JWT_SECRET_KEY")
        or "super-secret-key-furniture-ai"
    )
    algorithm = (
        getattr(settings, "ALGORITHM", None)
        or getattr(settings, "JWT_ALGORITHM", None)
        or os.getenv("ALGORITHM")
        or "HS256"
    )

    try:
        from jose import jwt as jose_jwt
        return jose_jwt.decode(token, secret_key, algorithms=[algorithm])
    except ImportError:
        pass
    except Exception:
        return None

    try:
        import jwt as pyjwt
        return pyjwt.decode(token, secret_key, algorithms=[algorithm])
    except Exception:
        return None


async def require_authenticated_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    """
    Chặn khách vãng lai (chưa đăng nhập).
    Bắt buộc gửi header: Authorization: Bearer <access_token>
    """
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Vui lòng đăng nhập tài khoản thành viên để sử dụng tính năng này.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = _decode_jwt_token(credentials.credentials)
    if not payload or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user_id_raw = str(payload["sub"]).strip()
    try:
        user_uuid = str(uuid.UUID(user_id_raw))
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Thông tin định danh tài khoản không hợp lệ.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    res = await db.execute(
        text("""
            SELECT
                u.id,
                u.email,
                u.full_name,
                u.phone_number,
                COALESCE(UPPER(r.role_code), 'USER') AS role
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            WHERE u.id = CAST(:uid AS UUID)
            LIMIT 1;
        """),
        {"uid": user_uuid},
    )
    user_row = res.mappings().first()
    if not user_row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Tài khoản không tồn tại hoặc đã bị khóa. Vui lòng đăng nhập lại.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return {
        "id": str(user_row["id"]),
        "email": user_row["email"],
        "full_name": user_row["full_name"] or "Khách hàng",
        "phone": user_row["phone_number"] or "",
        "phone_number": user_row["phone_number"] or "",
        "role": (user_row["role"] or "USER").upper(),
    }