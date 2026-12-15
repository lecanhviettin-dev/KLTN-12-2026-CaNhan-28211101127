import uuid
import traceback
import requests
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Body
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.core.database import get_db
from app.services.ghn_service import ghn_service
from app.services.email_service import send_order_status_email
from app.services.inventory_schema import ensure_inventory_imports_schema

router = APIRouter()


def _is_ghn_active(item: dict) -> bool:
    if item.get("Status") is not None and int(item.get("Status")) != 1:
        return False
    if item.get("IsEnable") is not None and int(item.get("IsEnable")) == 0:
        return False
    return True


async def _record_tracking_and_notify_email(
    db: AsyncSession,
    background_tasks: BackgroundTasks,
    order_row: dict,
    stage: str,
    log_title: str,
    log_description: str,
    tracking_code_override: Optional[str] = None,
    expected_delivery_override: Optional[str] = None,
) -> bool:
    """Ghi nhận mốc hành trình vào order_tracking_logs và gửi email cập nhật cho khách hàng."""
    oid = str(order_row["id"])

    # 1. Lưu lịch sử hành trình để hiển thị trên trang Đơn mua của khách
    try:
        await db.execute(text("""
            CREATE TABLE IF NOT EXISTS order_tracking_logs (
                id UUID PRIMARY KEY,
                order_id UUID NOT NULL,
                status VARCHAR(50),
                title VARCHAR(255),
                description TEXT,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
        """))
        await db.execute(
            text("""
                INSERT INTO order_tracking_logs (id, order_id, status, title, description)
                VALUES (CAST(:id AS UUID), CAST(:oid AS UUID), :st, :title, :desc);
            """),
            {
                "id": str(uuid.uuid4()),
                "oid": oid,
                "st": stage,
                "title": log_title,
                "desc": log_description,
            },
        )
        await db.commit()
    except Exception as log_err:
        print(f"[Tracking Log Warning]: {log_err}")

    # 2. Tìm email khách hàng (ưu tiên orders.customer_email -> users theo user_id -> users theo phone_number)
    recipient_email = (order_row.get("customer_email") or "").strip()

    if not recipient_email and order_row.get("user_id"):
        try:
            u_res = await db.execute(
                text("SELECT email FROM users WHERE CAST(id AS TEXT) = :uid LIMIT 1"),
                {"uid": str(order_row["user_id"])},
            )
            u_row = u_res.mappings().first()
            if u_row and u_row.get("email"):
                recipient_email = u_row["email"].strip()
        except Exception:
            pass

    if not recipient_email and order_row.get("phone_number"):
        try:
            u_res = await db.execute(
                text("SELECT email FROM users WHERE phone_number = :p LIMIT 1"),
                {"p": str(order_row["phone_number"]).strip()},
            )
            u_row = u_res.mappings().first()
            if u_row and u_row.get("email"):
                recipient_email = u_row["email"].strip()
        except Exception:
            pass

    if not recipient_email or "@" not in recipient_email:
        print(f"[Email Skip] Đơn {oid} chưa có email khách hàng để gửi thông báo {stage}.")
        return False

    items_res = await db.execute(
        text("""
            SELECT oi.product_id, oi.quantity, COALESCE(oi.price, p.price, 0) AS price,
                   COALESCE(p.name, 'Sản phẩm nội thất') AS name
            FROM order_items oi
            LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(oi.product_id AS TEXT)
            WHERE CAST(oi.order_id AS TEXT) = :oid
        """),
        {"oid": oid},
    )
    items_list = [
        {
            "product_id": str(r["product_id"]),
            "name": r["name"],
            "quantity": int(r["quantity"] or 1),
            "price": float(r["price"] or 0),
        }
        for r in items_res.mappings().all()
    ]

    tracking_code = tracking_code_override or order_row.get("tracking_number") or order_row.get("tracking_code") or None
    expected_deliv = expected_delivery_override or order_row.get("expected_delivery_time") or None

    background_tasks.add_task(
        send_order_status_email,
        to_email=recipient_email,
        status_stage=stage,
        customer_name=order_row.get("customer_name") or "Quý khách",
        order_code=oid[:8].upper(),
        tracking_code=tracking_code,
        shipping_address=order_row.get("shipping_address") or "",
        shipping_phone=order_row.get("phone_number") or "",
        expected_delivery=expected_deliv,
        total_amount=float(order_row.get("total_amount") or order_row.get("amount") or 0),
        items=items_list,
        note=log_description,
    )
    return True


# ==============================================================================
# 0. ĐỊA GIỚI HÀNH CHÍNH 2 CẤP HIỆN HÀNH SAU SÁP NHẬP & TÍNH CƯỚC PHÍ GHN
# ==============================================================================
@router.get("/locations/provinces")
async def get_ghn_provinces():
    try:
        resp = requests.get(
            f"{ghn_service.api_url}/master-data/province",
            headers={"Content-Type": "application/json", "Token": ghn_service.token},
            timeout=10,
        ).json()
        data = [
            {"province_id": p["ProvinceID"], "province_name": p["ProvinceName"]}
            for p in (resp.get("data") or [])
            if _is_ghn_active(p)
        ]
        data.sort(key=lambda x: x["province_name"])
        return {"success": True, "data": data}
    except Exception as e:
        print(f"[Error GHN Provinces]: {e}")
        return {"success": False, "data": []}


@router.get("/locations/wards-by-province")
async def get_ghn_active_wards_by_province(province_id: int = Query(...)):
    try:
        headers = {"Content-Type": "application/json", "Token": ghn_service.token}
        dist_resp = requests.post(
            f"{ghn_service.api_url}/master-data/district",
            json={"province_id": province_id},
            headers=headers,
            timeout=10,
        ).json()
        active_districts = [d for d in (dist_resp.get("data") or []) if _is_ghn_active(d)]

        all_active_wards = []
        seen_codes = set()
        for d in active_districts:
            d_id = d["DistrictID"]
            d_name = d.get("DistrictName", "")
            ward_resp = requests.post(
                f"{ghn_service.api_url}/master-data/ward",
                json={"district_id": d_id},
                headers=headers,
                timeout=10,
            ).json()
            for w in (ward_resp.get("data") or []):
                if _is_ghn_active(w):
                    w_code = str(w["WardCode"])
                    if w_code not in seen_codes:
                        seen_codes.add(w_code)
                        all_active_wards.append({
                            "ward_code": w_code,
                            "ward_name": w["WardName"],
                            "district_id": d_id,
                            "district_name": d_name,
                        })

        all_active_wards.sort(key=lambda x: x["ward_name"])
        return {"success": True, "data": all_active_wards}
    except Exception as e:
        print(f"[Error GHN Active Wards]: {e}")
        return {"success": False, "data": []}


@router.get("/calculate-fee")
async def get_live_ghn_shipping_fee(
    to_district_id: int = Query(...),
    to_ward_code: str = Query(...),
    weight: int = Query(3000),
    insurance_value: int = Query(500000),
    length: int = Query(50),
    width: int = Query(50),
    height: int = Query(90),
):
    return ghn_service.calculate_shipping_fee(
        to_district_id=to_district_id,
        to_ward_code=to_ward_code,
        weight=weight,
        insurance_value=insurance_value,
        length=length,
        width=width,
        height=height,
    )


# ==============================================================================
# 1. QUẢN LÝ TỒN KHO & SỐ LƯỢNG ĐANG ĐẶT GIỮ CHỖ
# ==============================================================================
@router.get("/inventory")
async def get_inventory(category: Optional[str] = Query(None), db: AsyncSession = Depends(get_db)):
    sql = """
        SELECT
            p.id,
            p.name,
            COALESCE(UPPER(c.slug), c.name, 'SOFA') AS category,
            COALESCE(p.price, 0) AS price,
            COALESCE(p.stock_quantity, 0) AS stock_quantity,
            COALESCE(p.cost_price, 0) AS cost_price,
            COALESCE(p.status, 'ACTIVE') AS status,
            COALESCE((
                SELECT SUM(oi.quantity)
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                WHERE oi.product_id = p.id
                  AND o.status IN ('PENDING', 'PAID')
                  AND COALESCE(o.stock_deducted, FALSE) = FALSE
            ), 0) AS reserved_quantity
        FROM products p
        LEFT JOIN categories c ON p.category_id = c.id
    """
    params = {}
    if category and category != "ALL":
        sql += " WHERE UPPER(COALESCE(c.slug, c.name, '')) = :category"
        params["category"] = category.upper()
    sql += " ORDER BY p.name ASC"

    res = await db.execute(text(sql), params)
    rows = res.mappings().all()
    data = [
        {
            "id": str(r["id"]),
            "name": r["name"],
            "category": r["category"],
            "price": float(r["price"] or 0),
            "stock_quantity": int(r["stock_quantity"] or 0),
            "reserved_quantity": int(r["reserved_quantity"] or 0),
            "cost_price": float(r["cost_price"] or 0),
            "status": r["status"],
        }
        for r in rows
    ]
    return {"success": True, "data": data}


@router.put("/inventory/{product_id}")
async def update_inventory_stock(
    product_id: str,
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_db),
):
    new_stock = int(payload.get("stock_quantity", 0))
    if new_stock < 0:
        raise HTTPException(status_code=400, detail="Số lượng tồn kho không thể âm.")

    res = await db.execute(
        text("UPDATE products SET stock_quantity = :qty WHERE CAST(id AS TEXT) = :pid"),
        {"qty": new_stock, "pid": product_id},
    )
    await db.commit()
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="Không tìm thấy sản phẩm trong kho.")

    return {"success": True, "message": f"Đã cập nhật tồn kho thành {new_stock} sản phẩm."}


# ==============================================================================
# 2. DANH SÁCH ĐƠN HÀNG & ĐIỀU PHỐI GIAO HÀNG NHANH (GHN SANDBOX)
# ==============================================================================
@router.get("/orders")
async def get_logistics_orders(db: AsyncSession = Depends(get_db)):
    res = await db.execute(text("SELECT * FROM orders ORDER BY created_at DESC"))
    orders_rows = res.mappings().all()

    result = []
    for o in orders_rows:
        oid = str(o["id"])
        item_res = await db.execute(
            text("""
                SELECT oi.quantity, COALESCE(p.name, 'Sản phẩm nội thất') AS product_name
                FROM order_items oi
                LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(oi.product_id AS TEXT)
                WHERE CAST(oi.order_id AS TEXT) = :oid
            """),
            {"oid": oid},
        )
        item_rows = item_res.mappings().all()

        items_summary = ", ".join(
            [f"{it['product_name']} (x{it['quantity']})" for it in item_rows]
        ) or "Đơn hàng nội thất"

        created_val = o.get("created_at")
        created_str = (
            created_val.strftime("%H:%M %d/%m/%Y")
            if hasattr(created_val, "strftime")
            else str(created_val or "")
        )

        t_number = o.get("tracking_number") or o.get("tracking_code")
        c_name = str(o.get("carrier_name") or "").strip()
        if c_name.lower() in ("", "furniture express logistics", "đang điều phối", "giao hàng tiêu chuẩn"):
            c_name = "Giao Hàng Nhanh (GHN)"

        result.append({
            "id": oid,
            "order_code": o.get("order_code") or oid[:8].upper(),
            "customer_name": o.get("customer_name") or "Khách hàng",
            "phone_number": o.get("phone_number") or "",
            "customer_email": o.get("customer_email") or "",
            "shipping_address": o.get("shipping_address") or "",
            "amount": float(o.get("total_amount") or o.get("amount") or 0),
            "status": o.get("status") or "PENDING",
            "tracking_code": t_number,
            "tracking_number": t_number,
            "carrier_name": c_name,
            "ghn_status": o.get("ghn_status"),
            "expected_delivery_time": o.get("expected_delivery_time"),
            "stock_deducted": bool(o.get("stock_deducted")),
            "items_summary": items_summary,
            "created_at": created_str,
        })

    return {"success": True, "data": result}


async def _deduct_order_stock(db: AsyncSession, order_id: str) -> bool:
    """Trừ tồn kho thực tế khi đơn hàng được nhân viên giao hàng lấy hoặc chuyển sang giao hàng."""
    res = await db.execute(text("""
        SELECT status, COALESCE(stock_deducted, FALSE) AS deducted
        FROM orders
        WHERE CAST(id AS TEXT) = :oid
        FOR UPDATE
    """), {"oid": order_id})
    order_row = res.mappings().first()

    if not order_row or order_row["deducted"]:
        return False
    if str(order_row["status"] or "").upper() not in ("PENDING", "PAID", "SHIPPING"):
        raise HTTPException(status_code=409, detail="Trạng thái đơn hàng không cho phép xuất kho.")

    items_res = await db.execute(
        text("""
            SELECT product_id, SUM(quantity) AS quantity
            FROM order_items
            WHERE CAST(order_id AS TEXT) = :oid
            GROUP BY product_id
            ORDER BY product_id
        """),
        {"oid": order_id},
    )
    items = items_res.mappings().all()
    if not items:
        raise HTTPException(status_code=400, detail="Đơn hàng không có sản phẩm để xuất kho.")

    for it in items:
        quantity = int(it["quantity"] or 0)
        update_res = await db.execute(text("""
            UPDATE products
            SET stock_quantity = COALESCE(stock_quantity, 0) - :qty
            WHERE CAST(id AS TEXT) = :pid
              AND COALESCE(stock_quantity, 0) >= :qty
            RETURNING id
        """), {"qty": quantity, "pid": str(it["product_id"])})
        if update_res.first() is None:
            raise HTTPException(
                status_code=409,
                detail="Tồn kho không đủ để xuất toàn bộ sản phẩm trong đơn hàng.",
            )

    await db.execute(
        text("UPDATE orders SET stock_deducted = TRUE WHERE CAST(id AS TEXT) = :oid"),
        {"oid": order_id},
    )
    return True


@router.post("/orders/{order_id}/push-ghn")
async def push_order_to_ghn(
    order_id: str,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        text("SELECT * FROM orders WHERE CAST(id AS TEXT) = :oid"),
        {"oid": order_id},
    )
    order_row = res.mappings().first()

    if not order_row:
        raise HTTPException(status_code=404, detail="Không tìm thấy đơn hàng.")

    existing_tracking = order_row.get("tracking_number") or order_row.get("tracking_code")
    if existing_tracking:
        raise HTTPException(
            status_code=400,
            detail=f"Đơn hàng đã có mã vận đơn GHN: {existing_tracking}",
        )

    item_res = await db.execute(
        text("""
            SELECT oi.product_id, oi.quantity, oi.price, COALESCE(p.name, 'Sản phẩm nội thất') AS name
            FROM order_items oi
            LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(oi.product_id AS TEXT)
            WHERE CAST(oi.order_id AS TEXT) = :oid
        """),
        {"oid": order_id},
    )
    item_rows = item_res.mappings().all()

    order_dict = dict(order_row)
    items_list = [dict(it) for it in item_rows]

    try:
        await _deduct_order_stock(db, order_id)
        ghn_res = ghn_service.create_shipping_order(order_dict, items_list)
    except ValueError as ve:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception:
        await db.rollback()
        raise

    order_code = ghn_res["order_code"]
    expected_delivery = ghn_res["expected_delivery"]
    portal_url = ghn_res.get("ghn_portal_url", "https://5sao.ghn.dev/order")

    await db.execute(
        text("""
            UPDATE orders
            SET tracking_number = :code,
                carrier_name = 'Giao Hàng Nhanh (GHN)',
                ghn_status = 'ready_to_pick',
                expected_delivery_time = :exp,
                status = CASE WHEN status = 'PENDING' THEN 'PAID' ELSE status END
            WHERE CAST(id AS TEXT) = :oid
        """),
        {"code": order_code, "exp": expected_delivery, "oid": order_id},
    )
    await db.commit()

    email_sent = await _record_tracking_and_notify_email(
        db=db,
        background_tasks=background_tasks,
        order_row=order_dict,
        stage="READY_TO_PICK",
        log_title="Đã khởi tạo vận đơn Giao Hàng Nhanh (GHN)",
        log_description=f"Kiện hàng đã được đóng gói và cấp mã vận đơn GHN {order_code}.",
        tracking_code_override=order_code,
        expected_delivery_override=expected_delivery,
    )
    email_msg = " và đã gửi email mã vận đơn cho khách hàng" if email_sent else ""

    return {
        "success": True,
        "message": f"Đã đẩy đơn sang GHN thành công. Mã vận đơn: {order_code}{email_msg}.",
        "tracking_code": order_code,
        "tracking_number": order_code,
        "carrier_name": "Giao Hàng Nhanh (GHN)",
        "expected_delivery": expected_delivery,
        "mode": ghn_res.get("mode", "GHN Staging API"),
        "ghn_portal_url": portal_url,
        "ghn_tracking_url": ghn_res.get("ghn_tracking_url"),
    }


@router.post("/orders/{order_id}/ghn-simulate")
async def simulate_ghn_webhook(
    order_id: str,
    background_tasks: BackgroundTasks,
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_db),
):
    ghn_status = (payload.get("ghn_status") or "").strip().lower()
    if not ghn_status:
        raise HTTPException(status_code=400, detail="Thiếu trạng thái ghn_status.")

    res = await db.execute(
        text("SELECT * FROM orders WHERE CAST(id AS TEXT) = :oid"),
        {"oid": order_id},
    )
    order_row = res.mappings().first()
    if not order_row:
        raise HTTPException(status_code=404, detail="Không tìm thấy đơn hàng.")

    old_ghn_status = (order_row.get("ghn_status") or "").lower()
    old_status = (order_row.get("status") or "PAID").upper()
    new_sys_status = old_status
    deducted_msg = ""

    t_number = str(
        order_row.get("tracking_number") or order_row.get("tracking_code") or ""
    ).strip()
    if ghn_status in ("picking", "picked", "delivering", "delivered", "delivery_fail") and not t_number:
        raise HTTPException(
            status_code=409,
            detail="Không thể cập nhật hành trình GHN khi đơn hàng chưa có mã vận đơn hợp lệ.",
        )

    if ghn_status in ("picked", "delivering"):
        new_sys_status = "SHIPPING"
        if await _deduct_order_stock(db, order_id):
            deducted_msg = " và đã tự động trừ tồn kho"
    elif ghn_status == "delivered":
        new_sys_status = "DELIVERED"
        if await _deduct_order_stock(db, order_id):
            deducted_msg = " và đã xuất trừ tồn kho"
    elif ghn_status in ("cancel", "returned"):
        new_sys_status = "CANCELLED"
        if t_number:
            ghn_service.cancel_shipping_order(t_number)

    await db.execute(
        text("""
            UPDATE orders
            SET ghn_status = CAST(:gstatus AS VARCHAR),
                status = CAST(:sstatus AS VARCHAR)
            WHERE CAST(id AS TEXT) = :oid
        """),
        {"gstatus": ghn_status, "sstatus": new_sys_status, "oid": order_id},
    )
    await db.commit()

    email_sent = False
    if ghn_status != old_ghn_status:
        stage_map = {
            "picked": ("PICKED", "Shipper GHN đã lấy hàng", "Bưu tá Giao Hàng Nhanh đã tiếp nhận kiện hàng rời kho."),
            "delivering": ("DELIVERING", "Bưu tá GHN đang giao hàng", "Đơn hàng đang được bưu tá giao tới địa chỉ của quý khách."),
            "delivered": ("DELIVERED", "Giao hàng thành công", "Kiện hàng đã được giao thành công tới người nhận."),
            "cancel": ("CANCELLED", "Vận đơn GHN đã hủy", "Vận đơn Giao Hàng Nhanh đã được hủy theo yêu cầu."),
            "returned": ("RETURNED", "Đơn hàng hoàn trả về kho", "Kiện hàng đang được chuyển hoàn về kho Furniture AI Store."),
        }
        stage_code, title_txt, desc_txt = stage_map.get(
            ghn_status,
            ("SHIPPING", f"Cập nhật vận chuyển ({ghn_status})", f"Trạng thái vận đơn GHN chuyển sang {ghn_status}."),
        )
        email_sent = await _record_tracking_and_notify_email(
            db=db,
            background_tasks=background_tasks,
            order_row=dict(order_row),
            stage=stage_code,
            log_title=title_txt,
            log_description=desc_txt,
        )

    email_msg = ", đồng thời gửi email thông báo cho khách hàng" if email_sent else ""
    return {
        "success": True,
        "message": f"Đã đồng bộ trạng thái GHN: {ghn_status}{deducted_msg}{email_msg}.",
    }


@router.put("/orders/{order_id}/status")
async def update_order_status_manual(
    order_id: str,
    background_tasks: BackgroundTasks,
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_db),
):
    new_status = (payload.get("status") or "").strip().upper()
    if not new_status:
        raise HTTPException(status_code=400, detail="Thiếu trạng thái status.")

    res = await db.execute(
        text("SELECT * FROM orders WHERE CAST(id AS TEXT) = :oid"),
        {"oid": order_id},
    )
    order_row = res.mappings().first()
    if not order_row:
        raise HTTPException(status_code=404, detail="Không tìm thấy đơn hàng.")

    old_status = (order_row.get("status") or "").upper()
    tracking_number = str(
        order_row.get("tracking_number") or order_row.get("tracking_code") or ""
    ).strip()
    if new_status in ("SHIPPING", "DELIVERED") and not tracking_number:
        raise HTTPException(
            status_code=409,
            detail="Không thể chuyển đơn sang trạng thái vận chuyển khi chưa có mã GHN.",
        )

    if new_status in ("SHIPPING", "DELIVERED"):
        await _deduct_order_stock(db, order_id)

    new_ghn_status = (
        "delivered"
        if new_status == "DELIVERED"
        else ("delivering" if new_status == "SHIPPING" else ("cancel" if new_status == "CANCELLED" else order_row.get("ghn_status")))
    )

    await db.execute(
        text("""
            UPDATE orders
            SET status = CAST(:st AS VARCHAR),
                ghn_status = CAST(:gst AS VARCHAR)
            WHERE CAST(id AS TEXT) = :oid
        """),
        {"st": new_status, "gst": new_ghn_status, "oid": order_id},
    )
    await db.commit()

    email_sent = False
    if new_status != old_status and new_status in ("SHIPPING", "DELIVERED", "CANCELLED"):
        manual_map = {
            "SHIPPING": ("DELIVERING", "Đơn hàng đang được giao", "Bộ phận kho vận đã xuất kho và đang giao hàng tới quý khách."),
            "DELIVERED": ("DELIVERED", "Giao hàng thành công", "Đơn hàng đã hoàn tất giao nhận và kích hoạt bảo hành 12 tháng."),
            "CANCELLED": ("CANCELLED", "Đơn hàng đã bị hủy", "Đơn hàng đã được hủy trên hệ thống quản lý kho vận."),
        }
        stage_code, title_txt, desc_txt = manual_map[new_status]
        email_sent = await _record_tracking_and_notify_email(
            db=db,
            background_tasks=background_tasks,
            order_row=dict(order_row),
            stage=stage_code,
            log_title=title_txt,
            log_description=desc_txt,
        )

    email_msg = " và đã gửi email cập nhật cho khách hàng" if email_sent else ""
    return {
        "success": True,
        "message": f"Đã cập nhật trạng thái đơn hàng sang {new_status}{email_msg}.",
    }


# ==============================================================================
# 3. NHẬP HÀNG VÀO KHO & SỔ SÁCH HÓA ĐƠN MUA VÀO
# ==============================================================================
@router.get("/import-history")
async def get_import_history(db: AsyncSession = Depends(get_db)):
    try:
        await ensure_inventory_imports_schema(db)
        await db.commit()
        res = await db.execute(
            text("SELECT * FROM inventory_imports ORDER BY created_at DESC")
        )
        rows = res.mappings().all()
        data = []
        for r in rows:
            c_at = r.get("created_at")
            before_tax = float(
                r.get("import_cost_before_tax")
                or r.get("cost_before_tax")
                or r.get("subtotal")
                or 0
            )
            vat_r = float(r.get("vat_rate") or 0)
            vat_amt = float(r.get("vat_amount") or round(before_tax * (vat_r / 100.0)))
            tot_amt = float(r.get("total_amount") or (before_tax + vat_amt))

            data.append({
                "id": str(r["id"]),
                "created_at": c_at.strftime("%H:%M %d/%m/%Y") if hasattr(c_at, "strftime") else str(c_at or ""),
                "invoice_number": r.get("invoice_number") or "",
                "import_type": r.get("import_type") or "RESTOCK",
                "product_name": r.get("product_name") or "",
                "quantity": int(r.get("quantity") or 0),
                "import_cost_before_tax": before_tax,
                "vat_rate": vat_r,
                "vat_amount": vat_amt,
                "total_amount": tot_amt,
                "supplier_name": r.get("supplier_name") or "",
                "supplier_tax_code": r.get("supplier_tax_code") or "",
            })
        return {"success": True, "data": data}
    except Exception:
        print(f"[Import History Error]: {traceback.format_exc()}")
        return {"success": True, "data": []}


@router.post("/import-goods")
async def create_import_goods(payload: dict = Body(...), db: AsyncSession = Depends(get_db)):
    try:
        await ensure_inventory_imports_schema(db)
        await db.commit()

        import_mode = str(payload.get("import_mode") or "EXISTING").strip().upper()
        quantity = int(payload.get("quantity") or 0)
        cost_price = float(payload.get("cost_price") or 0)
        vat_rate = float(payload.get("vat_rate") if payload.get("vat_rate") is not None else 8.0)
        invoice_number = str(payload.get("invoice_number") or "").strip()
        supplier_name = str(payload.get("supplier_name") or "").strip()
        supplier_tax_code = str(payload.get("supplier_tax_code") or "").strip()
        note = str(payload.get("note") or "").strip()

        if quantity <= 0 or cost_price <= 0:
            raise HTTPException(status_code=400, detail="Số lượng và giá vốn nhập phải lớn hơn 0.")
        if not invoice_number:
            raise HTTPException(status_code=400, detail="Vui lòng nhập số hóa đơn GTGT nhập kho.")

        if import_mode == "EXISTING":
            product_id = str(payload.get("product_id") or "").strip()
            if not product_id:
                raise HTTPException(status_code=400, detail="Vui lòng chọn sản phẩm cần nhập thêm.")

            res = await db.execute(
                text("SELECT id, name FROM products WHERE CAST(id AS TEXT) = :pid"),
                {"pid": product_id},
            )
            prod = res.mappings().first()
            if not prod:
                raise HTTPException(status_code=404, detail="Không tìm thấy sản phẩm trong kho.")

            product_name = prod["name"]
            import_type = "RESTOCK"
            await db.execute(
                text("""
                    UPDATE products
                    SET stock_quantity = COALESCE(stock_quantity, 0) + :qty,
                        cost_price = :cprice
                    WHERE CAST(id AS TEXT) = :pid
                """),
                {"qty": quantity, "cprice": cost_price, "pid": product_id},
            )
        else:
            product_name = str(payload.get("name") or "").strip()
            if not product_name:
                raise HTTPException(status_code=400, detail="Vui lòng nhập tên sản phẩm mới.")

            category_code = str(payload.get("category") or "SOFA").strip().upper()
            category_slugs = {
                "SOFA": "sofa-ghe-thu-gian",
                "BAN": "ban-tra-ban-thap",
                "GHE": "ghe-don-ghe-an",
                "TU": "tu-ke-trang-tri",
                "DEN": "den-tran-den-tha",
            }
            category_slug = category_slugs.get(category_code, category_code.lower())
            cat_res = await db.execute(
                text("""
                    SELECT id FROM categories
                    WHERE UPPER(COALESCE(slug, '')) = UPPER(:slug)
                       OR UPPER(COALESCE(name, '')) = UPPER(:cat)
                    LIMIT 1;
                """),
                {"slug": category_slug, "cat": category_code},
            )
            cat_row = cat_res.mappings().first()
            category_id = cat_row["id"] if cat_row else None

            new_id = str(uuid.uuid4())
            product_id = new_id
            import_type = "NEW_PRODUCT"
            selling_price = round(cost_price * 1.35, -3)

            col_res = await db.execute(
                text("""
                    SELECT column_name
                    FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'products';
                """)
            )
            prod_cols = {r[0] for r in col_res.fetchall()}

            insert_cols = ["id", "name", "price", "cost_price", "stock_quantity", "status"]
            insert_vals = ["CAST(:id AS UUID)", ":name", ":price", ":cprice", ":qty", "'DRAFT'"]
            prod_params = {
                "id": new_id,
                "name": product_name,
                "price": selling_price,
                "cprice": cost_price,
                "qty": quantity,
            }

            if "category_id" in prod_cols and category_id is not None:
                insert_cols.append("category_id")
                insert_vals.append(":category_id")
                prod_params["category_id"] = category_id
            if "style_tag" in prod_cols:
                insert_cols.append("style_tag")
                insert_vals.append(":style_tag")
                prod_params["style_tag"] = "MODERN"
            if "description" in prod_cols:
                insert_cols.append("description")
                insert_vals.append(":description")
                prod_params["description"] = ""
            if "weight" in prod_cols:
                insert_cols.append("weight")
                insert_vals.append(":weight")
                prod_params["weight"] = 3000
            if "created_at" in prod_cols:
                insert_cols.append("created_at")
                insert_vals.append("CURRENT_TIMESTAMP")

            await db.execute(
                text(f"""
                    INSERT INTO products ({', '.join(insert_cols)})
                    VALUES ({', '.join(insert_vals)})
                """),
                prod_params,
            )

        before_tax = round(cost_price * quantity, 2)
        vat_amount = round(before_tax * (vat_rate / 100.0))
        total_amount = before_tax + vat_amount

        await db.execute(
            text("""
                INSERT INTO inventory_imports (
                    id, product_id, invoice_number, import_type, product_name, quantity,
                    import_cost_before_tax, vat_rate, vat_amount, total_amount,
                    supplier_name, supplier_tax_code, note, include_in_tax, created_at
                )
                VALUES (
                    CAST(:id AS UUID), CAST(:pid AS UUID), :inv, :itype, :pname, :qty,
                    :btax, :vrate, :vamt, :tot,
                    :sname, :stax, :note, TRUE, :now
                )
            """),
            {
                "id": str(uuid.uuid4()),
                "pid": product_id,
                "inv": invoice_number,
                "itype": import_type,
                "pname": product_name,
                "qty": quantity,
                "btax": before_tax,
                "vrate": vat_rate,
                "vamt": vat_amount,
                "tot": total_amount,
                "sname": supplier_name,
                "stax": supplier_tax_code,
                "note": note,
                "now": datetime.now(),
            },
        )

        await db.commit()
        return {
            "success": True,
            "message": f"Đã nhập kho +{quantity} '{product_name}' và ghi sổ hóa đơn {invoice_number}.",
        }
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        print(f"[Error Create Import Goods]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi lập phiếu nhập kho: {str(e)}")