import asyncio
import uuid
from sqlalchemy import text
from app.core.database import AsyncSessionLocal
from app.services.inventory_schema import ensure_inventory_imports_schema

async def upgrade_inventory_workflow():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang nâng cấp CSDL Quản lý Tồn kho, Đơn đặt hàng & Sổ sách nhập kho...")
        try:
            # 1. Tạo bảng chi tiết đơn hàng order_items
            await db.execute(text("""
                CREATE TABLE IF NOT EXISTS order_items (
                    id UUID PRIMARY KEY,
                    order_id UUID NOT NULL,
                    product_id UUID NOT NULL,
                    quantity INT NOT NULL DEFAULT 1,
                    price NUMERIC(15, 2) NOT NULL DEFAULT 0
                );
            """))

            # 2. Bổ sung cột stock_deducted để đảm bảo mỗi đơn chỉ trừ kho đúng 1 lần
            await db.execute(text("""
                ALTER TABLE orders 
                ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN DEFAULT FALSE;
            """))

            # Đánh dấu các đơn cũ đã giao/đã hủy trước đây để tránh trừ nhầm
            await db.execute(text("""
                UPDATE orders 
                SET stock_deducted = TRUE 
                WHERE status IN ('SHIPPING', 'DELIVERED', 'CANCELLED');
            """))

            # 3. Dùng chung sổ nhập kho cho hàng hóa và hóa đơn GTGT.
            await ensure_inventory_imports_schema(db)

            # 4. Đồng bộ dữ liệu chi tiết cho các đơn PAID/PENDING cũ chưa có order_items (nếu khớp giá)
            res_orders = await db.execute(text("""
                SELECT o.id, o.amount 
                FROM orders o
                LEFT JOIN order_items oi ON o.id = oi.order_id
                WHERE oi.id IS NULL AND o.status IN ('PAID', 'PENDING') AND o.amount > 0;
            """))
            orphan_orders = res_orders.mappings().all()
            for ord_row in orphan_orders:
                res_prod = await db.execute(text("""
                    SELECT id, price FROM products WHERE price = :amt LIMIT 1;
                """), {"amt": ord_row["amount"]})
                prod = res_prod.mappings().first()
                if prod:
                    await db.execute(text("""
                        INSERT INTO order_items (id, order_id, product_id, quantity, price)
                        VALUES (CAST(:id AS UUID), CAST(:oid AS UUID), CAST(:pid AS UUID), 1, :price);
                    """), {
                        "id": str(uuid.uuid4()),
                        "oid": str(ord_row["id"]),
                        "pid": str(prod["id"]),
                        "price": prod["price"]
                    })

            await db.commit()
            print("✅ Đã nâng cấp CSDL Tồn kho & Sổ sách nhập hàng thành công!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi nâng cấp CSDL: {e}")

if __name__ == "__main__":
    asyncio.run(upgrade_inventory_workflow())