from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
import jwt
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.core.security import SECRET_KEY, ALGORITHM

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)


async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db)
):
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Thiếu Token xác thực. Vui lòng đăng nhập!"
        )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Token không chứa ID người dùng")

        sql = text("""
            SELECT
                u.id,
                u.email,
                u.full_name,
                COALESCE(UPPER(r.role_code), 'USER') AS role
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            WHERE u.id = CAST(:id AS UUID);
        """)
        res = await db.execute(sql, {"id": user_id})
        user = res.mappings().first()

        if not user:
            raise HTTPException(status_code=401, detail="Người dùng không tồn tại")

        user_dict = dict(user)
        user_dict["id"] = str(user_dict["id"])
        return user_dict
    except HTTPException:
        raise
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token hết hạn hoặc không hợp lệ"
        )


def require_roles(allowed_roles: list):
    normalized_allowed = {str(r).upper() for r in allowed_roles}

    async def role_checker(
        token: str = Depends(oauth2_scheme),
        db: AsyncSession = Depends(get_db)
    ):
        if not token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Vui lòng đăng nhập để thực hiện thao tác này!"
            )
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            user_id = payload.get("sub")
            if not user_id:
                raise HTTPException(status_code=401, detail="Token không chứa ID người dùng")

            user_role = payload.get("role")

            if not user_role:
                sql = text("""
                    SELECT COALESCE(UPPER(r.role_code), 'USER') AS role
                    FROM users u
                    LEFT JOIN roles r ON u.role_id = r.id
                    WHERE u.id = CAST(:id AS UUID);
                """)
                res = await db.execute(sql, {"id": user_id})
                user_row = res.mappings().first()
                user_role = user_row["role"] if user_row else "USER"

            if str(user_role).upper() not in normalized_allowed:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Tài khoản không có quyền truy cập tính năng này!"
                )

            return {"sub": str(user_id), "role": str(user_role).upper()}
        except HTTPException:
            raise
        except jwt.PyJWTError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại!"
            )
        except Exception as e:
            raise HTTPException(status_code=401, detail=f"Lỗi xác thực: {str(e)}")

    return role_checker