from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
import uuid

from app.core.database import get_db
from app.core.security import verify_password, get_password_hash, create_access_token

router = APIRouter()


# Schema kiểm tra dữ liệu đầu vào
class RegisterSchema(BaseModel):
    email: EmailStr
    password: str
    full_name: str
    phone: str


class LoginSchema(BaseModel):
    email: EmailStr
    password: str


@router.post("/register")
async def register(payload: RegisterSchema, db: AsyncSession = Depends(get_db)):
    try:
        # Kiểm tra email tồn tại
        check_sql = text("SELECT id FROM users WHERE LOWER(email) = LOWER(:email);")
        res = await db.execute(check_sql, {"email": payload.email.strip()})
        if res.first():
            raise HTTPException(status_code=400, detail="Email này đã được đăng ký!")

        # Lấy role_id kiểu INTEGER của 'USER' (mặc định 2 nếu bảng roles chưa có dòng khớp)
        role_res = await db.execute(
            text("SELECT id FROM roles WHERE UPPER(COALESCE(role_code, '')) = 'USER' ORDER BY id ASC LIMIT 1;")
        )
        role_row = role_res.mappings().first()
        role_id = int(role_row["id"]) if role_row and role_row.get("id") is not None else 2

        user_id = str(uuid.uuid4())
        hashed_pw = get_password_hash(payload.password)

        insert_sql = text("""
            INSERT INTO users (id, email, password_hash, full_name, phone_number, role_id)
            VALUES (CAST(:id AS UUID), :email, :pw, :name, :phone, CAST(:role_id AS INTEGER));
        """)
        await db.execute(insert_sql, {
            "id": user_id,
            "email": payload.email.strip(),
            "pw": hashed_pw,
            "name": payload.full_name.strip(),
            "phone": payload.phone.strip(),
            "role_id": role_id,
        })
        await db.commit()

        return {"success": True, "message": "Đăng ký tài khoản thành công!"}

    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi đăng ký: {str(e)}")


@router.post("/login")
async def login(payload: LoginSchema, db: AsyncSession = Depends(get_db)):
    try:
        sql = text("""
            SELECT
                u.id,
                u.email,
                u.password_hash,
                u.full_name,
                u.phone_number,
                COALESCE(UPPER(r.role_code), 'USER') AS role
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            WHERE LOWER(u.email) = LOWER(:email);
        """)
        res = await db.execute(sql, {"email": payload.email.strip()})
        user = res.mappings().first()

        if not user or not verify_password(payload.password, user["password_hash"]):
            raise HTTPException(status_code=400, detail="Email hoặc mật khẩu không chính xác")

        user_role = str(user["role"] or "USER").upper()
        access_token = create_access_token(data={"sub": str(user["id"]), "role": user_role})

        return {
            "success": True,
            "access_token": access_token,
            "token_type": "bearer",
            "user": {
                "id": str(user["id"]),
                "email": user["email"],
                "full_name": user["full_name"],
                "phone": user["phone_number"],
                "role": user_role
            }
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi đăng nhập: {str(e)}")