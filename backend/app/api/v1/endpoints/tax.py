import uuid
import hashlib
import datetime
import traceback
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Body, Query
from fastapi.responses import HTMLResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.core.database import get_db
from app.api.deps import require_roles
from app.core.security import verify_password, get_password_hash
from app.services.inventory_schema import ensure_inventory_imports_schema

router = APIRouter()

VAT_STANDARD_RATE = 8.0  # Thuế suất GTGT 8% theo chính sách giảm thuế hiện hành
CIT_ESTIMATED_RATE = 20.0  # Thuế suất TNDN phổ thông 20% trên lợi nhuận chịu thuế


async def _ensure_tax_schema(db: AsyncSession) -> None:
    """Đảm bảo bảng kê khai và chứng từ nộp thuế tax_declarations luôn sẵn sàng."""
    await db.execute(text("""
        CREATE TABLE IF NOT EXISTS tax_declarations (
            id UUID PRIMARY KEY,
            tax_code VARCHAR(50) NOT NULL DEFAULT '0401990989',
            company_name VARCHAR(255) NOT NULL DEFAULT 'Công ty Nội thất Furniture AI Store',
            tax_type VARCHAR(255) NOT NULL,
            chapter_code VARCHAR(20) NOT NULL DEFAULT '754',
            sub_item_code VARCHAR(20) NOT NULL DEFAULT '1701',
            tax_authority VARCHAR(255) NOT NULL DEFAULT 'Cục Thuế TP. Đà Nẵng',
            tax_period VARCHAR(100) NOT NULL,
            amount NUMERIC(15, 2) NOT NULL DEFAULT 0,
            treasury_account VARCHAR(150) DEFAULT '7111 - Kho bạc Nhà nước',
            status VARCHAR(30) DEFAULT 'PAID',
            digital_signature TEXT,
            note TEXT DEFAULT '',
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
    """))
    await db.execute(text("""
        ALTER TABLE tax_declarations
        ADD COLUMN IF NOT EXISTS note TEXT DEFAULT '';
    """))
    await db.commit()


def _resolve_period_filter(period_type: str, period_value: Optional[str]):
    """Trả về điều kiện lọc SQL theo Tháng / Quý / Năm và nhãn hiển thị chuẩn."""
    now = datetime.datetime.now()
    ptype = (period_type or "MONTH").strip().upper()

    if ptype == "QUARTER":
        # Định dạng kỳ quý: "Q4/2026" hoặc "Quý 4/2026"
        quarter = (now.month - 1) // 3 + 1
        year = now.year
        if period_value:
            cleaned = period_value.upper().replace("QUÝ", "").replace("Q", "").strip()
            parts = cleaned.split("/")
            if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
                q_val = int(parts[0])
                y_val = int(parts[1])
                if 1 <= q_val <= 4 and 2000 <= y_val <= 2100:
                    quarter, year = q_val, y_val

        start_month = (quarter - 1) * 3 + 1
        start_dt = datetime.datetime(year, start_month, 1)
        if quarter == 4:
            end_dt = datetime.datetime(year + 1, 1, 1)
        else:
            end_dt = datetime.datetime(year, start_month + 3, 1)
        label = f"Quý {quarter}/{year}"
        return start_dt, end_dt, label

    if ptype == "YEAR":
        year = now.year
        if period_value:
            cleaned = period_value.upper().replace("NĂM", "").strip()
            if cleaned.isdigit() and 2000 <= int(cleaned) <= 2100:
                year = int(cleaned)
        start_dt = datetime.datetime(year, 1, 1)
        end_dt = datetime.datetime(year + 1, 1, 1)
        label = f"Năm {year}"
        return start_dt, end_dt, label

    # Mặc định theo tháng: "12/2026" hoặc "Tháng 12/2026"
    month, year = now.month, now.year
    if period_value:
        cleaned = period_value.upper().replace("THÁNG", "").strip()
        parts = cleaned.split("/")
        if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
            m_val = int(parts[0])
            y_val = int(parts[1])
            if 1 <= m_val <= 12 and 2000 <= y_val <= 2100:
                month, year = m_val, y_val

    start_dt = datetime.datetime(year, month, 1)
    if month == 12:
        end_dt = datetime.datetime(year + 1, 1, 1)
    else:
        end_dt = datetime.datetime(year, month + 1, 1)
    label = f"Tháng {month:02d}/{year}"
    return start_dt, end_dt, label


# ==============================================================================
# 1. API XÁC THỰC / THIẾT LẬP MÃ PIN CẤP 2
# ==============================================================================
# ==============================================================================
# 1. API XÁC THỰC / THIẾT LẬP MÃ PIN CẤP 2
# ==============================================================================
@router.post("/verify-pin")
async def verify_master_pin(
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_db),
    user_data: dict = Depends(require_roles(["ADMIN"]))
):
    try:
        user_id = user_data.get("sub")
        pin = str(payload.get("pin") or "").strip()
        if not pin or len(pin) < 4:
            raise HTTPException(status_code=400, detail="Mã PIN cấp 2 phải có từ 4 đến 6 chữ số.")

        sql = text("SELECT secondary_pin_hash FROM users WHERE id = CAST(:id AS UUID);")
        res = await db.execute(sql, {"id": user_id})
        user = res.mappings().first()

        if not user or not user["secondary_pin_hash"]:
            pin_hash = get_password_hash(pin)
            update_sql = text("UPDATE users SET secondary_pin_hash = :hash WHERE id = CAST(:id AS UUID);")
            await db.execute(update_sql, {"hash": pin_hash, "id": user_id})
            await db.commit()
            return {"success": True, "message": "Đã thiết lập mã PIN cấp 2 thành công."}

        if not verify_password(pin, user["secondary_pin_hash"]):
            raise HTTPException(status_code=401, detail="Mã PIN cấp 2 không chính xác.")

        return {"success": True, "message": "Xác thực mã PIN cấp 2 thành công."}
    except HTTPException as e:
        raise e
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi xác thực mã PIN: {str(e)}")


# ==============================================================================
# 2. API LẤY LỊCH SỬ NỘP THUẾ NGÂN SÁCH NHÀ NƯỚC
# ==============================================================================
@router.get("/history")
async def get_tax_history(
    db: AsyncSession = Depends(get_db),
    user_data: dict = Depends(require_roles(["ADMIN"]))
):
    try:
        await _ensure_tax_schema(db)
        sql = text("""
            SELECT id, tax_code, company_name, tax_type, chapter_code, sub_item_code,
                   tax_authority, tax_period, amount, treasury_account, status,
                   digital_signature, note, created_at
            FROM tax_declarations
            ORDER BY created_at DESC;
        """)
        res = await db.execute(sql)
        history = [dict(row) for row in res.mappings().all()]
        for item in history:
            item["id"] = str(item["id"])
            item["amount"] = float(item["amount"] or 0)
            item["created_at"] = (
                item["created_at"].strftime("%H:%M %d/%m/%Y")
                if item["created_at"]
                else ""
            )
        return {"success": True, "data": history}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Lỗi lấy lịch sử nộp thuế: {str(e)}")


# ==============================================================================
# 3. API TỔNG HỢP NGHĨA VỤ THUẾ 8% THỰC TẾ (ĐỐI TRỪ VAT ĐẦU VÀO & ĐÃ NỘP)
# ==============================================================================
@router.get("/monthly-summary")
async def get_monthly_tax_summary(
    period_type: str = Query("MONTH"),
    period_value: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    user_data: dict = Depends(require_roles(["ADMIN"]))
):
    try:
        await _ensure_tax_schema(db)
        await ensure_inventory_imports_schema(db)
        await db.commit()
        start_dt, end_dt, period_label = _resolve_period_filter(period_type, period_value)
        ptype = (period_type or "MONTH").strip().upper()

        # Kiểm tra cột thực tế của order_items và products để tương thích 100% CSDL 3NF
        oi_cols_res = await db.execute(text("""
            SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'order_items';
        """))
        oi_cols = {r[0] for r in oi_cols_res.fetchall()}

        p_cols_res = await db.execute(text("""
            SELECT column_name FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'products';
        """))
        p_cols = {r[0] for r in p_cols_res.fetchall()}

        price_candidates = []
        if "price" in oi_cols:
            price_candidates.append("NULLIF(oi.price, 0)")
        if "price" in p_cols:
            price_candidates.append("p.price")
        price_candidates.append("0")

        cost_candidates = []
        if "cost_price" in oi_cols:
            cost_candidates.append("NULLIF(oi.cost_price, 0)")
        if "cost_price" in p_cols:
            cost_candidates.append("p.cost_price")
        cost_candidates.append("0")

        prod_join_expr = "COALESCE(oi.product_id, ps.product_id)" if "product_id" in oi_cols else "ps.product_id"

        order_sql = text(f"""
            SELECT
                COUNT(DISTINCT o.id) AS total_orders,
                COALESCE(SUM(oi.quantity * COALESCE({', '.join(price_candidates)})), 0) AS total_revenue,
                COALESCE(SUM(oi.quantity * COALESCE({', '.join(cost_candidates)})), 0) AS total_cost
            FROM orders o
            JOIN order_items oi ON o.id = oi.order_id
            LEFT JOIN product_skus ps ON oi.sku_id = ps.id
            LEFT JOIN products p ON {prod_join_expr} = p.id
            WHERE o.status = 'DELIVERED'
              AND o.created_at >= :start_dt
              AND o.created_at < :end_dt;
        """)
        order_res = await db.execute(order_sql, {"start_dt": start_dt, "end_dt": end_dt})
        o_row = order_res.mappings().first()

        total_orders = int(o_row["total_orders"] or 0)
        total_revenue = round(float(o_row["total_revenue"] or 0.0))
        total_cost = round(float(o_row["total_cost"] or 0.0))
        total_profit = max(0, total_revenue - total_cost)
        output_vat_8 = round(total_revenue * (VAT_STANDARD_RATE / 100.0))

        input_vat_deductible = 0
        total_import_cost = 0
        import_invoices_count = 0
        imp_sql = text("""
            SELECT
                COUNT(*) AS inv_count,
                COALESCE(SUM(import_cost_before_tax), 0) AS import_cost,
                COALESCE(SUM(vat_amount), 0) AS input_vat
            FROM inventory_imports
            WHERE include_in_tax = TRUE
              AND created_at >= :start_dt
              AND created_at < :end_dt;
        """)
        imp_res = await db.execute(imp_sql, {"start_dt": start_dt, "end_dt": end_dt})
        i_row = imp_res.mappings().first()
        if i_row:
            import_invoices_count = int(i_row["inv_count"] or 0)
            total_import_cost = round(float(i_row["import_cost"] or 0.0))
            input_vat_deductible = round(float(i_row["input_vat"] or 0.0))

        net_vat_payable = max(0, output_vat_8 - input_vat_deductible)
        estimated_cit = round(total_profit * (CIT_ESTIMATED_RATE / 100.0))

        # Chỉ đối trừ đúng chứng từ thuộc kỳ đang chọn (không cộng nhầm Quý vào Tháng)
        if ptype == "MONTH":
            period_condition = "LOWER(TRIM(tax_period)) = LOWER(:plabel)"
        elif ptype == "QUARTER":
            q_num = (start_dt.month - 1) // 3 + 1
            m_labels = [f"tháng {m:02d}/{start_dt.year}" for m in range(start_dt.month, start_dt.month + 3)]
            period_condition = (
                f"(LOWER(TRIM(tax_period)) IN ('quý {q_num}/{start_dt.year}', 'q{q_num}/{start_dt.year}', "
                f"'{m_labels[0]}', '{m_labels[1]}', '{m_labels[2]}'))"
            )
        else:
            period_condition = f"tax_period LIKE '%{start_dt.year}%'"

        paid_sql = text(f"""
            SELECT COALESCE(SUM(ROUND(amount, 0)), 0) AS paid_amount
            FROM tax_declarations
            WHERE status = 'PAID'
              AND sub_item_code = '1701'
              AND {period_condition};
        """)
        paid_res = await db.execute(paid_sql, {"plabel": period_label})
        already_paid_vat = round(float(paid_res.scalar() or 0.0))
        remaining_vat_due = max(0, net_vat_payable - already_paid_vat)

        return {
            "success": True,
            "data": {
                "period": period_label,
                "period_type": ptype,
                "total_delivered_orders": total_orders,
                "total_revenue": total_revenue,
                "total_cost": total_cost,
                "total_profit": total_profit,
                "tax_rate_percent": VAT_STANDARD_RATE,
                "output_vat_8": output_vat_8,
                "import_invoices_count": import_invoices_count,
                "total_import_cost": total_import_cost,
                "input_vat_deductible": input_vat_deductible,
                "net_vat_payable": net_vat_payable,
                "already_paid_vat": already_paid_vat,
                "tax_amount_due": remaining_vat_due,
                "estimated_cit": estimated_cit,
                "cit_rate_percent": CIT_ESTIMATED_RATE
            }
        }
    except Exception as e:
        print(f"[Error Tax Summary]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi tổng hợp nghĩa vụ thuế: {str(e)}")


# ==============================================================================
# 4. API LẬP LỆNH NỘP THUẾ NGÂN SÁCH NHÀ NƯỚC & KÝ SỐ (MẪU C1-02/NS)
# ==============================================================================
@router.post("/pay-treasury-tax")
async def pay_treasury_tax(
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_db),
    user_data: dict = Depends(require_roles(["ADMIN"]))
):
    try:
        await _ensure_tax_schema(db)

        tax_code = str(payload.get("tax_code") or "0401990989").strip()
        company_name = str(payload.get("company_name") or "Công ty Nội thất Furniture AI Store").strip()
        tax_type = str(payload.get("tax_type") or "Thuế GTGT hàng sản xuất kinh doanh trong nước (8%)").strip()
        chapter_code = str(payload.get("chapter_code") or "754").strip()
        sub_item_code = str(payload.get("sub_item_code") or "1701").strip()
        tax_authority = str(payload.get("tax_authority") or "Cục Thuế TP. Đà Nẵng").strip()
        tax_period = str(payload.get("tax_period") or "Tháng 12/2026").strip()
        note = str(payload.get("note") or "").strip()
        amount = float(payload.get("amount") or 0.0)

        if amount <= 0:
            raise HTTPException(status_code=400, detail="Số tiền nộp thuế phải lớn hơn 0 VNĐ.")
        if not tax_period:
            raise HTTPException(status_code=400, detail="Vui lòng nhập kỳ kê khai thuế.")

        tax_id = str(uuid.uuid4())
        timestamp_str = datetime.datetime.now().strftime("%H:%M:%S %d/%m/%Y")

        # Tạo chữ ký số SHA-256 mô phỏng chứng thư số Token CA
        raw_sig_str = f"{tax_id}|{tax_code}|{sub_item_code}|{amount}|{timestamp_str}"
        digital_sig = "SHA256:" + hashlib.sha256(raw_sig_str.encode()).hexdigest().upper()

        sql = text("""
            INSERT INTO tax_declarations (
                id, tax_code, company_name, tax_type, chapter_code, sub_item_code,
                tax_authority, tax_period, amount, treasury_account, status, digital_signature, note
            )
            VALUES (
                CAST(:id AS UUID), :tax_code, :company, :tax_type, :chapter, :sub_item,
                :authority, :period, :amount, '7111 - Kho bạc Nhà nước', 'PAID', :sig, :note
            );
        """)
        await db.execute(sql, {
            "id": tax_id,
            "tax_code": tax_code,
            "company": company_name,
            "tax_type": tax_type,
            "chapter": chapter_code,
            "sub_item": sub_item_code,
            "authority": tax_authority,
            "period": tax_period,
            "amount": amount,
            "sig": digital_sig,
            "note": note
        })
        await db.commit()

        return {
            "success": True,
            "message": "Đã xuất lệnh nộp tiền Ngân sách Nhà nước và ký số thành công.",
            "data": {
                "transaction_id": tax_id,
                "tax_code": tax_code,
                "company_name": company_name,
                "tax_type": tax_type,
                "chapter_code": chapter_code,
                "sub_item_code": sub_item_code,
                "tax_authority": tax_authority,
                "tax_period": tax_period,
                "amount": amount,
                "treasury_account": "7111 - Kho bạc Nhà nước",
                "digital_signature": digital_sig,
                "note": note,
                "created_at": timestamp_str
            }
        }
    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        print(f"[Error Tax Treasury]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi nộp thuế: {str(e)}")


# ==============================================================================
# 5. API XUẤT CHỨNG TỪ GIẤY NỘP TIỀN VÀO NSNN (MẪU C1-02/NS)
# ==============================================================================
@router.get("/receipt/{tax_id}/print")
async def print_tax_receipt(tax_id: str, db: AsyncSession = Depends(get_db)):
    try:
        await _ensure_tax_schema(db)
        sql = text("SELECT * FROM tax_declarations WHERE id = CAST(:id AS UUID);")
        res = await db.execute(sql, {"id": tax_id})
        tax_data = res.mappings().first()

        if not tax_data:
            raise HTTPException(status_code=404, detail="Không tìm thấy chứng từ nộp thuế.")

        t = dict(tax_data)
        amount_fmt = f"{float(t.get('amount') or 0):,.0f}".replace(",", ".")
        created_str = t["created_at"].strftime("%d/%m/%Y %H:%M:%S") if t.get("created_at") else ""

        digital_sig = t.get("digital_signature") or "SHA256:VERIFIED_TREASURY_CA_SIGNATURE"
        sig_display = digital_sig[:42] + "..." if len(digital_sig) > 42 else digital_sig

        company_name = t.get("company_name") or "Công ty Nội thất Furniture AI Store"
        tax_code = t.get("tax_code") or "0401990989"
        tax_authority = t.get("tax_authority") or "Cục Thuế TP. Đà Nẵng"
        treasury_account = t.get("treasury_account") or "7111 - Kho bạc Nhà nước"
        tax_period = t.get("tax_period") or "N/A"
        tax_type = t.get("tax_type") or "Thuế GTGT hàng sản xuất kinh doanh trong nước (8%)"
        chapter_code = t.get("chapter_code") or "754"
        sub_item_code = t.get("sub_item_code") or "1701"
        note = t.get("note") or ""

        note_row_html = (
            f"<tr><td><b>Ghi chú chứng từ:</b></td><td colspan='3'>{note}</td></tr>"
            if note else ""
        )

        html_content = f"""
        <!DOCTYPE html>
        <html lang="vi">
        <head>
            <meta charset="UTF-8">
            <title>GIẤY NỘP TIỀN VÀO NGÂN SÁCH NHÀ NƯỚC - {t['id']}</title>
            <style>
                body {{ font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif; margin: 32px; color: #1a1a1a; background: #fff; }}
                .header {{ text-align: center; font-weight: bold; font-size: 14px; margin-bottom: 18px; line-height: 1.5; }}
                .title {{ text-align: center; font-size: 18px; font-weight: bold; margin: 14px 0 4px 0; text-transform: uppercase; }}
                .sub-title {{ text-align: center; font-style: italic; font-size: 13px; margin-bottom: 18px; }}
                .info-table {{ width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13.5px; }}
                .info-table td {{ padding: 6px 4px; vertical-align: top; }}
                .border-table {{ width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13.5px; }}
                .border-table th, .border-table td {{ border: 1px solid #222; padding: 9px; text-align: center; }}
                .border-table th {{ background-color: #f4f1ec; font-weight: bold; }}
                .sig-box {{ display: flex; justify-content: space-between; margin-top: 34px; text-align: center; font-size: 13.5px; }}
                .badge {{ border: 1.5px solid #2e5a36; color: #2e5a36; padding: 8px 14px; font-size: 11px; display: inline-block; font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif; font-weight: bold; margin-top: 10px; border-radius: 4px; }} 
            </style>
        </head>
        <body onload="window.print()">
            <div class="header">
                CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM<br>
                Độc lập - Tự do - Hạnh phúc<br>
                -------------------
            </div>
            
            <div class="title">GIẤY NỘP TIỀN VÀO NGÂN SÁCH NHÀ NƯỚC</div>
            <div class="sub-title">Mẫu số C1-02/NS (Ban hành kèm theo Thông tư số 84/2016/TT-BTC)</div>
            <div style="text-align: right; font-size: 12px; margin-bottom: 10px;">Mã tham chiếu: <b>{t['id']}</b></div>

            <table class="info-table">
                <tr>
                    <td style="width: 22%;"><b>Người nộp thuế:</b></td>
                    <td><b>{company_name}</b></td>
                    <td style="width: 16%;"><b>Mã số thuế:</b></td>
                    <td><b>{tax_code}</b></td>
                </tr>
                <tr>
                    <td><b>Địa chỉ trụ sở:</b></td>
                    <td colspan="3">Thành phố Đà Nẵng, Việt Nam</td>
                </tr>
                <tr>
                    <td><b>Cơ quan quản lý thu:</b></td>
                    <td>{tax_authority}</td>
                    <td><b>Tài khoản KBNN:</b></td>
                    <td>{treasury_account}</td>
                </tr>
                <tr>
                    <td><b>Kỳ kê khai thuế:</b></td>
                    <td><b>{tax_period}</b></td>
                    <td><b>Ngày lập chứng từ:</b></td>
                    <td>{created_str}</td>
                </tr>
                {note_row_html}
            </table>

            <table class="border-table">
                <thead>
                    <tr>
                        <th style="width: 50px;">STT</th>
                        <th>Nội dung các khoản nộp Ngân sách Nhà nước</th>
                        <th style="width: 100px;">Mã chương</th>
                        <th style="width: 110px;">Mã tiểu mục</th>
                        <th style="width: 160px;">Số tiền (VNĐ)</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td>1</td>
                        <td style="text-align: left;">{tax_type}</td>
                        <td>{chapter_code}</td>
                        <td>{sub_item_code}</td>
                        <td style="text-align: right; font-weight: bold;">{amount_fmt} VNĐ</td>
                    </tr>
                    <tr>
                        <td colspan="4" style="text-align: right; font-weight: bold;">TỔNG CỘNG TIỀN NỘP NGÂN SÁCH NHÀ NƯỚC:</td>
                        <td style="text-align: right; font-weight: bold;">{amount_fmt} VNĐ</td>
                    </tr>
                </tbody>
            </table>

            <div class="sig-box">
                <div>
                    <b>NGƯỜI NỘP TIỀN</b><br>
                    <i>(Ký, ghi rõ họ tên)</i><br><br><br><br>
                    <b>Lê Cảnh Việt Tín</b>
                </div>
                <div>
                    <b>XÁC NHẬN CỦA KHO BẠC NHÀ NƯỚC</b><br>
                    <i>(Ký số, đóng dấu điện tử)</i><br>
                    <div class="badge">
                        ĐÃ KÝ SỐ XÁC THỰC<br>
                        {sig_display}
                    </div>
                </div>
            </div>
        </body>
        </html>
        """
        return HTMLResponse(content=html_content, status_code=200)
    except HTTPException as e:
        raise e
    except Exception as e:
        print(f"[Error Print Tax]: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Lỗi in chứng từ: {str(e)}")