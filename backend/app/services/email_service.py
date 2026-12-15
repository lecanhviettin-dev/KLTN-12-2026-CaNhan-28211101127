import mimetypes
import os
import smtplib
import traceback
from email.mime.image import MIMEImage
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any, Dict, List, Optional
from app.core.config import settings


def _format_vnd(amount: Any) -> str:
    try:
        return f"{int(round(float(amount or 0))):,}".replace(",", ".") + " VNĐ"
    except Exception:
        return "0 VNĐ"


def _attach_inline_image(msg: MIMEMultipart, cid: str, file_path: str) -> bool:
    """Đính kèm ảnh nội bộ vào email với subtype tường minh (hỗ trợ cả .webp, .jpg, .png)."""
    try:
        if not file_path or not os.path.isfile(file_path):
            return False

        mime_type, _ = mimetypes.guess_type(file_path)
        subtype = "jpeg"
        if mime_type and mime_type.startswith("image/"):
            subtype = mime_type.split("/", 1)[1].lower()
        else:
            ext = os.path.splitext(file_path)[1].lower().lstrip(".")
            if ext in ("jpg", "jpeg"):
                subtype = "jpeg"
            elif ext in ("png", "webp", "gif", "bmp"):
                subtype = ext

        with open(file_path, "rb") as img_file:
            img_bytes = img_file.read()

        mime_img = MIMEImage(img_bytes, _subtype=subtype)
        mime_img.add_header("Content-ID", f"<{cid}>")
        mime_img.add_header("Content-Disposition", "inline", filename=os.path.basename(file_path))
        msg.attach(mime_img)
        return True
    except Exception as e:
        print(f"[Email Service Warning] Không thể nhúng ảnh {file_path}: {e}")
        return False


def _send_smtp_html(
    to_email: str,
    subject: str,
    html_body: str,
    inline_images: Optional[Dict[str, str]] = None,
) -> bool:
    smtp_host = getattr(settings, "SMTP_HOST", None) or os.getenv("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(getattr(settings, "SMTP_PORT", None) or os.getenv("SMTP_PORT", 587))
    smtp_user = getattr(settings, "SMTP_USER", None) or os.getenv("SMTP_USER")
    smtp_pass = getattr(settings, "SMTP_PASSWORD", None) or os.getenv("SMTP_PASSWORD")
    from_name = getattr(settings, "SMTP_FROM_NAME", None) or os.getenv("SMTP_FROM_NAME", "Furniture AI Store")

    if not to_email or "@" not in str(to_email):
        print(f"[Email Service Skip] Email khách hàng không hợp lệ: {to_email}")
        return False

    if not smtp_user or not smtp_pass:
        print(f"[Email Service Warning] Chưa cấu hình SMTP_USER / SMTP_PASSWORD. Bỏ qua gửi mail tới {to_email} ({subject}).")
        return False

    try:
        has_valid_images = bool(
            inline_images and any(p and os.path.isfile(p) for p in inline_images.values())
        )

        if has_valid_images:
            msg = MIMEMultipart("related")
            alt_part = MIMEMultipart("alternative")
            alt_part.attach(MIMEText(html_body, "html", "utf-8"))
            msg.attach(alt_part)

            for cid, file_path in (inline_images or {}).items():
                _attach_inline_image(msg, cid, file_path)
        else:
            msg = MIMEMultipart("alternative")
            msg.attach(MIMEText(html_body, "html", "utf-8"))

        msg["Subject"] = subject
        msg["From"] = f"{from_name} <{smtp_user}>"
        msg["To"] = str(to_email).strip()

        with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(smtp_user, smtp_pass)
            server.sendmail(smtp_user, [str(to_email).strip()], msg.as_string())

        print(f"[Email Service] Đã gửi email '{subject}' tới {to_email}")
        return True
    except Exception:
        print(f"[Email Service Error] Lỗi gửi mail tới {to_email}:\n{traceback.format_exc()}")
        return False


def _render_items_rows(items: Optional[List[Dict[str, Any]]]) -> str:
    if not items:
        return """
        <tr>
            <td colspan="3" style="padding:12px;color:#6E655D;text-align:center;font-size:13px;">
                Chi tiết sản phẩm nội thất theo đơn hàng
            </td>
        </tr>
        """
    rows = []
    for it in items:
        name = it.get("product_name") or it.get("name") or "Sản phẩm nội thất"
        qty = int(it.get("quantity") or 1)
        price = float(it.get("price") or 0)
        subtotal = price * qty
        price_display = _format_vnd(subtotal) if price > 0 else "Theo đơn hàng"
        rows.append(
            f"""
            <tr style="border-bottom:1px solid #EAE4DC;">
                <td style="padding:10px 8px;color:#2C2621;font-size:13.5px;">{name}</td>
                <td style="padding:10px 8px;color:#6E655D;text-align:center;font-size:13.5px;">x{qty}</td>
                <td style="padding:10px 8px;color:#2C2621;text-align:right;font-weight:600;font-size:13.5px;">{price_display}</td>
            </tr>
            """
        )
    return "".join(rows)


def _render_shipping_stepper(active_step: int, is_cancelled: bool = False) -> str:
    """Hiển thị thanh tiến trình 4 bước giao nhận trực quan trong email."""
    if is_cancelled:
        return """
        <div style="background:#FDF2F2;border:1px solid #E5B8B8;border-radius:10px;padding:12px 16px;margin:18px 0;color:#8C3B3B;font-size:13px;font-weight:600;text-align:center;">
            Trạng thái hiện tại: Đơn hàng đã dừng xử lý / Hủy vận chuyển
        </div>
        """

    steps = [
        (1, "Đã xác nhận"),
        (2, "Bàn giao GHN"),
        (3, "Đang giao hàng"),
        (4, "Giao thành công"),
    ]
    cells = []
    for step_num, label in steps:
        done = step_num <= active_step
        is_current = step_num == active_step
        bg_dot = "#2C2621" if is_current else ("#4A6344" if done else "#E5DDD3")
        txt_color = "#2C2621" if done else "#9A9086"
        weight = "700" if is_current else ("600" if done else "400")
        cells.append(
            f"""
            <td style="width:25%;text-align:center;vertical-align:top;padding:6px 4px;">
                <div style="width:24px;height:24px;line-height:24px;border-radius:999px;background:{bg_dot};color:#FFFFFF;font-size:11px;font-weight:700;margin:0 auto 6px;">
                    {step_num}
                </div>
                <div style="font-size:11.5px;color:{txt_color};font-weight:{weight};line-height:1.3;">
                    {label}
                </div>
            </td>
            """
        )

    return f"""
    <div style="background:#FAF8F5;border:1px solid #EAE4DC;border-radius:12px;padding:14px 10px;margin:18px 0;">
        <table style="width:100%;border-collapse:collapse;">
            <tr>{''.join(cells)}</tr>
        </table>
    </div>
    """


def send_order_status_email(
    to_email: str,
    status_stage: str,
    customer_name: str = "Quý khách",
    order_code: str = "",
    tracking_code: Optional[str] = None,
    shipping_address: str = "",
    shipping_phone: str = "",
    expected_delivery: Optional[str] = None,
    total_amount: float = 0,
    items: Optional[List[Dict[str, Any]]] = None,
    note: Optional[str] = None,
) -> bool:
    """
    Gửi email cập nhật mọi chặng vận chuyển đơn hàng cho khách hàng:
    - READY_TO_PICK: Đã đóng gói & bàn giao vận đơn cho Giao Hàng Nhanh (GHN)
    - PICKED: Shipper GHN đã lấy hàng rời kho
    - DELIVERING / SHIPPING: Đơn hàng đang trên đường giao tới khách
    - DELIVERED: Giao hàng thành công & kích hoạt hậu mãi
    - CANCELLED / RETURNED: Hủy đơn hoặc hoàn trả hàng
    """
    frontend_url = getattr(settings, "FRONTEND_URL", None) or os.getenv("FRONTEND_URL", "http://localhost:5173")
    stage = (status_stage or "").strip().upper()

    stage_configs = {
        "READY_TO_PICK": {
            "step": 2,
            "badge": "ĐÃ BÀN GIAO VẬN CHUYỂN",
            "badge_bg": "#F3EFEA",
            "badge_color": "#8C6D53",
            "subject": f"[Furniture AI Store] Đơn hàng #{order_code} đã có mã vận đơn Giao Hàng Nhanh",
            "headline": f"Đơn hàng #{order_code} đã sẵn sàng bàn giao cho Giao Hàng Nhanh",
            "intro": "Kiện hàng nội thất của bạn đã được kiểm tra chất lượng, đóng gói chống sốc và khởi tạo vận đơn trên hệ thống Giao Hàng Nhanh (GHN).",
            "tip_title": "Thông tin vận chuyển:",
            "tip_body": "Bưu tá GHN sẽ đến kho tiếp nhận kiện hàng trong thời gian sớm nhất. Bạn có thể theo dõi hành trình trực tiếp trên trang Đơn mua của tôi.",
            "is_cancelled": False,
        },
        "PICKED": {
            "step": 2,
            "badge": "ĐÃ LẤY HÀNG RỜI KHO",
            "badge_bg": "#F3EFEA",
            "badge_color": "#5C4D3C",
            "subject": f"[Furniture AI Store] Đơn hàng #{order_code} đã được shipper GHN tiếp nhận",
            "headline": f"Shipper GHN đã lấy kiện hàng #{order_code} rời kho",
            "intro": "Đơn vị vận chuyển Giao Hàng Nhanh đã tiếp nhận thành công đơn hàng của bạn và đang đưa vào tuyến trung chuyển.",
            "tip_title": "Lưu ý hành trình:",
            "tip_body": "Thời gian giao hàng tiêu chuẩn từ 1 – 3 ngày làm việc tùy khu vực nhận hàng.",
            "is_cancelled": False,
        },
        "DELIVERING": {
            "step": 3,
            "badge": "ĐANG GIAO HÀNG TỚI BẠN",
            "badge_bg": "#EEF2EC",
            "badge_color": "#4A6344",
            "subject": f"[Furniture AI Store] Đơn hàng #{order_code} đang trên đường giao đến bạn",
            "headline": f"Bưu tá GHN đang giao đơn hàng #{order_code} tới địa chỉ của bạn",
            "intro": "Đơn hàng của bạn đã tới bưu cục phát và đang được nhân viên giao hàng vận chuyển đến tận nơi.",
            "tip_title": "Lưu ý khi nhận hàng:",
            "tip_body": "Vui lòng giữ liên lạc qua số điện thoại nhận hàng. Bạn được kiểm tra ngoại quan kiện hàng trước khi ký nhận.",
            "is_cancelled": False,
        },
        "SHIPPING": {
            "step": 3,
            "badge": "ĐANG VẬN CHUYỂN",
            "badge_bg": "#EEF2EC",
            "badge_color": "#4A6344",
            "subject": f"[Furniture AI Store] Cập nhật vận chuyển đơn hàng #{order_code}",
            "headline": f"Đơn hàng #{order_code} đang được vận chuyển",
            "intro": "Kiện hàng của bạn đang trong quá trình giao nhận từ kho Furniture AI Store tới địa chỉ nhận hàng.",
            "tip_title": "Lưu ý khi nhận hàng:",
            "tip_body": "Vui lòng để ý điện thoại từ nhân viên giao hàng trong khung giờ hành chính.",
            "is_cancelled": False,
        },
        "DELIVERED": {
            "step": 4,
            "badge": "GIAO HÀNG THÀNH CÔNG",
            "badge_bg": "#EEF2EC",
            "badge_color": "#4A6344",
            "subject": f"[Furniture AI Store] Đơn hàng #{order_code} đã được giao thành công",
            "headline": f"Giao hàng và nhận hàng thành công #{order_code}",
            "intro": "Cảm ơn bạn đã tin tưởng lựa chọn Furniture AI Store. Đơn hàng của bạn đã hoàn tất giao nhận nguyên vẹn.",
            "tip_title": "Chính sách hậu mãi đã kích hoạt:",
            "tip_body": "Đổi trả miễn phí trong 7 ngày nếu phát sinh lỗi kỹ thuật hoặc trầy xước vận chuyển, kèm bảo hành kết cấu 12 tháng tận nhà.",
            "is_cancelled": False,
        },
        "CANCELLED": {
            "step": 0,
            "badge": "ĐƠN HÀNG ĐÃ HỦY",
            "badge_bg": "#FDF2F2",
            "badge_color": "#8C3B3B",
            "subject": f"[Furniture AI Store] Xác nhận hủy đơn hàng #{order_code}",
            "headline": f"Đơn hàng #{order_code} đã được hủy",
            "intro": "Đơn hàng và vận đơn liên quan (nếu có) đã được hủy trên hệ thống của Furniture AI Store.",
            "tip_title": "Hỗ trợ hoàn tiền & đặt lại:",
            "tip_body": "Nếu bạn đã thanh toán trực tuyến qua VNPAY, bộ phận kế toán sẽ hoàn tiền về tài khoản gốc trong 1 – 3 ngày làm việc.",
            "is_cancelled": True,
        },
        "RETURNED": {
            "step": 0,
            "badge": "ĐƠN HÀNG HOÀN TRẢ",
            "badge_bg": "#FDF2F2",
            "badge_color": "#8C3B3B",
            "subject": f"[Furniture AI Store] Thông báo hoàn trả vận đơn #{order_code}",
            "headline": f"Kiện hàng #{order_code} đang được hoàn về kho",
            "intro": "Đơn vị vận chuyển Giao Hàng Nhanh ghi nhận trạng thái hoàn trả hàng do không thể liên hệ người nhận hoặc theo yêu cầu chuyển hoàn.",
            "tip_title": "Hỗ trợ giao lại:",
            "tip_body": "Nếu bạn vẫn có nhu cầu nhận sản phẩm, vui lòng nhắn trực tiếp qua Live Chat CSKH để được hỗ trợ lên lịch giao lại.",
            "is_cancelled": True,
        },
    }

    cfg = stage_configs.get(stage, stage_configs["SHIPPING"])
    stepper_html = _render_shipping_stepper(cfg["step"], cfg["is_cancelled"])
    items_html = _render_items_rows(items)

    tracking_line = (
        f"<p style='margin:4px 0;'><b>Mã vận đơn GHN:</b> <span style='color:#4A6344;font-weight:700;'>{tracking_code}</span></p>"
        if tracking_code
        else ""
    )
    expected_line = (
        f"<p style='margin:4px 0;'><b>Thời gian giao dự kiến:</b> {expected_delivery}</p>"
        if expected_delivery and not cfg["is_cancelled"]
        else ""
    )
    phone_line = f" - {shipping_phone}" if shipping_phone else ""
    note_line = f"<p style='margin:6px 0 0;color:#6E655D;'><b>Ghi chú cập nhật:</b> {note}</p>" if note else ""

    total_row_html = ""
    if float(total_amount or 0) > 0:
        total_row_html = f"""
        <tfoot>
          <tr style="border-top:1px solid #DCD3C6;">
            <td colspan="2" style="padding:12px 8px;text-align:right;font-weight:700;font-size:14px;color:#2C2621;">Tổng giá trị đơn hàng:</td>
            <td style="padding:12px 8px;text-align:right;font-weight:700;font-size:15px;color:#4A6344;">{_format_vnd(total_amount)}</td>
          </tr>
        </tfoot>
        """

    html = f"""
    <div style="font-family:'Be Vietnam Pro','Segoe UI',Arial,sans-serif;background-color:#FAF8F5;padding:26px 16px;">
      <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #EAE4DC;">
        
        <div style="background:#2C2621;padding:24px 28px;color:#FAF8F5;">
          <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#C8B8A6;margin-bottom:6px;">
            FURNITURE AI STORE &bull; CẬP NHẬT VẬN CHUYỂN
          </div>
          <h2 style="margin:0;color:#FAF8F5;font-size:20px;font-weight:600;line-height:1.35;">
            {cfg['headline']}
          </h2>
          <div style="margin-top:12px;">
            <span style="display:inline-block;background:{cfg['badge_bg']};color:{cfg['badge_color']};font-size:11px;font-weight:700;letter-spacing:0.6px;padding:4px 12px;border-radius:999px;">
              {cfg['badge']}
            </span>
          </div>
        </div>

        <div style="padding:26px 28px;color:#2C2621;font-size:14px;line-height:1.65;">
          <p style="margin-top:0;">Xin chào <b>{customer_name or 'Quý khách'}</b>,</p>
          <p>{cfg['intro']}</p>

          {stepper_html}

          <div style="background:#FAF8F5;border:1px solid #EAE4DC;border-radius:10px;padding:14px 16px;margin:16px 0;font-size:13.5px;">
            <p style="margin:4px 0;"><b>Mã đơn hàng:</b> #{order_code}</p>
            {tracking_line}
            {expected_line}
            <p style="margin:4px 0;"><b>Người nhận:</b> {customer_name or 'Quý khách'}{phone_line}</p>
            <p style="margin:4px 0;"><b>Địa chỉ giao hàng:</b> {shipping_address or 'Theo thông tin trên đơn hàng'}</p>
            {note_line}
          </div>

          <div style="background:#F3EFEA;border-left:4px solid #8C6D53;border-radius:8px;padding:12px 16px;margin:16px 0;font-size:13.5px;color:#2C2621;">
            <div style="font-weight:700;margin-bottom:4px;color:#5C4D3C;">{cfg['tip_title']}</div>
            <div>{cfg['tip_body']}</div>
          </div>

          <table style="width:100%;border-collapse:collapse;margin-top:14px;">
            <thead>
              <tr style="background:#F3EFEA;border-bottom:1px solid #DCD3C6;">
                <th style="padding:10px 8px;text-align:left;font-size:12.5px;color:#6E655D;">Sản phẩm</th>
                <th style="padding:10px 8px;text-align:center;font-size:12.5px;color:#6E655D;">SL</th>
                <th style="padding:10px 8px;text-align:right;font-size:12.5px;color:#6E655D;">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              {items_html}
            </tbody>
            {total_row_html}
          </table>

          <div style="text-align:center;margin-top:24px;">
            <a href="{frontend_url}/my-orders" style="background:#2C2621;color:#FAF8F5;text-decoration:none;padding:12px 24px;border-radius:10px;font-size:13.5px;font-weight:600;display:inline-block;">
              Xem chi tiết hành trình đơn hàng
            </a>
          </div>
        </div>

        <div style="background:#FAF8F5;padding:14px 28px;text-align:center;font-size:12px;color:#6E655D;border-top:1px solid #EAE4DC;">
          Furniture AI Store &bull; Hỗ trợ trực tuyến qua Live Chat CSKH trên website.
        </div>
      </div>
    </div>
    """

    return _send_smtp_html(
        to_email=to_email,
        subject=cfg["subject"],
        html_body=html,
    )


def send_order_placed_email(
    to_email: str,
    customer_name: str = "Quý khách",
    order_code: str = "",
    total_amount: float = 0,
    items: Optional[List[Dict[str, Any]]] = None,
    shipping_address: str = "",
    shipping_phone: str = "",
    payment_method: str = "VNPAY / Online",
    tracking_code: Optional[str] = None,
    subtotal: Optional[float] = None,
    shipping_fee: Optional[float] = None,
) -> bool:
    """Gửi email xác nhận ngay khi khách đặt hàng / thanh toán thành công."""
    frontend_url = getattr(settings, "FRONTEND_URL", None) or os.getenv("FRONTEND_URL", "http://localhost:5173")
    items_html = _render_items_rows(items)
    stepper_html = _render_shipping_stepper(1, False)

    tracking_block = (
        f"<p style='margin:6px 0;'><b>Mã vận đơn GHN:</b> <span style='color:#4A6344;font-weight:bold;'>{tracking_code}</span></p>"
        if tracking_code
        else "<p style='margin:6px 0;color:#6E655D;'><i>Mã vận đơn GHN sẽ được gửi qua email ngay khi kho bàn giao cho đơn vị vận chuyển.</i></p>"
    )

    fee_rows_html = ""
    if shipping_fee is not None and float(shipping_fee) > 0:
        calc_sub = float(subtotal) if subtotal is not None else max(0.0, float(total_amount) - float(shipping_fee))
        fee_rows_html = f"""
            <tr>
              <td colspan="2" style="padding:8px 8px 4px;text-align:right;font-size:13px;color:#6E655D;">Tạm tính tiền hàng:</td>
              <td style="padding:8px 8px 4px;text-align:right;font-size:13px;color:#2C2621;">{_format_vnd(calc_sub)}</td>
            </tr>
            <tr>
              <td colspan="2" style="padding:4px 8px 8px;text-align:right;font-size:13px;color:#6E655D;">Phí vận chuyển:</td>
              <td style="padding:4px 8px 8px;text-align:right;font-size:13px;color:#2C2621;">{_format_vnd(shipping_fee)}</td>
            </tr>
        """

    html = f"""
    <div style="font-family:'Be Vietnam Pro','Segoe UI',Arial,sans-serif;background-color:#FAF8F5;padding:24px;">
      <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #EAE4DC;">
        <div style="background:#2C2621;padding:24px 28px;color:#FAF8F5;">
          <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#C8B8A6;margin-bottom:6px;">
            FURNITURE AI STORE
          </div>
          <h2 style="margin:0;color:#FAF8F5;font-size:20px;">Xác nhận đặt hàng thành công #{order_code}</h2>
        </div>

        <div style="padding:26px 28px;color:#2C2621;font-size:14px;line-height:1.6;">
          <p style="margin-top:0;">Xin chào <b>{customer_name or 'Quý khách'}</b>,</p>
          <p>Cảm ơn bạn đã đặt hàng tại <b>Furniture AI Store</b>. Đơn hàng <b>#{order_code}</b> của bạn đã được ghi nhận và đang được bộ phận kho chuẩn bị đóng gói.</p>

          {stepper_html}

          <div style="background:#FAF8F5;border:1px solid #EAE4DC;border-radius:10px;padding:14px 16px;margin:16px 0;">
            <p style="margin:4px 0;"><b>Mã đơn hàng:</b> #{order_code}</p>
            <p style="margin:4px 0;"><b>Hình thức thanh toán:</b> {payment_method}</p>
            <p style="margin:4px 0;"><b>Người nhận / SĐT:</b> {customer_name} - {shipping_phone}</p>
            <p style="margin:4px 0;"><b>Địa chỉ giao hàng:</b> {shipping_address or 'Theo thông tin đơn hàng'}</p>
            {tracking_block}
          </div>

          <table style="width:100%;border-collapse:collapse;margin-top:14px;">
            <thead>
              <tr style="background:#F3EFEA;border-bottom:1px solid #DCD3C6;">
                <th style="padding:10px 8px;text-align:left;font-size:13px;color:#6E655D;">Sản phẩm</th>
                <th style="padding:10px 8px;text-align:center;font-size:13px;color:#6E655D;">SL</th>
                <th style="padding:10px 8px;text-align:right;font-size:13px;color:#6E655D;">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              {items_html}
            </tbody>
            <tfoot>
              {fee_rows_html}
              <tr style="border-top:1px solid #DCD3C6;">
                <td colspan="2" style="padding:12px 8px;text-align:right;font-weight:bold;font-size:14px;">Tổng thanh toán:</td>
                <td style="padding:12px 8px;text-align:right;font-weight:bold;font-size:16px;color:#4A6344;">{_format_vnd(total_amount)}</td>
              </tr>
            </tfoot>
          </table>

          <div style="text-align:center;margin-top:24px;">
            <a href="{frontend_url}/my-orders" style="background:#2C2621;color:#FAF8F5;text-decoration:none;padding:12px 24px;border-radius:10px;font-weight:600;display:inline-block;">
              Theo dõi đơn mua của bạn
            </a>
          </div>
        </div>

        <div style="background:#FAF8F5;padding:14px 24px;text-align:center;font-size:12px;color:#6E655D;border-top:1px solid #EAE4DC;">
          Mọi thắc mắc cần hỗ trợ, vui lòng nhắn trực tiếp qua Live Chat CSKH trên website.
        </div>
      </div>
    </div>
    """
    return _send_smtp_html(
        to_email=to_email,
        subject=f"[Furniture AI Store] Xác nhận đặt hàng thành công #{order_code}",
        html_body=html,
    )


def send_order_confirmed_email(
    to_email: str = "",
    order_code: str = "",
    ghn_order_code: str = "",
    customer_name: str = "Quý khách",
    phone_number: str = "",
    shipping_address: str = "",
    items: Optional[List[Dict[str, Any]]] = None,
    subtotal: Optional[float] = None,
    shipping_fee: Optional[float] = None,
    total_amount: float = 0,
    payment_method: str = "VNPAY Sandbox",
    **kwargs: Any,
) -> bool:
    """Hàm gọi từ payments.py khi thanh toán VNPAY hoặc đặt đơn thành công."""
    resolved_email = to_email or kwargs.get("email") or kwargs.get("customer_email") or ""
    resolved_phone = phone_number or kwargs.get("shipping_phone") or ""
    resolved_tracking = ghn_order_code or kwargs.get("tracking_code") or None

    return send_order_placed_email(
        to_email=resolved_email,
        customer_name=customer_name,
        order_code=order_code,
        total_amount=total_amount,
        items=items,
        shipping_address=shipping_address,
        shipping_phone=resolved_phone,
        payment_method=payment_method,
        tracking_code=resolved_tracking,
        subtotal=subtotal,
        shipping_fee=shipping_fee,
    )


def send_order_delivered_email(
    to_email: str,
    customer_name: str = "Quý khách",
    order_code: str = "",
    total_amount: float = 0,
    items: Optional[List[Dict[str, Any]]] = None,
    tracking_code: Optional[str] = None,
    ghn_order_code: Optional[str] = None,
    shipping_address: str = "",
    shipping_phone: str = "",
    **kwargs: Any,
) -> bool:
    """Gửi email thông báo giao/nhận hàng thành công & kích hoạt bảo hành."""
    resolved_tracking = tracking_code or ghn_order_code or kwargs.get("tracking_code")
    return send_order_status_email(
        to_email=to_email,
        status_stage="DELIVERED",
        customer_name=customer_name,
        order_code=order_code,
        tracking_code=resolved_tracking,
        shipping_address=shipping_address,
        shipping_phone=shipping_phone,
        total_amount=total_amount,
        items=items,
    )


def send_aesthetic_match_email(
    to_email: str,
    customer_name: str = "Quý khách",
    product_id: str = "",
    product_name: str = "Sản phẩm nội thất mới",
    category_name: str = "Nội thất",
    style_name: str = "Hiện đại",
    price: float = 0,
    image_url: str = "",
    match_score: float = 85.0,
    ai_reason: str = "",
) -> bool:
    """Gửi email giới thiệu thiết kế mới tuyển chọn riêng theo gu thẩm mỹ của khách hàng."""
    frontend_url = getattr(settings, "FRONTEND_URL", None) or os.getenv("FRONTEND_URL", "http://localhost:5173")
    backend_url = os.getenv("BACKEND_URL", "http://localhost:8005")

    score_pct = int(round(match_score))
    display_name = customer_name.strip() if customer_name and customer_name.strip() else "Quý khách"
    inline_images: Dict[str, str] = {}
    img_src = ""

    if image_url:
        if image_url.startswith("http"):
            img_src = image_url
        else:
            rel_path = image_url.lstrip("/")
            base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
            candidate_paths = [
                rel_path,
                os.path.join(base_dir, rel_path),
            ]
            found_path = next((p for p in candidate_paths if os.path.isfile(p)), None)
            if found_path:
                inline_images["product_photo"] = found_path
                img_src = "cid:product_photo"
            else:
                img_src = f"{backend_url}{image_url}"

    image_block = (
        f"""
        <div style="margin:18px 0;border-radius:12px;overflow:hidden;border:1px solid #e7e5e4;background:#fafaf9;">
          <img src="{img_src}" alt="{product_name}"
               style="display:block;width:100%;max-height:310px;object-fit:cover;" />
        </div>
        """
        if img_src
        else ""
    )

    product_link = f"{frontend_url}/products/{product_id}" if product_id else frontend_url
    curated_note = (
        ai_reason.strip()
        if ai_reason and ai_reason.strip()
        else f"Đường nét tinh giản cùng bảng màu hài hòa của thiết kế {style_name} này rất đồng điệu với những món nội thất bạn từng yêu thích."
    )

    html = f"""
    <div style="font-family:'Be Vietnam Pro','Segoe UI',Arial,sans-serif;background-color:#f5f5f4;padding:26px 16px;">
      <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e7e5e4;box-shadow:0 4px 20px rgba(0,0,0,0.04);">
        
        <div style="background:linear-gradient(135deg,#1c1917 0%,#292524 100%);padding:26px 28px;color:#ffffff;">
          <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#d6d3d1;margin-bottom:8px;">
            FURNITURE AI STORE &bull; GỢI Ý KHÔNG GIAN SỐNG
          </div>
          <h2 style="margin:0;color:#fafaf9;font-size:21px;font-weight:600;line-height:1.35;">
            Một thiết kế mới vừa lên kệ, dành riêng cho gu thẩm mỹ của bạn
          </h2>
          <div style="margin-top:12px;">
            <span style="display:inline-block;background:rgba(217,119,6,0.2);border:1px solid #f59e0b;color:#fde68a;font-size:12px;font-weight:600;padding:4px 12px;border-radius:999px;">
              Độ đồng điệu phong cách: {score_pct}%
            </span>
          </div>
        </div>

        <div style="padding:26px 28px;color:#292524;font-size:14.5px;line-height:1.68;">
          <p style="margin-top:0;">Thân chào <b>{display_name}</b>,</p>
          <p>
            Bộ sưu tập mới tại <b>Furniture AI Store</b> vừa đón nhận một thành viên mới. 
            Dựa trên phong cách nội thất bạn đã quan tâm thời gian qua, đội ngũ tư vấn thẩm mỹ của chúng tôi tin rằng mẫu thiết kế này sẽ là mảnh ghép đầy tinh tế cho tổ ấm của bạn:
          </p>

          {image_block}

          <div style="background:#fafaf9;border:1px solid #e7e5e4;border-radius:12px;padding:18px 20px;margin:18px 0;">
            <div style="font-size:11.5px;color:#b45309;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;margin-bottom:5px;">
              {category_name} &bull; Phong cách {style_name}
            </div>
            <h3 style="margin:0 0 8px;font-size:19px;color:#1c1917;font-weight:700;">
              {product_name}
            </h3>
            <div style="font-size:14px;color:#57534e;">
              Giá niêm yết: <span style="font-size:18px;font-weight:700;color:#15803d;">{_format_vnd(price)}</span>
            </div>
          </div>

          <div style="background:#fffbeb;border-left:4px solid #d97706;border-radius:8px;padding:14px 16px;margin:18px 0;color:#451a03;font-size:13.8px;">
            <div style="font-weight:700;margin-bottom:4px;color:#92400e;">
              Góc nhìn từ Trợ lý Thẩm mỹ AI:
            </div>
            {curated_note}
          </div>

          <p style="color:#57534e;font-size:13.5px;margin-bottom:22px;">
            Số lượng đợt ra mắt đầu tiên có hạn. Bạn có thể xem chi tiết kích thước, chất liệu hoặc thử ướm trực tiếp vào không gian nhà mình ngay trên website.
          </p>

          <div style="text-align:center;margin:24px 0 8px;">
            <a href="{product_link}" style="background:#1c1917;color:#ffffff;text-decoration:none;padding:13px 28px;border-radius:10px;font-size:14px;font-weight:600;display:inline-block;letter-spacing:0.3px;">
              Chiêm ngưỡng chi tiết thiết kế &rarr;
            </a>
          </div>
        </div>

        <div style="background:#fafaf9;padding:16px 28px;text-align:center;font-size:12px;color:#78716c;border-top:1px solid #e7e5e4;line-height:1.5;">
          Trân trọng,<br/>
          <b>Đội ngũ Furniture AI Store</b> &bull; Kiến tạo không gian sống mang dấu ấn riêng của bạn.
        </div>
      </div>
    </div>
    """

    return _send_smtp_html(
        to_email=to_email,
        subject=f"Dành riêng cho gu của bạn: Mẫu {product_name} vừa ra mắt tại Furniture AI Store",
        html_body=html,
        inline_images=inline_images,
    )