import asyncio
from sqlalchemy import text
from app.core.database import AsyncSessionLocal
from app.services.inventory_schema import ensure_inventory_imports_schema

async def upgrade_import_tax_schema():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang khởi tạo CSDL Quy trình Nhập hàng & Hóa đơn Thuế Mua Vào...")
        try:
            # 1. Bổ sung cột status vào bảng products (Mặc định các sp cũ là PUBLISHED)
            await db.execute(text("""
                ALTER TABLE products 
                ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'PUBLISHED';
            """))

            # 2. Lưu hóa đơn đầu vào trong sổ nhập kho hợp nhất.
            await ensure_inventory_imports_schema(db)

            await db.commit()
            print("✅ Cập nhật CSDL Quy trình Nhập hàng & Thuế thành công!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi CSDL: {e}")

if __name__ == "__main__":
    asyncio.run(upgrade_import_tax_schema())