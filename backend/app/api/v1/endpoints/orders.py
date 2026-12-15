import uuid
import traceback
from datetime import datetime, timedelta
from typing import Optional
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.core.database import get_db
from app.services.ghn_service import ghn_service
from app.services.email_service import (
    send_order_placed_email,
    send_order_delivered_email,
)

router = APIRouter()


def _parse_dt(val) -> Optional[datetime]:
    if not val:
        return None
    if isinstance(val, datetime):
        return val
    try:
        return datetime.fromisoformat(str(val).replace("Z", "+00:00"))
    except Exception:
        return None


def _normalize_order_row(raw: dict) -> dict:
    total_amt = float(raw.get("total_amount") or raw.get("amount") or 0)
    carrier_name = str(raw.get("carrier_name") or "").strip()
    if carrier_name.lower() in (
        "",
        "furniture express logistics",
        "đang điều phối",
        "giao hàng tiêu chuẩn",
    ):
        carrier_name = "Giao Hàng Nhanh (GHN)"
    return {
        "id": str(raw.get("id") or ""),
        "user_id": str(raw["user_id"]) if raw.get("user_id") else None,
        "customer_name": raw.get("customer_name") or "Khách hàng",
        "phone_number": raw.get("phone_number") or "",
        "customer_email": raw.get("customer_email") or "",
        "shipping_address": raw.get("shipping_address") or "",
        "shipping_fee": float(raw.get("shipping_fee") or 0),
        "amount": total_amt,
        "total_amount": total_amt,
        "status": str(raw.get("status") or "PENDING").upper(),
        "ghn_status": raw.get("ghn_status"),
        "tracking_code": (
            raw.get("tracking_code")
            or raw.get("tracking_number")
            or "Chờ cấp mã GHN"
        ),
        "carrier_name": carrier_name,
        "expected_delivery_time": raw.get("expected_delivery_time"),
        "created_at": _parse_dt(raw.get("created_at")),
        "updated_at": _parse_dt(raw.get("updated_at") or raw.get("created_at")),
    }


async def trigger_order_notification_email(
    db: AsyncSession,
    background_tasks: BackgroundTasks,
    order_id: str,
    event_type: str,  # "PLACED" | "DELIVERED"
    fallback_email: Optional[str] = None,
) -> None:
    """
    Truy vấn thông tin đơn hàng, danh sách sản phẩm và email khách hàng (từ bảng orders hoặc users),
    sau đó đẩy tác vụ gửi mail HTML vào BackgroundTasks để không làm chậm API.
    """
    try:
        res_ord = await db.execute(
            text("""
                SELECT
                    to_jsonb(o) AS order_data,
                    u.email AS account_email
                FROM orders o
                LEFT JOIN users u ON o.user_id = u.id
                WHERE o.id = CAST(:oid AS UUID);
            """),
            {"oid": str(order_id)},
        )
        row = res_ord.mappings().first()
        if not row:
            return

        o = dict(row["order_data"] or {})
        to_email = (
            o.get("customer_email")
            or o.get("email")
            or row.get("account_email")
            or fallback_email
        )
        if not to_email or "@" not in str(to_email):
            print(f"[Order Email Skip] Không tìm thấy email cho đơn {order_id}")
            return

        order_code = (
            o.get("order_code")
            or o.get("code")
            or str(order_id).split("-")[0].upper()
        )
        customer_name = str(o.get("customer_name") or "Quý khách").strip()
        shipping_phone = str(o.get("phone_number") or o.get("shipping_phone") or "").strip()
        shipping_address = str(o.get("shipping_address") or "").strip()
        total_amount = float(o.get("total_amount") or o.get("amount") or 0)
        tracking_code = str(o.get("tracking_code") or o.get("tracking_number") or "").strip() or None
        payment_method = str(o.get("payment_method") or "COD").upper()

        res_items = await db.execute(
            text("""
                SELECT
                    oi.quantity,
                    oi.price,
                    COALESCE(p.name, 'Sản phẩm nội thất') AS product_name
                FROM order_items oi
                LEFT JOIN products p ON oi.product_id = p.id
                WHERE oi.order_id = CAST(:oid AS UUID);
            """),
            {"oid": str(order_id)},
        )
        items = [
            {
                "product_name": it["product_name"],
                "quantity": int(it["quantity"] or 1),
                "price": float(it["price"] or 0),
            }
            for it in res_items.mappings().all()
        ]

        if event_type == "PLACED":
            background_tasks.add_task(
                send_order_placed_email,
                to_email=str(to_email).strip(),
                customer_name=customer_name,
                order_code=str(order_code),
                total_amount=total_amount,
                items=items,
                shipping_address=shipping_address,
                shipping_phone=shipping_phone,
                payment_method=payment_method,
                tracking_code=tracking_code,
            )
        elif event_type == "DELIVERED":
            background_tasks.add_task(
                send_order_delivered_email,
                to_email=str(to_email).strip(),
                customer_name=customer_name,
                order_code=str(order_code),
                total_amount=total_amount,
                items=items,
                tracking_code=tracking_code,
            )
    except Exception:
        print(f"[Trigger Order Email Warning]:\n{traceback.format_exc()}")


async def _enrich_orders_details(orders: list, db: AsyncSession) -> list:
    """Bổ sung danh sách sản phẩm (items) và lịch sử hành trình GHN (tracking_logs) cho từng đơn hàng."""
    for o in orders:
        oid = str(o["id"])
        o["id"] = oid
        o["amount"] = float(o.get("total_amount") or o.get("amount") or 0)

        created_dt = o.get("created_at")
        o["created_at_str"] = created_dt.strftime("%H:%M:%S %d/%m/%Y") if created_dt else ""
        o["estimated_delivery"] = (
            o.get("expected_delivery_time")
            or ((created_dt + timedelta(days=3)).strftime("%d/%m/%Y") if created_dt else "Trong 2 - 4 ngày")
        )
        o["created_at"] = o["created_at_str"]
        updated_dt = o.get("updated_at")
        o["updated_at"] = (
            updated_dt.strftime("%H:%M %d/%m/%Y") if updated_dt else o["created_at_str"]
        )

        # 1. Lấy danh sách sản phẩm trong đơn (tương thích 3NF)
        try:
            res_items = await db.execute(text("""
                SELECT
                    oi.product_id,
                    oi.quantity,
                    oi.price,
                    COALESCE(p.name, 'Sản phẩm nội thất') AS product_name,
                    COALESCE(
                        pi.image_url,
                        (to_jsonb(p)->>'image_url'),
                        (to_jsonb(p)->>'thumbnail_url')
                    ) AS image_url
                FROM order_items oi
                LEFT JOIN products p ON oi.product_id = p.id
                LEFT JOIN (
                    SELECT DISTINCT ON (product_id) product_id, image_url
                    FROM product_images
                    ORDER BY product_id, is_primary DESC, id
                ) pi ON oi.product_id = pi.product_id
                WHERE oi.order_id = CAST(:oid AS UUID);
            """), {"oid": oid})
        except Exception:
            await db.rollback()
            res_items = await db.execute(text("""
                SELECT
                    oi.product_id,
                    oi.quantity,
                    oi.price,
                    COALESCE(p.name, 'Sản phẩm nội thất') AS product_name,
                    COALESCE(
                        (to_jsonb(p)->>'image_url'),
                        (to_jsonb(p)->>'thumbnail_url')
                    ) AS image_url
                FROM order_items oi
                LEFT JOIN products p ON oi.product_id = p.id
                WHERE oi.order_id = CAST(:oid AS UUID);
            """), {"oid": oid})

        items = []
        for it in res_items.mappings().all():
            d = dict(it)
            d["product_id"] = str(d["product_id"])
            d["name"] = d["product_name"]
            d["price"] = float(d["price"] or 0)
            items.append(d)
        o["items"] = items

        # 2. Lấy lịch sử các mốc giao hàng (GHN & Kho)
        logs = []
        try:
            res_logs = await db.execute(text("""
                SELECT id, status, title, description, created_at
                FROM order_tracking_logs
                WHERE order_id = CAST(:oid AS UUID)
                ORDER BY created_at DESC;
            """), {"oid": oid})

            for lg in res_logs.mappings().all():
                ld = dict(lg)
                ld["id"] = str(ld["id"])
                ld["time_str"] = ld["created_at"].strftime("%H:%M %d/%m/%Y") if ld["created_at"] else ""
                ld["created_at"] = ld["time_str"]
                logs.append(ld)
        except Exception:
            await db.rollback()
            logs = []

        o["tracking_logs"] = logs

    return orders


@router.get("")
@router.get("/")
@router.get("/my-orders")
async def get_my_orders(
    customer_name: Optional[str] = Query(None),
    phone_number: Optional[str] = Query(None),
    user_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db)
):
    try:
        conditions = ["1=1"]
        params = {}

        if user_id and user_id.strip():
            conditions.append("o.user_id = CAST(:uid AS UUID)")
            params["uid"] = user_id.strip()
        elif phone_number and phone_number.strip():
            conditions.append("(o.phone_number = :phone OR LOWER(o.customer_name) = LOWER(:cname))")
            params["phone"] = phone_number.strip()
            params["cname"] = (customer_name or "").strip()
        elif customer_name and customer_name.strip():
            conditions.append("LOWER(o.customer_name) = LOWER(:cname)")
            params["cname"] = customer_name.strip()

        where_clause = " AND ".join(conditions)

        sql = text(f"""
            SELECT to_jsonb(o) AS order_data
            FROM orders o
            WHERE {where_clause}
            ORDER BY o.created_at DESC;
        """)
        res = await db.execute(sql, params)
        orders = [_normalize_order_row(dict(r["order_data"])) for r in res.mappings().all()]
        enriched = await _enrich_orders_details(orders, db)

        return {"success": True, "data": enriched}
    except Exception as e:
        print(f"[Error Get My Orders]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tải danh sách đơn hàng: {str(e)}")


@router.get("/my-orders/{user_id}")
async def get_user_orders_by_id(user_id: str, db: AsyncSession = Depends(get_db)):
    try:
        sql = text("""
            SELECT to_jsonb(o) AS order_data
            FROM orders o
            WHERE o.user_id = CAST(:uid AS UUID)
            ORDER BY o.created_at DESC;
        """)
        res = await db.execute(sql, {"uid": user_id})
        orders = [_normalize_order_row(dict(r["order_data"])) for r in res.mappings().all()]
        enriched = await _enrich_orders_details(orders, db)

        return {"success": True, "data": enriched}
    except Exception as e:
        print(f"[Error Get User Orders]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tải đơn hàng người dùng: {str(e)}")


@router.put("/{order_id}/cancel")
async def customer_cancel_order(order_id: str, db: AsyncSession = Depends(get_db)):
    try:
        res = await db.execute(text("""
            SELECT to_jsonb(o) AS order_data
            FROM orders o
            WHERE o.id = CAST(:id AS UUID);
        """), {"id": order_id})
        raw_row = res.mappings().first()
        if not raw_row:
            raise HTTPException(status_code=404, detail="Không tìm thấy đơn hàng!")

        row = dict(raw_row["order_data"] or {})
        status_val = str(row.get("status") or "").upper()
        ghn_status = row.get("ghn_status")
        tracking_code = row.get("tracking_code") or row.get("tracking_number")
        stock_deducted = bool(row.get("stock_deducted"))

        if status_val == "CANCELLED":
            return {"success": True, "message": "Đơn hàng này đã được hủy trước đó."}

        if status_val in ("SHIPPING", "DELIVERED") or ghn_status in ("picked", "delivering", "delivered"):
            raise HTTPException(
                status_code=400,
                detail="Shipper GHN đã lấy hàng hoặc đang giao nên không thể tự hủy. Vui lòng liên hệ CSKH!"
            )

        if tracking_code and ghn_status and hasattr(ghn_service, "cancel_shipping_order"):
            ghn_service.cancel_shipping_order(tracking_code)

        if stock_deducted:
            items_res = await db.execute(text("""
                SELECT product_id, quantity FROM order_items WHERE order_id = CAST(:oid AS UUID);
            """), {"oid": order_id})
            for item in items_res.mappings().all():
                await db.execute(text("""
                    UPDATE products
                    SET stock_quantity = stock_quantity + :qty
                    WHERE id = CAST(:pid AS UUID);
                """), {"qty": item["quantity"], "pid": str(item["product_id"])})

        await db.execute(text("""
            UPDATE orders
            SET status = 'CANCELLED',
                stock_deducted = FALSE
            WHERE id = CAST(:id AS UUID);
        """), {"id": order_id})

        try:
            await db.execute(text("""
                UPDATE orders
                SET ghn_status = CASE WHEN ghn_status IS NOT NULL THEN 'cancel' ELSE NULL END,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = CAST(:id AS UUID);
            """), {"id": order_id})
        except Exception:
            pass

        try:
            await db.execute(text("""
                INSERT INTO order_tracking_logs (id, order_id, status, title, description)
                VALUES (
                    CAST(:id AS UUID),
                    CAST(:oid AS UUID),
                    'CANCELLED',
                    'Khách hàng đã hủy đơn',
                    'Đơn hàng và vận đơn GHN (nếu có) đã được hủy thành công.'
                );
            """), {"id": str(uuid.uuid4()), "oid": order_id})
        except Exception:
            pass

        await db.commit()
        return {"success": True, "message": "✅ Đã hủy đơn hàng và vận đơn GHN thành công!"}
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        print(f"[Error Cancel Order]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi hủy đơn hàng: {str(e)}")


@router.put("/{order_id}/confirm-delivered")
async def customer_confirm_delivered(
    order_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db)
):
    try:
        res = await db.execute(text("""
            SELECT to_jsonb(o) AS order_data
            FROM orders o
            WHERE o.id = CAST(:id AS UUID);
        """), {"id": order_id})
        raw_row = res.mappings().first()
        if not raw_row:
            raise HTTPException(status_code=404, detail="Không tìm thấy đơn hàng!")

        row = dict(raw_row["order_data"] or {})
        current_status = str(row.get("status") or "").upper()
        already_delivered = current_status == "DELIVERED"
        tracking_number = str(
            row.get("tracking_number") or row.get("tracking_code") or ""
        ).strip()
        if not tracking_number:
            raise HTTPException(
                status_code=409,
                detail="Chưa thể xác nhận giao hàng: đơn hàng chưa có mã vận đơn GHN.",
            )
        if current_status not in ("SHIPPING", "DELIVERED"):
            raise HTTPException(
                status_code=409,
                detail="Chỉ có thể xác nhận đã nhận hàng khi đơn đang được vận chuyển.",
            )

        await db.execute(text("""
            UPDATE orders
            SET status = 'DELIVERED'
            WHERE id = CAST(:id AS UUID);
        """), {"id": order_id})

        try:
            await db.execute(text("""
                UPDATE orders
                SET ghn_status = CASE WHEN ghn_status IS NOT NULL THEN 'delivered' ELSE NULL END,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = CAST(:id AS UUID);
            """), {"id": order_id})
        except Exception:
            pass

        try:
            await db.execute(text("""
                INSERT INTO order_tracking_logs (id, order_id, status, title, description)
                VALUES (
                    CAST(:id AS UUID),
                    CAST(:oid AS UUID),
                    'DELIVERED',
                    'Khách hàng xác nhận đã nhận hàng',
                    'Quý khách đã xác nhận nhận đủ kiện hàng nguyên vẹn.'
                );
            """), {"id": str(uuid.uuid4()), "oid": order_id})
        except Exception:
            pass

        await db.commit()

        # Gửi email thông báo giao/nhận hàng thành công & kích hoạt bảo hành
        if not already_delivered:
            await trigger_order_notification_email(
                db=db,
                background_tasks=background_tasks,
                order_id=order_id,
                event_type="DELIVERED",
            )

        return {"success": True, "message": "🎉 Cảm ơn bạn! Đơn hàng đã chuyển sang trạng thái Giao thành công."}
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi xác nhận nhận hàng: {str(e)}")