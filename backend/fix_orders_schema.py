import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal

async def fix_orders_schema():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang cập nhật cấu trúc cột total_amount bảng orders...")
        try:
            # 1. Bổ sung các cột nếu chưa có
            await db.execute(text("ALTER TABLE orders ADD COLUMN IF NOT EXISTS total_amount NUMERIC(15, 2) DEFAULT 0;"))
            await db.execute(text("ALTER TABLE orders ADD COLUMN IF NOT EXISTS amount NUMERIC(15, 2) DEFAULT 0;"))
            await db.execute(text("ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_name VARCHAR(255) DEFAULT 'Khách hàng';"))
            await db.execute(text("ALTER TABLE orders ADD COLUMN IF NOT EXISTS phone_number VARCHAR(50) DEFAULT '';"))
            await db.execute(text("ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_address TEXT DEFAULT '';"))
            await db.execute(text("ALTER TABLE orders ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'PENDING';"))

            # 2. Bỏ ràng buộc NOT NULL của total_amount
            await db.execute(text("ALTER TABLE orders ALTER COLUMN total_amount DROP NOT NULL;"))

            await db.commit()
            print("✅ Đã sửa lỗi ràng buộc total_amount thành công!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi cập nhật CSDL: {e}")

if __name__ == "__main__":
    asyncio.run(fix_orders_schema())