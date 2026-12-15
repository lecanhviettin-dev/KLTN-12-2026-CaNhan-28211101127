import uuid
import traceback
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Body
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import get_db
from app.api.deps import get_current_user

router = APIRouter()

MAX_CART_SLOTS = 20


async def ensure_cart_table(db: AsyncSession):
    await db.execute(text("""
        CREATE TABLE IF NOT EXISTS user_cart_items (
            user_id UUID NOT NULL,
            product_id UUID NOT NULL,
            quantity INT NOT NULL DEFAULT 1,
            updated_at TIMESTAMP DEFAULT NOW(),
            PRIMARY KEY (user_id, product_id)
        );
    """))


async def _fetch_user_cart(db: AsyncSession, user_id: str) -> list:
    sql = text("""
        SELECT
            c.product_id AS id,
            c.product_id,
            c.quantity,
            p.name,
            COALESCE(UPPER(cat.slug), cat.name, '') AS category,
            p.style_tag,
            p.price,
            p.stock_quantity,
            COALESCE(p.weight, 3000) AS weight,
            (
                SELECT image_url
                FROM product_images pi
                WHERE pi.product_id = p.id
                ORDER BY pi.is_primary DESC, pi.id ASC
                LIMIT 1
            ) AS image_url
        FROM user_cart_items c
        JOIN products p ON c.product_id = p.id
        LEFT JOIN categories cat ON p.category_id = cat.id
        WHERE c.user_id = CAST(:uid AS UUID)
        ORDER BY c.updated_at DESC;
    """)
    res = await db.execute(sql, {"uid": user_id})
    items = []
    for row in res.mappings().all():
        item = dict(row)
        item["id"] = str(item["id"])
        item["product_id"] = str(item["product_id"])
        item["price"] = float(item["price"] or 0)
        item["stock_quantity"] = int(item["stock_quantity"] or 0)
        item["weight"] = int(item["weight"] or 3000)
        if item["stock_quantity"] > 0 and item["quantity"] > item["stock_quantity"]:
            item["quantity"] = item["stock_quantity"]
        items.append(item)
    return items


@router.get("")
async def get_my_cart(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Lấy toàn bộ giỏ hàng đã lưu trong PostgreSQL của tài khoản đang đăng nhập."""
    try:
        await ensure_cart_table(db)
        await db.commit()
        user_id = str(current_user["id"])
        items = await _fetch_user_cart(db, user_id)
        return {"success": True, "max_slots": MAX_CART_SLOTS, "data": items}
    except Exception as e:
        await db.rollback()
        print(f"[Error Get Cart]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tải giỏ hàng: {str(e)}")


@router.post("/merge")
async def merge_guest_cart(
    payload: dict = Body(...),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Gộp giỏ hàng tạm vào giỏ hàng DB khi đăng nhập, tôn trọng giới hạn tối đa 20 ô sản phẩm."""
    try:
        await ensure_cart_table(db)
        user_id = str(current_user["id"])
        guest_items: List[dict] = payload.get("items") or []

        existing_res = await db.execute(
            text("SELECT product_id FROM user_cart_items WHERE user_id = CAST(:uid AS UUID);"),
            {"uid": user_id}
        )
        existing_pids = {str(r["product_id"]) for r in existing_res.mappings().all()}
        skipped_due_to_limit = 0

        for raw in guest_items:
            raw_pid = str(raw.get("product_id") or raw.get("id") or "").strip()
            qty = max(1, int(raw.get("quantity") or 1))
            try:
                uuid.UUID(raw_pid)
            except ValueError:
                continue

            prod_res = await db.execute(
                text("SELECT stock_quantity FROM products WHERE id = CAST(:pid AS UUID);"),
                {"pid": raw_pid}
            )
            prod = prod_res.mappings().first()
            if not prod:
                continue

            max_stock = int(prod["stock_quantity"] or 0)
            if max_stock <= 0:
                continue

            if raw_pid not in existing_pids:
                if len(existing_pids) >= MAX_CART_SLOTS:
                    skipped_due_to_limit += 1
                    continue
                existing_pids.add(raw_pid)

            await db.execute(
                text("""
                    INSERT INTO user_cart_items (user_id, product_id, quantity, updated_at)
                    VALUES (
                        CAST(:uid AS UUID),
                        CAST(:pid AS UUID),
                        LEAST(CAST(:qty AS INT), CAST(:max_stock AS INT)),
                        NOW()
                    )
                    ON CONFLICT (user_id, product_id)
                    DO UPDATE SET
                        quantity = LEAST(user_cart_items.quantity + EXCLUDED.quantity, CAST(:max_stock AS INT)),
                        updated_at = NOW();
                """),
                {
                    "uid": user_id,
                    "pid": raw_pid,
                    "qty": qty,
                    "max_stock": max_stock
                }
            )

        await db.commit()
        items = await _fetch_user_cart(db, user_id)
        warning_msg = None
        if skipped_due_to_limit > 0:
            warning_msg = (
                f"Giỏ hàng của bạn đã đạt tối đa {MAX_CART_SLOTS} ô sản phẩm nên "
                f"{skipped_due_to_limit} sản phẩm chọn thêm trước đó chưa thể gộp vào. "
                f"Vui lòng xóa bớt sản phẩm trong giỏ hàng nếu muốn thêm mới."
            )
        return {
            "success": True,
            "max_slots": MAX_CART_SLOTS,
            "warning": warning_msg,
            "data": items
        }
    except Exception as e:
        await db.rollback()
        print(f"[Error Merge Cart]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi đồng bộ giỏ hàng: {str(e)}")


@router.post("/items")
async def add_cart_item(
    payload: dict = Body(...),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Thêm sản phẩm vào giỏ hàng DB (chặn nếu đã đủ 20 ô sản phẩm khác nhau)."""
    try:
        await ensure_cart_table(db)
        user_id = str(current_user["id"])
        product_id = str(payload.get("product_id") or payload.get("id") or "").strip()
        add_qty = max(1, int(payload.get("quantity") or 1))

        prod_res = await db.execute(
            text("SELECT name, stock_quantity FROM products WHERE id = CAST(:pid AS UUID);"),
            {"pid": product_id}
        )
        prod = prod_res.mappings().first()
        if not prod:
            raise HTTPException(status_code=404, detail="Sản phẩm không tồn tại.")

        max_stock = int(prod["stock_quantity"] or 0)
        if max_stock <= 0:
            raise HTTPException(status_code=400, detail="Sản phẩm này hiện đã hết hàng.")

        exist_res = await db.execute(
            text("""
                SELECT quantity FROM user_cart_items
                WHERE user_id = CAST(:uid AS UUID) AND product_id = CAST(:pid AS UUID);
            """),
            {"uid": user_id, "pid": product_id}
        )
        existing_row = exist_res.mappings().first()

        if not existing_row:
            count_res = await db.execute(
                text("SELECT COUNT(*) AS total_slots FROM user_cart_items WHERE user_id = CAST(:uid AS UUID);"),
                {"uid": user_id}
            )
            total_slots = int(count_res.scalar() or 0)
            if total_slots >= MAX_CART_SLOTS:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Giỏ hàng của bạn đã đầy (tối đa {MAX_CART_SLOTS} ô sản phẩm khác nhau)! "
                        f"Vui lòng xóa bớt sản phẩm trong giỏ hàng trước khi thêm sản phẩm mới."
                    )
                )

        await db.execute(
            text("""
                INSERT INTO user_cart_items (user_id, product_id, quantity, updated_at)
                VALUES (
                    CAST(:uid AS UUID),
                    CAST(:pid AS UUID),
                    LEAST(CAST(:qty AS INT), CAST(:max_stock AS INT)),
                    NOW()
                )
                ON CONFLICT (user_id, product_id)
                DO UPDATE SET
                    quantity = LEAST(user_cart_items.quantity + EXCLUDED.quantity, CAST(:max_stock AS INT)),
                    updated_at = NOW();
            """),
            {
                "uid": user_id,
                "pid": product_id,
                "qty": add_qty,
                "max_stock": max_stock
            }
        )
        await db.commit()
        items = await _fetch_user_cart(db, user_id)
        return {"success": True, "max_slots": MAX_CART_SLOTS, "data": items}
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        print(f"[Error Add Cart Item]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi thêm vào giỏ hàng: {str(e)}")


@router.put("/items/{product_id}")
async def update_cart_item_quantity(
    product_id: str,
    payload: dict = Body(...),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Cập nhật chính xác số lượng của 1 ô sản phẩm trong giỏ (<= 0 sẽ xóa ô đó)."""
    try:
        await ensure_cart_table(db)
        user_id = str(current_user["id"])
        new_qty = int(payload.get("quantity") or 0)

        if new_qty <= 0:
            await db.execute(
                text("DELETE FROM user_cart_items WHERE user_id = CAST(:uid AS UUID) AND product_id = CAST(:pid AS UUID);"),
                {"uid": user_id, "pid": product_id}
            )
        else:
            prod_res = await db.execute(
                text("SELECT stock_quantity FROM products WHERE id = CAST(:pid AS UUID);"),
                {"pid": product_id}
            )
            prod = prod_res.mappings().first()
            max_stock = int(prod["stock_quantity"] or 0) if prod else new_qty
            safe_qty = min(new_qty, max_stock) if max_stock > 0 else new_qty

            await db.execute(
                text("""
                    UPDATE user_cart_items
                    SET quantity = CAST(:qty AS INT), updated_at = NOW()
                    WHERE user_id = CAST(:uid AS UUID) AND product_id = CAST(:pid AS UUID);
                """),
                {"uid": user_id, "pid": product_id, "qty": safe_qty}
            )

        await db.commit()
        items = await _fetch_user_cart(db, user_id)
        return {"success": True, "max_slots": MAX_CART_SLOTS, "data": items}
    except Exception as e:
        await db.rollback()
        print(f"[Error Update Cart Item]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi cập nhật giỏ hàng: {str(e)}")


@router.delete("/items/{product_id}")
async def remove_cart_item(
    product_id: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Xóa 1 ô sản phẩm khỏi giỏ hàng."""
    try:
        await ensure_cart_table(db)
        user_id = str(current_user["id"])
        await db.execute(
            text("DELETE FROM user_cart_items WHERE user_id = CAST(:uid AS UUID) AND product_id = CAST(:pid AS UUID);"),
            {"uid": user_id, "pid": product_id}
        )
        await db.commit()
        items = await _fetch_user_cart(db, user_id)
        return {"success": True, "max_slots": MAX_CART_SLOTS, "data": items}
    except Exception as e:
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi xóa sản phẩm khỏi giỏ: {str(e)}")


@router.delete("")
async def clear_my_cart(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db)
):
    """Làm trống giỏ hàng (chỉ gọi sau khi thanh toán đơn hàng thành công)."""
    try:
        await ensure_cart_table(db)
        user_id = str(current_user["id"])
        await db.execute(
            text("DELETE FROM user_cart_items WHERE user_id = CAST(:uid AS UUID);"),
            {"uid": user_id}
        )
        await db.commit()
        return {"success": True, "max_slots": MAX_CART_SLOTS, "data": []}
    except Exception as e:
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi làm trống giỏ hàng: {str(e)}")