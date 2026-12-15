import os
import re
import uuid
import traceback
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Body, UploadFile, File
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.core.database import get_db
from app.core.auth_guard import require_authenticated_user

router = APIRouter()

ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_VIDEO_EXTS = {".mp4", ".webm", ".ogg", ".mov"}
MAX_IMAGE_SIZE = 5 * 1024 * 1024   # 5MB
MAX_VIDEO_SIZE = 25 * 1024 * 1024  # 25MB
INTERNAL_ROLES = {"ADMIN", "STAFF", "CSKH", "LOGISTICS"}


async def _get_table_columns(db: AsyncSession, table_name: str) -> Dict[str, Dict[str, Any]]:
    res = await db.execute(
        text("""
            SELECT column_name, data_type, is_nullable, column_default
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = :tbl;
        """),
        {"tbl": table_name},
    )
    return {
        row[0]: {
            "data_type": row[1],
            "is_nullable": row[2],
            "column_default": row[3],
        }
        for row in res.fetchall()
    }


async def _get_locked_user_identity(db: AsyncSession, current_user: dict) -> dict:
    """Truy vấn SĐT và Họ tên gốc từ bảng users trong PostgreSQL để khóa cứng định danh."""
    fallback_phone = str(current_user.get("phone_number") or current_user.get("phone") or "").strip()
    fallback_name = str(current_user.get("full_name") or current_user.get("email") or "Khách hàng").strip()
    user_id = str(current_user.get("id") or "").strip()

    if not user_id:
        return {"phone": fallback_phone, "full_name": fallback_name}

    try:
        res = await db.execute(
            text("""
                SELECT
                    COALESCE(
                        NULLIF(TRIM(to_jsonb(u)->>'phone_number'), ''),
                        NULLIF(TRIM(to_jsonb(u)->>'phone'), ''),
                        ''
                    ) AS db_phone,
                    COALESCE(
                        NULLIF(TRIM(to_jsonb(u)->>'full_name'), ''),
                        NULLIF(TRIM(to_jsonb(u)->>'email'), ''),
                        :fname
                    ) AS db_name
                FROM users u
                WHERE u.id = CAST(:uid AS UUID)
                LIMIT 1;
            """),
            {"uid": user_id, "fname": fallback_name},
        )
        row = res.mappings().first()
        if row:
            return {
                "phone": str(row["db_phone"] or fallback_phone).strip(),
                "full_name": str(row["db_name"] or fallback_name).strip(),
            }
    except Exception:
        pass

    return {"phone": fallback_phone, "full_name": fallback_name}


def _require_internal_staff(current_user: dict) -> None:
    if str(current_user.get("role") or "").upper() not in INTERNAL_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Bạn không có quyền truy cập dữ liệu hội thoại của khách hàng khác!",
        )


async def _inspect_chat_table(db: AsyncSession) -> dict:
    target_table = None
    for tbl in ("cskh_messages", "support_messages", "live_chat_messages", "chat_messages"):
        res = await db.execute(
            text("SELECT to_regclass(:tname);"),
            {"tname": f"public.{tbl}"}
        )
        if res.scalar():
            target_table = tbl
            break

    if not target_table:
        target_table = "cskh_messages"
        await db.execute(text("""
            CREATE TABLE IF NOT EXISTS cskh_messages (
                id UUID PRIMARY KEY,
                user_phone VARCHAR(50) NOT NULL,
                user_name VARCHAR(255) DEFAULT 'Khách hàng',
                sender VARCHAR(30) NOT NULL DEFAULT 'USER',
                message TEXT NOT NULL DEFAULT '',
                image_url TEXT,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
        """))
        await db.commit()

    await db.execute(text(f"ALTER TABLE {target_table} ADD COLUMN IF NOT EXISTS image_url TEXT;"))
    await db.commit()

    columns = await _get_table_columns(db, target_table)
    col_names = list(columns.keys())

    phone_col = next((c for c in col_names if "phone" in c), "user_phone")
    msg_col = next((c for c in col_names if any(k in c for k in ("message", "content", "text", "body"))), "message")
    img_col = next((c for c in col_names if "image" in c or "img" in c or "photo" in c), "image_url")

    excluded = {
        "id", phone_col, msg_col, img_col,
        "customer_name", "user_name", "created_at", "updated_at", "is_read"
    }
    sender_col = next(
        (c for c in col_names if c not in excluded and any(k in c for k in ("sender", "role", "type", "staff", "from", "author"))),
        None
    )
    if not sender_col:
        sender_col = next((c for c in col_names if c not in excluded), None)

    if not sender_col:
        sender_col = "sender"
        await db.execute(text(f"ALTER TABLE {target_table} ADD COLUMN IF NOT EXISTS sender VARCHAR(30) DEFAULT 'USER';"))
        await db.commit()
        columns["sender"] = {"data_type": "character varying", "is_nullable": "YES", "column_default": "'USER'"}

    name_col = next((c for c in col_names if c in ("customer_name", "user_name", "full_name", "name")), None)

    return {
        "table": target_table,
        "columns": columns,
        "phone_col": phone_col,
        "msg_col": msg_col,
        "img_col": img_col,
        "sender_col": sender_col,
        "name_col": name_col,
        "is_bool_sender": columns[sender_col]["data_type"] == "boolean"
    }


async def _ensure_review_schema(db: AsyncSession) -> None:
    """Đảm bảo các cột theo dõi phản hồi và bảng review_replies luôn sẵn sàng."""
    await db.execute(text("""
        ALTER TABLE product_reviews
        ADD COLUMN IF NOT EXISTS needs_reply BOOLEAN DEFAULT TRUE;
    """))
    await db.execute(text("""
        ALTER TABLE product_reviews
        ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
    """))
    await db.execute(text("""
        CREATE TABLE IF NOT EXISTS review_replies (
            id UUID PRIMARY KEY,
            review_id UUID NOT NULL REFERENCES product_reviews(id) ON DELETE CASCADE,
            sender_role VARCHAR(30) NOT NULL DEFAULT 'CSKH',
            sender_name VARCHAR(255) NOT NULL DEFAULT 'Chuyên viên CSKH',
            message TEXT NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
    """))
    await db.commit()


def _is_staff_value(val) -> bool:
    if isinstance(val, bool):
        return val
    return str(val or "").strip().upper() in ("STAFF", "CSKH", "ADMIN", "SUPPORT", "TRUE", "1")


def _encode_sender_value(raw_sender: str, is_bool: bool):
    is_staff = str(raw_sender or "").strip().upper() in ("STAFF", "CSKH", "ADMIN", "SUPPORT")
    if is_bool:
        return is_staff
    return "CSKH" if is_staff else "USER"


def _normalize_phone(phone: str) -> str:
    digits = re.sub(r"\D", "", str(phone or ""))
    if digits.startswith("84") and len(digits) >= 11:
        digits = "0" + digits[2:]
    return digits


# --------------------------------------------------------------------------
# 0. API UPLOAD HÌNH ẢNH / VIDEO CHO LIVE CHAT CSKH (BẮT BUỘC ĐĂNG NHẬP)
# --------------------------------------------------------------------------
@router.post("/live-chat/upload-image")
@router.post("/upload-image")
async def upload_live_chat_image(
    file: UploadFile = File(...),
    current_user: dict = Depends(require_authenticated_user),
):
    try:
        ctype = (file.content_type or "").lower()
        is_image = ctype.startswith("image/")
        is_video = ctype.startswith("video/")

        if not is_image and not is_video:
            raise HTTPException(status_code=400, detail="Chỉ hỗ trợ tệp hình ảnh (JPG, PNG, WEBP) hoặc video (MP4, WEBM)!")

        ext = os.path.splitext(file.filename or "")[1].lower()
        if is_image:
            if ext not in ALLOWED_IMAGE_EXTS:
                ext = ".jpg"
            max_bytes = MAX_IMAGE_SIZE
        else:
            if ext not in ALLOWED_VIDEO_EXTS:
                ext = ".mp4"
            max_bytes = MAX_VIDEO_SIZE

        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Tệp đính kèm bị rỗng!")
        if len(content) > max_bytes:
            raise HTTPException(
                status_code=400,
                detail="Dung lượng video tối đa là 25MB!" if is_video else "Dung lượng ảnh tối đa là 5MB!",
            )

        upload_dir = os.path.join("static", "uploads", "cskh")
        os.makedirs(upload_dir, exist_ok=True)

        filename = f"chat_{uuid.uuid4().hex[:12]}{ext}"
        file_path = os.path.join(upload_dir, filename)

        with open(file_path, "wb") as f:
            f.write(content)

        media_url = f"/static/uploads/cskh/{filename}"
        return {
            "success": True,
            "image_url": media_url,
            "url": media_url,
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"[Error Upload CSKH Media]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tải tệp lên: {str(e)}")


# --------------------------------------------------------------------------
# 1. API CHO WIDGET LIVE CHAT CỦA KHÁCH HÀNG (KHÓA CỨNG SĐT THEO CSDL)
# --------------------------------------------------------------------------
@router.get("/live-chat/messages")
@router.get("/messages")
async def get_live_chat_messages(
    user_phone: Optional[str] = Query(None),
    phone_number: Optional[str] = Query(None),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db)
):
    try:
        role = str(current_user.get("role") or "USER").upper()
        identity = await _get_locked_user_identity(db, current_user)

        # Khách hàng (USER) bắt buộc chỉ được xem đúng SĐT trong CSDL của chính mình
        if role in INTERNAL_ROLES:
            phone = (user_phone or phone_number or identity["phone"] or "").strip()
        else:
            phone = identity["phone"]

        if not phone:
            return {"success": True, "locked_phone": "", "data": []}

        meta = await _inspect_chat_table(db)
        tbl = meta["table"]
        p_col, s_col, m_col, i_col = meta["phone_col"], meta["sender_col"], meta["msg_col"], meta["img_col"]

        sql = text(f"""
            SELECT id, {p_col} AS user_phone, {s_col} AS raw_sender, {m_col} AS message, {i_col} AS image_url, created_at
            FROM {tbl}
            WHERE {p_col} = :phone
            ORDER BY created_at ASC;
        """)
        res = await db.execute(sql, {"phone": phone})
        rows = [dict(r) for r in res.mappings().all()]

        for r in rows:
            r["id"] = str(r["id"])
            is_staff = _is_staff_value(r.pop("raw_sender", None))
            r["sender"] = "CSKH" if is_staff else "USER"
            r["sender_role"] = r["sender"]
            r["is_staff"] = is_staff
            r["content"] = r["message"]
            r["image_url"] = r.get("image_url") or None
            r["created_at"] = r["created_at"].strftime("%H:%M %d/%m") if r["created_at"] else ""

        return {"success": True, "locked_phone": phone, "data": rows}
    except Exception as e:
        print(f"[Error Get Live Chat]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tải tin nhắn CSKH: {str(e)}")


@router.post("/live-chat/send")
@router.post("/messages")
async def send_live_chat_message(
    payload: dict = Body(...),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db)
):
    try:
        meta = await _inspect_chat_table(db)
        tbl = meta["table"]
        p_col, s_col, m_col, i_col = meta["phone_col"], meta["sender_col"], meta["msg_col"], meta["img_col"]

        role = str(current_user.get("role") or "USER").upper()
        identity = await _get_locked_user_identity(db, current_user)

        # Khóa cứng SĐT và vai trò người gửi đối với khách hàng
        if role in INTERNAL_ROLES:
            phone = str(payload.get("user_phone") or payload.get("phone_number") or identity["phone"] or "").strip()
            raw_sender = str(payload.get("sender") or payload.get("sender_role") or "CSKH")
            raw_cname = str(payload.get("customer_name") or payload.get("user_name") or "").strip()
            customer_name = raw_cname or "Khách hàng"
        else:
            phone = identity["phone"]
            raw_sender = "USER"
            customer_name = identity["full_name"]

        message = str(payload.get("message") or payload.get("content") or "").strip()
        image_url = str(payload.get("image_url") or "").strip() or None

        if not phone:
            raise HTTPException(
                status_code=400,
                detail="Tài khoản của bạn chưa có số điện thoại định danh trong hệ thống!",
            )
        if not message and not image_url:
            raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung hoặc đính kèm tệp!")

        insert_cols = ["id", p_col, s_col, m_col, i_col]
        insert_vals = ["CAST(:id AS UUID)", ":phone", ":sender", ":msg", ":img_url"]
        params = {
            "id": str(uuid.uuid4()),
            "phone": phone,
            "sender": _encode_sender_value(raw_sender, meta["is_bool_sender"]),
            "msg": message,
            "img_url": image_url
        }

        if meta["name_col"]:
            insert_cols.append(meta["name_col"])
            insert_vals.append(":cname")
            params["cname"] = customer_name

        for col_name, col_info in meta["columns"].items():
            if col_name not in insert_cols and col_info["is_nullable"] == "NO" and not col_info["column_default"]:
                if col_info["data_type"] == "boolean":
                    insert_cols.append(col_name)
                    insert_vals.append(":def_bool")
                    params["def_bool"] = False
                elif col_info["data_type"] in ("integer", "numeric", "bigint"):
                    insert_cols.append(col_name)
                    insert_vals.append("0")
                else:
                    insert_cols.append(col_name)
                    insert_vals.append("''")

        sql = text(f"""
            INSERT INTO {tbl} ({', '.join(insert_cols)})
            VALUES ({', '.join(insert_vals)});
        """)
        await db.execute(sql, params)
        await db.commit()
        return {"success": True, "locked_phone": phone, "message": "Đã gửi tin nhắn thành công!"}
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        print(f"[Error Send Live Chat]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi gửi tin nhắn CSKH: {str(e)}")


# --------------------------------------------------------------------------
# 2. API CHO BÀN ĐIỀU HÀNH CSKH PORTAL (/tickets & TRA CỨU ĐƠN HÀNG KHÁCH)
# --------------------------------------------------------------------------
@router.get("/tickets")
async def get_cskh_tickets(
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db)
):
    _require_internal_staff(current_user)
    try:
        meta = await _inspect_chat_table(db)
        tbl = meta["table"]
        p_col, s_col, m_col, i_col = meta["phone_col"], meta["sender_col"], meta["msg_col"], meta["img_col"]
        cname_expr = f"COALESCE(NULLIF({meta['name_col']}, ''), 'Khách hàng')" if meta["name_col"] else "'Khách hàng'"

        sql = text(f"""
            SELECT DISTINCT ON ({p_col})
                {p_col} AS id,
                {p_col} AS phone_number,
                {cname_expr} AS customer_name,
                {s_col} AS raw_sender,
                {m_col} AS last_message,
                {i_col} AS last_image_url,
                created_at AS raw_time
            FROM {tbl}
            WHERE {p_col} IS NOT NULL AND {p_col} <> ''
            ORDER BY {p_col}, created_at DESC;
        """)
        res = await db.execute(sql)
        tickets = [dict(r) for r in res.mappings().all()]

        tickets.sort(key=lambda x: x["raw_time"] or "", reverse=True)
        for t in tickets:
            is_staff = _is_staff_value(t.pop("raw_sender", None))
            prefix = "NV: " if is_staff else ""
            has_img = bool(t.pop("last_image_url", None))
            raw_msg = str(t.get("last_message") or "").strip()

            if has_img and raw_msg:
                preview_text = f"[Tệp đính kèm] {raw_msg}"
            elif has_img:
                preview_text = "[Đã gửi tệp đính kèm]"
            else:
                preview_text = raw_msg

            t["last_message"] = f"{prefix}{preview_text}"
            t["updated_at"] = t["raw_time"].strftime("%H:%M %d/%m") if t["raw_time"] else ""
            t.pop("raw_time", None)

        return {"success": True, "data": tickets}
    except HTTPException:
        raise
    except Exception as e:
        print(f"[Error CSKH Tickets]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tải danh sách hội thoại CSKH: {str(e)}")


@router.get("/tickets/{phone_number}/orders")
async def get_cskh_customer_orders(
    phone_number: str,
    customer_name: Optional[str] = Query(None),
    keyword: Optional[str] = Query(None),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db)
):
    _require_internal_staff(current_user)
    try:
        order_cols = await _get_table_columns(db, "orders")
        if not order_cols:
            return {"success": True, "data": []}

        user_cols = await _get_table_columns(db, "users")
        item_cols = await _get_table_columns(db, "order_items")

        norm_phone = _normalize_phone(phone_number)
        raw_phone = phone_number.strip()
        cname = (customer_name or "").strip()
        kw = (keyword or "").strip()

        where_clauses = [
            "UPPER(COALESCE(o.status::text, '')) NOT IN ('CART', 'IN_CART', 'DRAFT', 'GIO_HANG')"
        ]
        params: Dict[str, Any] = {}

        if kw:
            kw_digits = _normalize_phone(kw)
            kw_filters = ["CAST(o.id AS TEXT) ILIKE :kw_like"]
            params["kw_like"] = f"%{kw}%"

            for col in order_cols:
                if any(k in col for k in ("phone", "code", "tracking", "waybill", "ghn", "name")):
                    kw_filters.append(f"CAST(o.{col} AS TEXT) ILIKE :kw_like")
            if kw_digits and len(kw_digits) >= 6:
                for p_col in [c for c in order_cols if "phone" in c]:
                    kw_filters.append(f"REGEXP_REPLACE(COALESCE(o.{p_col}::text, ''), '\\D', '', 'g') LIKE :kw_phone")
                params["kw_phone"] = f"%{kw_digits}%"

            where_clauses.append(f"({' OR '.join(kw_filters)})")
        else:
            match_filters = []
            phone_cols = [c for c in order_cols if "phone" in c]
            if phone_cols and (norm_phone or raw_phone):
                params["raw_phone"] = raw_phone
                params["norm_phone"] = norm_phone
                for p_col in phone_cols:
                    match_filters.append(
                        f"(COALESCE(o.{p_col}::text, '') = :raw_phone "
                        f"OR REGEXP_REPLACE(COALESCE(o.{p_col}::text, ''), '\\D', '', 'g') = :norm_phone)"
                    )

            has_user_join = "user_id" in order_cols and bool(user_cols)
            if has_user_join:
                u_phone_cols = [c for c in user_cols if "phone" in c]
                for up_col in u_phone_cols:
                    if norm_phone or raw_phone:
                        params["raw_phone"] = raw_phone
                        params["norm_phone"] = norm_phone
                        match_filters.append(
                            f"(COALESCE(u.{up_col}::text, '') = :raw_phone "
                            f"OR REGEXP_REPLACE(COALESCE(u.{up_col}::text, ''), '\\D', '', 'g') = :norm_phone)"
                        )

                if cname and cname.lower() not in ("khách hàng", "customer", "user"):
                    params["cname_lower"] = cname.lower()
                    for un_col in [c for c in ("full_name", "username", "name", "email") if c in user_cols]:
                        match_filters.append(f"LOWER(COALESCE(u.{un_col}::text, '')) = :cname_lower")

            if not match_filters:
                return {"success": True, "data": []}

            where_clauses.append(f"({' OR '.join(match_filters)})")

        join_user_sql = "LEFT JOIN users u ON o.user_id = u.id" if ("user_id" in order_cols and user_cols) else ""
        order_by_col = "o.created_at DESC" if "created_at" in order_cols else "o.id DESC"

        sql = text(f"""
            SELECT o.*
            FROM orders o
            {join_user_sql}
            WHERE {' AND '.join(where_clauses)}
            ORDER BY {order_by_col}
            LIMIT 30;
        """)
        res = await db.execute(sql, params)
        raw_orders = [dict(r) for r in res.mappings().all()]

        formatted_orders: List[Dict[str, Any]] = []
        for row in raw_orders:
            oid = str(row.get("id"))

            order_code = (
                row.get("order_code")
                or row.get("code")
                or f"#{oid.split('-')[0].upper()}"
            )

            tracking_code = None
            for t_key in (
                "ghn_order_code",
                "tracking_code",
                "waybill_code",
                "shipping_code",
                "carrier_code",
                "tracking_number",
                "ma_van_don",
            ):
                val = row.get(t_key)
                if val and str(val).strip():
                    tracking_code = str(val).strip()
                    break

            shipping_carrier = (
                row.get("shipping_provider")
                or row.get("carrier")
                or row.get("carrier_name")
                or ("GHN Express" if "ghn_order_code" in order_cols else "Giao Hàng Nhanh (GHN)")
            )
            if str(shipping_carrier).strip().lower() in (
                "",
                "furniture express logistics",
                "đang điều phối",
                "giao hàng tiêu chuẩn",
            ):
                shipping_carrier = "Giao Hàng Nhanh (GHN)"

            total_amount = float(
                row.get("total_amount")
                or row.get("final_amount")
                or row.get("total_price")
                or 0
            )

            shipping_phone = (
                row.get("shipping_phone")
                or row.get("customer_phone")
                or row.get("phone")
                or row.get("recipient_phone")
                or raw_phone
            )

            shipping_address = (
                row.get("shipping_address")
                or row.get("delivery_address")
                or row.get("address")
                or ""
            )

            created_val = row.get("created_at")
            created_str = created_val.strftime("%H:%M %d/%m/%Y") if hasattr(created_val, "strftime") else str(created_val or "")

            items_list: List[Dict[str, Any]] = []
            if item_cols and "order_id" in item_cols:
                qty_col = "quantity" if "quantity" in item_cols else ("qty" if "qty" in item_cols else "1")
                price_col = "price" if "price" in item_cols else "0"
                item_sql = text(f"""
                    SELECT
                        COALESCE(p.name, 'Sản phẩm nội thất') AS product_name,
                        COALESCE(oi.{qty_col}, 1) AS quantity,
                        COALESCE(oi.{price_col}, 0) AS price
                    FROM order_items oi
                    LEFT JOIN products p ON oi.product_id = p.id
                    WHERE oi.order_id = CAST(:oid AS UUID);
                """)
                try:
                    item_res = await db.execute(item_sql, {"oid": oid})
                    for it in item_res.mappings().all():
                        items_list.append({
                            "product_name": it["product_name"],
                            "quantity": int(it["quantity"] or 1),
                            "price": float(it["price"] or 0),
                        })
                except Exception:
                    pass

            formatted_orders.append({
                "id": oid,
                "order_code": str(order_code),
                "tracking_code": tracking_code,
                "shipping_carrier": str(shipping_carrier),
                "status": str(row.get("status") or "PENDING").upper(),
                "payment_method": str(row.get("payment_method") or "COD").upper(),
                "payment_status": str(row.get("payment_status") or "").upper(),
                "total_amount": total_amount,
                "shipping_phone": str(shipping_phone or ""),
                "shipping_address": str(shipping_address),
                "created_at": created_str,
                "items": items_list,
            })

        return {"success": True, "data": formatted_orders}
    except HTTPException:
        raise
    except Exception as e:
        print(f"[Error Get Customer Orders CSKH]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tải đơn hàng khách hàng: {str(e)}")


@router.get("/tickets/{phone_number}/messages")
async def get_cskh_ticket_messages(
    phone_number: str,
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db)
):
    _require_internal_staff(current_user)
    try:
        meta = await _inspect_chat_table(db)
        tbl = meta["table"]
        p_col, s_col, m_col, i_col = meta["phone_col"], meta["sender_col"], meta["msg_col"], meta["img_col"]

        sql = text(f"""
            SELECT id, {p_col} AS phone_number, {s_col} AS raw_sender, {m_col} AS message, {i_col} AS image_url, created_at
            FROM {tbl}
            WHERE {p_col} = :phone
            ORDER BY created_at ASC;
        """)
        res = await db.execute(sql, {"phone": phone_number.strip()})
        rows = [dict(r) for r in res.mappings().all()]
        for r in rows:
            r["id"] = str(r["id"])
            is_staff = _is_staff_value(r.pop("raw_sender", None))
            r["sender"] = "STAFF" if is_staff else "CUSTOMER"
            r["image_url"] = r.get("image_url") or None
            r["created_at"] = r["created_at"].strftime("%H:%M %d/%m") if r["created_at"] else ""
        return {"success": True, "data": rows}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi tải nội dung hội thoại: {str(e)}")


@router.post("/tickets/{phone_number}/messages")
async def post_cskh_ticket_reply(
    phone_number: str,
    payload: dict = Body(...),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db)
):
    _require_internal_staff(current_user)
    try:
        meta = await _inspect_chat_table(db)
        tbl = meta["table"]
        p_col, s_col, m_col, i_col = meta["phone_col"], meta["sender_col"], meta["msg_col"], meta["img_col"]

        raw_sender = str(payload.get("sender") or "STAFF")
        message = str(payload.get("message") or "").strip()
        image_url = str(payload.get("image_url") or "").strip() or None

        if not message and not image_url:
            raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung hoặc đính kèm tệp!")

        insert_cols = ["id", p_col, s_col, m_col, i_col]
        insert_vals = ["CAST(:id AS UUID)", ":phone", ":sender", ":msg", ":img_url"]
        params = {
            "id": str(uuid.uuid4()),
            "phone": phone_number.strip(),
            "sender": _encode_sender_value(raw_sender, meta["is_bool_sender"]),
            "msg": message,
            "img_url": image_url
        }

        if meta["name_col"]:
            insert_cols.append(meta["name_col"])
            insert_vals.append("'Khách hàng'")

        for col_name, col_info in meta["columns"].items():
            if col_name not in insert_cols and col_info["is_nullable"] == "NO" and not col_info["column_default"]:
                if col_info["data_type"] == "boolean":
                    insert_cols.append(col_name)
                    insert_vals.append(":def_bool")
                    params["def_bool"] = False
                else:
                    insert_cols.append(col_name)
                    insert_vals.append("''")

        sql = text(f"""
            INSERT INTO {tbl} ({', '.join(insert_cols)})
            VALUES ({', '.join(insert_vals)});
        """)
        await db.execute(sql, params)
        await db.commit()
        return {"success": True, "message": "Đã gửi phản hồi cho khách hàng!"}
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"Lỗi gửi phản hồi CSKH: {str(e)}")


# --------------------------------------------------------------------------
# 3. API TỔNG HỢP & PHẢN HỒI ĐÁNH GIÁ SẢN PHẨM
# --------------------------------------------------------------------------
@router.get("/reviews")
async def get_all_reviews_for_cskh(
    filter_type: Optional[str] = Query("ALL"),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db)
):
    _require_internal_staff(current_user)
    try:
        await _ensure_review_schema(db)

        conditions = ["1=1"]
        if filter_type == "UNREPLIED":
            conditions.append("COALESCE(pr.needs_reply, TRUE) = TRUE")
        elif filter_type == "LOW_RATING":
            conditions.append("pr.rating <= 3")

        where_clause = " AND ".join(conditions)

        sql = text(f"""
            SELECT 
                pr.id, pr.product_id, pr.user_name, pr.rating, pr.comment, pr.image_url,
                COALESCE(pr.needs_reply, TRUE) AS needs_reply,
                COALESCE(pr.last_activity_at, pr.created_at) AS last_activity_at,
                pr.created_at,
                COALESCE(p.name, 'Sản phẩm nội thất') AS product_name,
                pi.image_url AS product_image
            FROM product_reviews pr
            LEFT JOIN products p ON pr.product_id = p.id
            LEFT JOIN (
                SELECT DISTINCT ON (product_id) product_id, image_url
                FROM product_images ORDER BY product_id, is_primary DESC, id
            ) pi ON pr.product_id = pi.product_id
            WHERE {where_clause}
            ORDER BY COALESCE(pr.last_activity_at, pr.created_at) DESC;
        """)
        res = await db.execute(sql)
        reviews = [dict(r) for r in res.mappings().all()]

        res_count = await db.execute(text("""
            SELECT COUNT(*) FROM product_reviews pr WHERE COALESCE(pr.needs_reply, TRUE) = TRUE;
        """))
        unreplied_count = int(res_count.scalar() or 0)

        for r in reviews:
            rev_id = str(r["id"])
            r["id"] = rev_id
            r["product_id"] = str(r["product_id"])
            r["created_at"] = r["created_at"].strftime("%H:%M %d/%m/%Y") if r["created_at"] else ""
            r["last_activity_at"] = r["last_activity_at"].strftime("%H:%M %d/%m/%Y") if r["last_activity_at"] else r["created_at"]

            res_rep = await db.execute(text("""
                SELECT id, sender_role, sender_name, message, created_at
                FROM review_replies
                WHERE review_id = CAST(:rid AS UUID)
                ORDER BY created_at ASC;
            """), {"rid": rev_id})
            replies = [dict(rep) for rep in res_rep.mappings().all()]
            for rep in replies:
                rep["id"] = str(rep["id"])
                rep["created_at"] = rep["created_at"].strftime("%H:%M %d/%m/%Y") if rep["created_at"] else ""
            r["replies"] = replies

        return {
            "success": True,
            "unreplied_count": unreplied_count,
            "data": reviews
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"[Error Get CSKH Reviews]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tải danh sách đánh giá CSKH: {str(e)}")


@router.post("/reviews/{review_id}/reply")
async def cskh_reply_review(
    review_id: str,
    payload: dict = Body(...),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db)
):
    _require_internal_staff(current_user)
    try:
        await _ensure_review_schema(db)

        sender_name = str(payload.get("sender_name") or current_user["full_name"] or "Chuyên viên CSKH").strip()
        message = str(payload.get("message") or "").strip()
        if not message:
            raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung phản hồi khách hàng!")

        await db.execute(text("""
            INSERT INTO review_replies (id, review_id, sender_role, sender_name, message)
            VALUES (CAST(:id AS UUID), CAST(:rid AS UUID), 'CSKH', :sname, :msg);
        """), {
            "id": str(uuid.uuid4()),
            "rid": review_id,
            "sname": sender_name,
            "msg": message
        })

        await db.execute(text("""
            UPDATE product_reviews
            SET needs_reply = FALSE,
                last_activity_at = CURRENT_TIMESTAMP
            WHERE id = CAST(:rid AS UUID);
        """), {"rid": review_id})

        await db.commit()
        return {"success": True, "message": "Đã gửi phản hồi CSKH lên trang sản phẩm!"}
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        print(f"[Error CSKH Reply Review]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi phản hồi đánh giá: {str(e)}")