import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal

async def fix_orders_table():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang bổ sung các cột còn thiếu cho bảng orders...")
        try:
            # 1. Tạo bảng orders nếu chưa có
            await db.execute(text("""
                CREATE TABLE IF NOT EXISTS orders (
                    id UUID PRIMARY KEY,
                    customer_name VARCHAR(255) NOT NULL,
                    phone_number VARCHAR(50) NOT NULL,
                    shipping_address TEXT NOT NULL,
                    amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
                    status VARCHAR(50) DEFAULT 'PENDING',
                    carrier_name VARCHAR(100) DEFAULT 'Giao Hàng Nhanh (GHN)',
                    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                );
            """))

            # 2. Bổ sung các cột nếu bảng đã tồn tại từ trước nhưng thiếu cột
            alter_queries = [
                "ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_name VARCHAR(255) DEFAULT 'Khách hàng';",
                "ALTER TABLE orders ADD COLUMN IF NOT EXISTS phone_number VARCHAR(50) DEFAULT '';",
                "ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_address TEXT DEFAULT '';",
                "ALTER TABLE orders ADD COLUMN IF NOT EXISTS amount NUMERIC(15, 2) NOT NULL DEFAULT 0;",
                "ALTER TABLE orders ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'PENDING';",
                "ALTER TABLE orders ADD COLUMN IF NOT EXISTS carrier_name VARCHAR(100) DEFAULT 'Giao Hàng Nhanh (GHN)';",
                "ALTER TABLE orders ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;"
            ]

            for q in alter_queries:
                await db.execute(text(q))

            await db.commit()
            print("✅ Đã cập nhật xong cấu trúc bảng orders!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi cập nhật bảng orders: {e}")

if __name__ == "__main__":
    asyncio.run(fix_orders_table())