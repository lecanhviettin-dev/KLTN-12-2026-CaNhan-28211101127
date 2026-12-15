import os
from sqlalchemy import create_engine, text
from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")
engine = create_engine(DATABASE_URL)

with engine.begin() as conn:
    # Kiểm tra các cột hiện có của bảng orders
    cols = conn.execute(text(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'orders'"
    )).scalars().all()
    print("Các cột trong bảng orders:", cols)

    # Cập nhật trạng thái đơn LYCXTY (hoặc đơn gần nhất) sang DELIVERED
    if "ghn_order_code" in cols:
        res = conn.execute(text("""
            UPDATE orders
            SET status = 'DELIVERED'
            WHERE ghn_order_code = :code
            RETURNING id, status, ghn_order_code
        """), {"code": "LYCXTY"}).fetchall()
    else:
        res = conn.execute(text("""
            UPDATE orders
            SET status = 'DELIVERED'
            WHERE id = (SELECT id FROM orders ORDER BY created_at DESC LIMIT 1)
            RETURNING id, status
        """)).fetchall()

    print("Kết quả cập nhật:", res)