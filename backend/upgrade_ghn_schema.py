import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal

async def upgrade_ghn():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang cập nhật cấu trúc CSDL cho Giao Hàng Nhanh (GHN)...")
        try:
            await db.execute(text("""
                ALTER TABLE orders
                ADD COLUMN IF NOT EXISTS ghn_status VARCHAR(50),
                ADD COLUMN IF NOT EXISTS expected_delivery_time VARCHAR(100),
                ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN DEFAULT FALSE;
            """))
            await db.commit()
            print("✅ Cập nhật CSDL GHN thành công!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi cập nhật CSDL: {e}")

if __name__ == "__main__":
    asyncio.run(upgrade_ghn())