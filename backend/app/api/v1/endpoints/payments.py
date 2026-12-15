import hashlib
import hmac
import re
import urllib.parse
import uuid
from datetime import datetime
import traceback
from typing import Optional
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Body
from fastapi.responses import HTMLResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.core.database import get_db
from app.core.config import settings
from app.core.auth_guard import require_authenticated_user
from app.services.email_service import send_order_confirmed_email

router = APIRouter()


async def _resolve_customer_email(
    db: AsyncSession,
    raw_email: str,
    user_id: Optional[str],
    phone_number: str,
) -> Optional[str]:
    """Ưu tiên email từ payload; nếu trống thì tự tra cứu từ bảng users theo user_id hoặc SĐT."""
    if raw_email and "@" in raw_email:
        return raw_email.strip()

    try:
        if user_id and user_id.strip():
            res = await db.execute(
                text("SELECT email FROM users WHERE CAST(id AS TEXT) = :uid LIMIT 1;"),
                {"uid": user_id.strip()},
            )
            row = res.mappings().first()
            if row and row.get("email") and "@" in str(row["email"]):
                return str(row["email"]).strip()

        if phone_number and phone_number.strip():
            res = await db.execute(
                text("""
                    SELECT email FROM users
                    WHERE phone_number = :p
                    LIMIT 1;
                """),
                {"p": phone_number.strip()},
            )
            row = res.mappings().first()
            if row and row.get("email") and "@" in str(row["email"]):
                return str(row["email"]).strip()
    except Exception:
        pass

    return None


def _normalize_uuid(val: Optional[str]) -> Optional[str]:
    if not val or not str(val).strip():
        return None
    try:
        return str(uuid.UUID(str(val).strip()))
    except Exception:
        return None


async def _validate_order_items(db: AsyncSession, items: list) -> list:
    if not isinstance(items, list) or not items:
        raise HTTPException(status_code=400, detail="Đơn hàng phải có ít nhất một sản phẩm.")

    normalized_items = []
    quantities = {}
    for item in items:
        if not isinstance(item, dict):
            raise HTTPException(status_code=400, detail="Thông tin sản phẩm không hợp lệ.")

        product_id = _normalize_uuid(item.get("product_id") or item.get("id"))
        try:
            quantity = int(item.get("quantity") or 0)
        except (TypeError, ValueError):
            quantity = 0
        if not product_id or quantity <= 0:
            raise HTTPException(status_code=400, detail="Sản phẩm hoặc số lượng không hợp lệ.")

        try:
            price = float(item.get("price") or 0)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Giá sản phẩm không hợp lệ.")
        if price < 0:
            raise HTTPException(status_code=400, detail="Giá sản phẩm không hợp lệ.")

        normalized_items.append({
            "product_id": product_id,
            "quantity": quantity,
            "price": price,
        })
        quantities[product_id] = quantities.get(product_id, 0) + quantity

    for product_id, requested_quantity in quantities.items():
        res = await db.execute(text("""
            SELECT COALESCE(stock_quantity, 0) AS stock_quantity, status
            FROM products
            WHERE id = CAST(:pid AS UUID)
            FOR UPDATE;
        """), {"pid": product_id})
        product = res.mappings().first()
        if not product or str(product["status"] or "").upper() != "PUBLISHED":
            raise HTTPException(status_code=400, detail="Sản phẩm không tồn tại hoặc chưa được kinh doanh.")
        reserved_res = await db.execute(text("""
            SELECT COALESCE(SUM(oi.quantity), 0)
            FROM order_items oi
            JOIN orders o ON o.id = oi.order_id
            WHERE oi.product_id = CAST(:pid AS UUID)
              AND o.status IN ('PENDING', 'PAID')
              AND COALESCE(o.stock_deducted, FALSE) = FALSE
        """), {"pid": product_id})
        reserved = int(reserved_res.scalar() or 0)
        available = max(0, int(product["stock_quantity"] or 0) - reserved)
        if requested_quantity > available:
            raise HTTPException(
                status_code=400,
                detail=f"Số lượng đặt vượt tồn kho khả dụng ({available}).",
            )

    return normalized_items


def _vnpay_signing_payload(params: dict) -> str:
    unsigned = {
        key: value
        for key, value in params.items()
        if key not in ("vnp_SecureHash", "vnp_SecureHashType")
    }
    return "&".join(
        f"{urllib.parse.quote_plus(key)}={urllib.parse.quote_plus(str(value))}"
        for key, value in sorted(unsigned.items())
    )


def _verify_vnpay_signature(params: dict) -> bool:
    provided_hash = str(params.get("vnp_SecureHash") or "")
    secret = str(getattr(settings, "VNPAY_HASH_SECRET", "") or "")
    if not provided_hash or not secret:
        return False

    expected_hash = hmac.new(
        secret.encode("utf-8"),
        _vnpay_signing_payload(params).encode("utf-8"),
        hashlib.sha512,
    ).hexdigest()
    return hmac.compare_digest(expected_hash.lower(), provided_hash.lower())


def _extract_user_phone(current_user: dict) -> str:
    return str(
        current_user.get("phone_number")
        or current_user.get("phone")
        or ""
    ).strip()


# --------------------------------------------------------------------------
# 1. API TẠO ĐƯỜNG DẪN THANH TOÁN VNPAY (BẮT BUỘC ĐĂNG NHẬP)
# --------------------------------------------------------------------------
@router.post("/create-vnpay-url")
@router.post("/create-vnpay-url/")
async def create_vnpay_url(
    request: Request,
    payload: dict = Body(...),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db)
):
    try:
        amount = float(payload.get("amount") or payload.get("total_amount") or 0)
        shipping_fee = float(payload.get("shipping_fee") or 0)
        customer_name = str(
            payload.get("customer_name")
            or current_user.get("full_name")
            or "Khach hang"
        ).strip()
        phone_number = str(
            payload.get("phone_number")
            or _extract_user_phone(current_user)
        ).strip()
        raw_email = str(
            payload.get("customer_email")
            or payload.get("email")
            or current_user.get("email")
            or ""
        ).strip()
        user_id = _normalize_uuid(str(current_user.get("id") or current_user.get("sub") or ""))
        shipping_address = str(payload.get("shipping_address") or "").strip()
        items = payload.get("items") or []

        if amount <= 0:
            raise HTTPException(status_code=400, detail="Số tiền thanh toán phải lớn hơn 0!")

        items = await _validate_order_items(db, items)
        resolved_email = await _resolve_customer_email(db, raw_email, user_id, phone_number)
        order_id = str(uuid.uuid4())

        sql_order = text("""
            INSERT INTO orders (
                id, user_id, customer_name, phone_number, customer_email,
                shipping_address, shipping_fee, total_amount, status, stock_deducted,
                carrier_name
            )
            VALUES (
                CAST(:id AS UUID),
                CAST(:uid AS UUID),
                :cname, :phone, :cemail,
                :addr, :sfee, :amt, 'PENDING', FALSE,
                'Giao Hàng Nhanh (GHN)'
            );
        """)
        await db.execute(sql_order, {
            "id": order_id,
            "uid": user_id,
            "cname": customer_name,
            "phone": phone_number,
            "cemail": resolved_email,
            "addr": shipping_address,
            "sfee": shipping_fee,
            "amt": amount
        })

        for item in items:
            await db.execute(text("""
                INSERT INTO order_items (id, order_id, product_id, quantity, price)
                VALUES (CAST(:id AS UUID), CAST(:oid AS UUID), CAST(:pid AS UUID), :qty, :price);
            """), {
                "id": str(uuid.uuid4()),
                "oid": order_id,
                "pid": item["product_id"],
                "qty": item["quantity"],
                "price": item["price"],
            })

        await db.commit()

        vnp_TmnCode = getattr(settings, 'VNPAY_TMN_CODE', '2QX5B6Y4')
        vnp_HashSecret = getattr(settings, 'VNPAY_HASH_SECRET', 'K4L8M1N2P3Q5R6S7T8U9V0W1X2Y3Z4A5')
        vnp_Url = getattr(settings, 'VNPAY_PAYMENT_URL', 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html')
        vnp_ReturnUrl = getattr(settings, 'VNPAY_RETURN_URL', 'http://127.0.0.1:8005/api/v1/payments/vnpay-return')

        client_ip = request.client.host if (request.client and request.client.host) else "127.0.0.1"
        now = datetime.now()
        create_date = now.strftime("%Y%m%d%H%M%S")
        txn_ref = order_id.replace('-', '')[:20]

        vnp_params = {
            "vnp_Version": "2.1.0",
            "vnp_Command": "pay",
            "vnp_TmnCode": vnp_TmnCode,
            "vnp_Amount": str(int(amount * 100)),
            "vnp_CurrCode": "VND",
            "vnp_TxnRef": txn_ref,
            "vnp_OrderInfo": f"Thanh toan don hang {txn_ref}",
            "vnp_OrderType": "other",
            "vnp_Locale": "vn",
            "vnp_ReturnUrl": vnp_ReturnUrl,
            "vnp_IpAddr": client_ip,
            "vnp_CreateDate": create_date
        }

        sorted_params = sorted(vnp_params.items())
        query_parts = [f"{urllib.parse.quote_plus(k)}={urllib.parse.quote_plus(str(v))}" for k, v in sorted_params]
        query_string = "&".join(query_parts)

        secure_hash = hmac.new(
            vnp_HashSecret.encode('utf-8'),
            query_string.encode('utf-8'),
            hashlib.sha512
        ).hexdigest()

        payment_url = f"{vnp_Url}?{query_string}&vnp_SecureHash={secure_hash}"

        return {
            "success": True,
            "payment_url": payment_url,
            "order_id": order_id
        }

    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        print(f"[Error Create VNPAY URL]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi hệ thống khi tạo VNPAY: {str(e)}")


# --------------------------------------------------------------------------
# 1B. API ĐẶT HÀNG COD (BẮT BUỘC ĐĂNG NHẬP)
# --------------------------------------------------------------------------
@router.post("/create-cod-order")
@router.post("/cod")
async def create_cod_order(
    background_tasks: BackgroundTasks,
    payload: dict = Body(...),
    current_user: dict = Depends(require_authenticated_user),
    db: AsyncSession = Depends(get_db)
):
    try:
        amount = float(payload.get("amount") or payload.get("total_amount") or 0)
        shipping_fee = float(payload.get("shipping_fee") or 0)
        customer_name = str(
            payload.get("customer_name")
            or current_user.get("full_name")
            or "Khách hàng"
        ).strip()
        phone_number = str(
            payload.get("phone_number")
            or _extract_user_phone(current_user)
        ).strip()
        raw_email = str(
            payload.get("customer_email")
            or payload.get("email")
            or current_user.get("email")
            or ""
        ).strip()
        user_id = _normalize_uuid(str(current_user.get("id") or current_user.get("sub") or ""))
        shipping_address = str(payload.get("shipping_address") or "").strip()
        items = payload.get("items") or []

        if amount <= 0:
            raise HTTPException(status_code=400, detail="Tổng tiền đơn hàng phải lớn hơn 0!")

        items = await _validate_order_items(db, items)
        resolved_email = await _resolve_customer_email(db, raw_email, user_id, phone_number)
        order_id = str(uuid.uuid4())

        await db.execute(text("""
            INSERT INTO orders (
                id, user_id, customer_name, phone_number, customer_email,
                shipping_address, shipping_fee, total_amount, status, stock_deducted,
                carrier_name
            )
            VALUES (
                CAST(:id AS UUID),
                CAST(:uid AS UUID),
                :cname, :phone, :cemail,
                :addr, :sfee, :amt, 'PENDING', FALSE,
                'Giao Hàng Nhanh (GHN)'
            );
        """), {
            "id": order_id,
            "uid": user_id,
            "cname": customer_name,
            "phone": phone_number,
            "cemail": resolved_email,
            "addr": shipping_address,
            "sfee": shipping_fee,
            "amt": amount,
        })

        for item in items:
            await db.execute(text("""
                INSERT INTO order_items (id, order_id, product_id, quantity, price)
                VALUES (CAST(:id AS UUID), CAST(:oid AS UUID), CAST(:pid AS UUID), :qty, :price);
            """), {
                "id": str(uuid.uuid4()),
                "oid": order_id,
                "pid": item["product_id"],
                "qty": item["quantity"],
                "price": item["price"],
            })

        await db.commit()

        if resolved_email:
            items_res = await db.execute(text("""
                SELECT oi.product_id, oi.quantity, oi.price,
                       COALESCE(p.name, 'Sản phẩm nội thất') AS name
                FROM order_items oi
                LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(oi.product_id AS TEXT)
                WHERE CAST(oi.order_id AS TEXT) = :oid;
            """), {"oid": order_id})
            items_list = [
                {
                    "product_id": str(r["product_id"]),
                    "name": r["name"],
                    "quantity": int(r["quantity"] or 1),
                    "price": float(r["price"] or 0),
                }
                for r in items_res.mappings().all()
            ]
            subtotal_amt = max(0.0, amount - shipping_fee)

            background_tasks.add_task(
                send_order_confirmed_email,
                to_email=resolved_email,
                order_code=order_id[:8].upper(),
                ghn_order_code="",
                customer_name=customer_name,
                phone_number=phone_number,
                shipping_address=shipping_address,
                items=items_list,
                subtotal=subtotal_amt,
                shipping_fee=shipping_fee,
                total_amount=amount,
                payment_method="Thanh toán khi nhận hàng (COD)",
            )

        return {
            "success": True,
            "message": "Đặt hàng COD thành công!",
            "order_id": order_id,
        }
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        print(f"[Error Create COD Order]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi đặt hàng COD: {str(e)}")


# --------------------------------------------------------------------------
# 2. API CALLBACK TỪ CỔNG VNPAY (GIỮ CÔNG KHAI CHO REDIRECT TRÌNH DUYỆT)
# --------------------------------------------------------------------------
@router.get("/vnpay-return")
@router.get("/vnpay-return/")
async def vnpay_return(
    request: Request,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db)
):
    params = dict(request.query_params)
    if not _verify_vnpay_signature(params):
        return HTMLResponse(
            content="<h1>Không thể xác thực phản hồi thanh toán VNPAY.</h1>",
            status_code=400,
        )

    response_code = params.get("vnp_ResponseCode", "")
    txn_ref = params.get("vnp_TxnRef", "")
    amount_text = params.get("vnp_Amount", "")
    bank_code = params.get("vnp_BankCode", "VNPAY")
    transaction_no = params.get("vnp_TransactionNo", "")
    if not re.fullmatch(r"\d+", amount_text):
        return HTMLResponse(
            content="<h1>Số tiền trong phản hồi thanh toán không hợp lệ.</h1>",
            status_code=400,
        )
    amount_minor = int(amount_text)
    amount = amount_minor // 100
    is_success = response_code == "00" and params.get("vnp_TransactionStatus") == "00"

    if is_success:
        if not re.fullmatch(r"[a-fA-F0-9]{20}", txn_ref):
            return HTMLResponse(
                content="<h1>Mã đơn hàng trong phản hồi thanh toán không hợp lệ.</h1>",
                status_code=400,
            )

        try:
            order_res = await db.execute(text("""
                SELECT * FROM orders
                WHERE REPLACE(CAST(id AS TEXT), '-', '') LIKE :prefix
                FOR UPDATE
                LIMIT 2;
            """), {"prefix": f"{txn_ref}%"})
            matching_orders = order_res.mappings().all()
            if len(matching_orders) != 1:
                await db.rollback()
                return HTMLResponse(
                    content="<h1>Không tìm thấy đơn hàng tương ứng với giao dịch.</h1>",
                    status_code=400,
                )

            order_row = matching_orders[0]
            expected_amount = int(round(float(order_row.get("total_amount") or 0) * 100))
            if amount_minor != expected_amount:
                await db.rollback()
                return HTMLResponse(
                    content="<h1>Số tiền giao dịch không khớp với đơn hàng.</h1>",
                    status_code=400,
                )

            old_status = str(order_row.get("status") or "").upper()
            if old_status not in ("PENDING", "PAID"):
                await db.rollback()
                return HTMLResponse(
                    content="<h1>Trạng thái đơn hàng không cho phép xác nhận thanh toán.</h1>",
                    status_code=400,
                )

            if old_status == "PENDING":
                await db.execute(text("""
                    UPDATE orders
                    SET status = 'PAID'
                    WHERE id = CAST(:oid AS UUID);
                """), {"oid": str(order_row["id"])})
            await db.commit()

            if old_status == "PENDING":
                oid = str(order_row["id"])
                recipient_email = await _resolve_customer_email(
                    db=db,
                    raw_email=str(order_row.get("customer_email") or ""),
                    user_id=str(order_row.get("user_id") or "") or None,
                    phone_number=str(order_row.get("phone_number") or ""),
                )

                if recipient_email:
                    items_res = await db.execute(text("""
                        SELECT oi.product_id, oi.quantity, oi.price,
                               COALESCE(p.name, 'Sản phẩm nội thất') AS name
                        FROM order_items oi
                        LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(oi.product_id AS TEXT)
                        WHERE CAST(oi.order_id AS TEXT) = :oid
                    """), {"oid": oid})
                    items_list = [
                        {
                            "product_id": str(r["product_id"]),
                            "name": r["name"],
                            "quantity": int(r["quantity"] or 1),
                            "price": float(r["price"] or 0),
                        }
                        for r in items_res.mappings().all()
                    ]

                    total_amt = float(order_row.get("total_amount") or amount)
                    ship_fee = float(order_row.get("shipping_fee") or 0)
                    subtotal_amt = max(0.0, total_amt - ship_fee)

                    background_tasks.add_task(
                        send_order_confirmed_email,
                        to_email=recipient_email,
                        order_code=oid[:8].upper(),
                        ghn_order_code=order_row.get("tracking_code") or "",
                        customer_name=order_row.get("customer_name") or "Quý khách",
                        phone_number=order_row.get("phone_number") or "",
                        shipping_address=order_row.get("shipping_address") or "",
                        items=items_list,
                        subtotal=subtotal_amt,
                        shipping_fee=ship_fee,
                        total_amount=total_amt,
                        payment_method=f"VNPAY ({bank_code})",
                    )

        except Exception as e:
            await db.rollback()
            print(f"[Error VNPAY Return DB Update]: {e}")
            raise HTTPException(status_code=500, detail="Không thể cập nhật trạng thái thanh toán.")

    title = "Thanh Toán VNPAY Thành Công!" if is_success else "Thanh Toán Thất Bại Hoặc Đã Hủy"
    color = "#28a745" if is_success else "#dc3545"
    icon = "✅" if is_success else "❌"
    message = (
        f"Giao dịch <b>#{transaction_no}</b> qua ngân hàng <b>{bank_code}</b> với số tiền "
        f"<b>{amount:,} VNĐ</b> đã được xác nhận thành công."
        if is_success else
        f"Giao dịch chưa hoàn tất (Mã phản hồi VNPAY: <b>{response_code}</b>)."
    )

    html_content = f"""
    <!DOCTYPE html>
    <html lang="vi">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>{title}</title>
        <style>
            body {{
                background-color: #FAF8F5;
                color: #2C2621;
                font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
                display: flex;
                align-items: center;
                justify-content: center;
                height: 100vh;
                margin: 0;
            }}
            .card {{
                background-color: #FFFFFF;
                border: 1px solid #EAE4DC;
                border-radius: 16px;
                padding: 36px 40px;
                max-width: 480px;
                text-align: center;
                box-shadow: 0 14px 30px rgba(44, 38, 33, 0.06);
            }}
            .icon {{ font-size: 44px; margin-bottom: 12px; }}
            h2 {{ color: {color}; margin: 0 0 12px 0; font-size: 22px; }}
            p {{ color: #6E655D; font-size: 14px; line-height: 1.6; margin-bottom: 24px; }}
            .btn-group {{ display: flex; gap: 12px; justify-content: center; }}
            a {{
                text-decoration: none;
                padding: 10px 18px;
                border-radius: 8px;
                font-weight: 600;
                font-size: 13px;
            }}
            .btn-primary {{ background-color: #2C2621; color: #FAF8F5; }}
            .btn-secondary {{ background-color: #F3EFEA; color: #2C2621; border: 1px solid #EAE4DC; }}
        </style>
    </head>
    <body>
        <div class="card">
            <div class="icon">{icon}</div>
            <h2>{title}</h2>
            <p>{message}</p>
            <p style="font-size: 12px; color: #9A9086;">Đang tự động quay về đơn mua của bạn sau 3 giây...</p>
            <div class="btn-group">
                <a href="http://localhost:5173/my-orders" class="btn-primary">Đơn Mua Của Tôi</a>
                <a href="http://localhost:5173/" class="btn-secondary">Về Trang Chủ</a>
            </div>
        </div>
        <script>
            setTimeout(function() {{
                window.location.href = "http://localhost:5173/my-orders";
            }}, 3000);
        </script>
    </body>
    </html>
    """
    return HTMLResponse(content=html_content, status_code=200)