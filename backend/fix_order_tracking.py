import asyncio
import uuid
from sqlalchemy import text
from app.core.database import AsyncSessionLocal

async def upgrade_order_tracking():
    async with AsyncSessionLocal() as db:
        print("⏳ Đang nâng cấp CSDL Theo dõi tiến độ giao hàng...")
        try:
            # 1. Bổ sung thông tin vận đơn cho bảng orders
            await db.execute(text("""
                ALTER TABLE orders 
                ADD COLUMN IF NOT EXISTS tracking_code VARCHAR(50),
                ADD COLUMN IF NOT EXISTS carrier_name VARCHAR(100) DEFAULT 'Giao Hàng Nhanh (GHN)',
                ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
            """))

            await db.execute(text("""
                ALTER TABLE orders
                ALTER COLUMN carrier_name SET DEFAULT 'Giao Hàng Nhanh (GHN)';
            """))

            await db.execute(text("""
                UPDATE orders
                SET carrier_name = 'Giao Hàng Nhanh (GHN)'
                WHERE carrier_name IS NULL
                   OR BTRIM(carrier_name) = ''
                   OR LOWER(BTRIM(carrier_name)) IN (
                       'furniture express logistics',
                       'đang điều phối',
                       'giao hàng tiêu chuẩn'
                   );
            """))

            # Cập nhật mã vận đơn cho các đơn chưa có
            await db.execute(text("""
                UPDATE orders 
                SET tracking_code = 'FA-' || UPPER(SUBSTRING(REPLACE(CAST(id AS TEXT), '-', ''), 1, 8))
                WHERE tracking_code IS NULL OR tracking_code = '';
            """))

            # 2. Tạo bảng lưu mốc thời gian từng chặng giao hàng
            await db.execute(text("""
                CREATE TABLE IF NOT EXISTS order_tracking_logs (
                    id UUID PRIMARY KEY,
                    order_id UUID NOT NULL,
                    status VARCHAR(50) NOT NULL,
                    title VARCHAR(255) NOT NULL,
                    description TEXT,
                    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
                );
            """))

            # 3. Khôi phục chi tiết sản phẩm cho các đơn cũ chưa có bản ghi trong order_items
            res_orphans = await db.execute(text("""
                SELECT o.id, o.total_amount, o.status, o.created_at
                FROM orders o
                LEFT JOIN order_items oi ON o.id = oi.order_id
                WHERE oi.id IS NULL;
            """))
            orphans = res_orphans.mappings().all()

            for ord_row in orphans:
                # Tìm sản phẩm khớp giá tiền hoặc lấy sản phẩm mẫu đầu tiên
                res_p = await db.execute(text("""
                    SELECT id, price FROM products 
                    WHERE price = :amt OR COALESCE(cost_price, 0) = :amt 
                    LIMIT 1;
                """), {"amt": ord_row["amount"] or 0})
                prod = res_p.mappings().first()

                if not prod:
                    res_p = await db.execute(text("SELECT id, price FROM products LIMIT 1;"))
                    prod = res_p.mappings().first()

                if prod:
                    await db.execute(text("""
                        INSERT INTO order_items (id, order_id, product_id, quantity, price)
                        VALUES (CAST(:id AS UUID), CAST(:oid AS UUID), CAST(:pid AS UUID), 1, :price);
                    """), {
                        "id": str(uuid.uuid4()),
                        "oid": str(ord_row["id"]),
                        "pid": str(prod["id"]),
                        "price": ord_row["amount"] or prod["price"] or 0
                    })

            # 4. Tạo mốc nhật ký khởi tạo cho các đơn chưa có log
            res_no_logs = await db.execute(text("""
                SELECT o.id, o.status, o.created_at
                FROM orders o
                LEFT JOIN order_tracking_logs l ON o.id = l.order_id
                WHERE l.id IS NULL;
            """))
            for row in res_no_logs.mappings().all():
                oid = str(row["id"])
                st = str(row["status"] or "PENDING").upper()
                created_at = row["created_at"]

                await db.execute(text("""
                    INSERT INTO order_tracking_logs (id, order_id, status, title, description, created_at)
                    VALUES (CAST(:id AS UUID), CAST(:oid AS UUID), 'PENDING', 'Đặt hàng thành công', 'Hệ thống đã tiếp nhận đơn hàng của quý khách.', :ts);
                """), {"id": str(uuid.uuid4()), "oid": oid, "ts": created_at})

                if st in ("PAID", "SHIPPING", "DELIVERED"):
                    await db.execute(text("""
                        INSERT INTO order_tracking_logs (id, order_id, status, title, description, created_at)
                        VALUES (CAST(:id AS UUID), CAST(:oid AS UUID), 'PAID', 'Đã xác nhận thanh toán & Chuẩn bị hàng', 'Kho nội thất đang kiểm tra chất lượng và đóng gói chống sốc.', :ts);
                    """), {"id": str(uuid.uuid4()), "oid": oid, "ts": created_at})

                if st in ("SHIPPING", "DELIVERED"):
                    await db.execute(text("""
                        INSERT INTO order_tracking_logs (id, order_id, status, title, description, created_at)
                        VALUES (CAST(:id AS UUID), CAST(:oid AS UUID), 'SHIPPING', 'Đang vận chuyển đến địa chỉ nhận', 'Đơn hàng đã xuất kho và đang trên đường giao tới quý khách.', :ts);
                    """), {"id": str(uuid.uuid4()), "oid": oid, "ts": created_at})

                if st == "DELIVERED":
                    await db.execute(text("""
                        INSERT INTO order_tracking_logs (id, order_id, status, title, description, created_at)
                        VALUES (CAST(:id AS UUID), CAST(:oid AS UUID), 'DELIVERED', 'Giao hàng thành công', 'Kiện hàng nội thất đã được bàn giao và lắp đặt hoàn tất.', :ts);
                    """), {"id": str(uuid.uuid4()), "oid": oid, "ts": created_at})

                if st == "CANCELLED":
                    await db.execute(text("""
                        INSERT INTO order_tracking_logs (id, order_id, status, title, description, created_at)
                        VALUES (CAST(:id AS UUID), CAST(:oid AS UUID), 'CANCELLED', 'Đơn hàng đã hủy', 'Đơn hàng đã được hủy theo yêu cầu.', :ts);
                    """), {"id": str(uuid.uuid4()), "oid": oid, "ts": created_at})

            await db.commit()
            print("✅ Đã nâng cấp CSDL Theo dõi tiến độ giao hàng thành công!")
        except Exception as e:
            await db.rollback()
            print(f"❌ Lỗi nâng cấp CSDL: {e}")

if __name__ == "__main__":
    asyncio.run(upgrade_order_tracking())