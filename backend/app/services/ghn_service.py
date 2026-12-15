import os
import re
import unicodedata
import requests
from dotenv import load_dotenv

load_dotenv()


def _normalize_vn(text: str) -> str:
    if not text:
        return ""
    text = text.lower().strip()
    text = unicodedata.normalize("NFD", text)
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")
    text = text.replace("đ", "d")
    # Loại bỏ tiền tố hành chính để đối chiếu chính xác
    text = re.sub(
        r"\b(tinh|thanh pho|tp\.?|quan|huyen|thi xa|tx\.?|phuong|xa|thi tran|tt\.?)\b",
        " ",
        text,
    )
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


class GHNService:
    def __init__(self):
        self.api_url = os.getenv(
            "GHN_API_URL", "https://dev-online-gateway.ghn.vn/shiip/public-api"
        ).rstrip("/")
        self.token = os.getenv("GHN_TOKEN", "237a4971-e431-46e1-989e-ba98f277b4c0")
        self.shop_id = int(os.getenv("GHN_SHOP_ID", "239088"))
        self.from_district_id = int(os.getenv("GHN_FROM_DISTRICT_ID", "1526"))
        self.from_ward_code = os.getenv("GHN_FROM_WARD_CODE", "40103")

        # Kho gửi chuẩn tại 54 Trần Văn Ơn, Phường Hòa Khánh Bắc, Quận Liên Chiểu, Đà Nẵng
        self.from_name = "Furniture AI Store"
        self.from_phone = "0932438326"
        self.from_address = "54 Trần Văn Ơn, Phường Hòa Khánh Bắc, Đà Nẵng"

    def _headers(self, include_shop: bool = True) -> dict:
        h = {
            "Content-Type": "application/json",
            "Token": self.token,
        }
        if include_shop:
            h["ShopId"] = str(self.shop_id)
        return h

    @staticmethod
    def _weight_in_grams(weight: int) -> int:
        value = max(int(weight or 0), 0)
        # Hỗ trợ dữ liệu cũ lưu trọng lượng theo kg (ví dụ 5) lẫn dữ liệu mới theo gram (ví dụ 5000).
        if 0 < value <= 50:
            value *= 1000
        return max(value, 500)

    def resolve_location_from_address(self, shipping_address: str) -> tuple[int, str]:
        """
        Tự động phân giải (to_district_id, to_ward_code) từ chuỗi địa chỉ khách đặt
        thông qua GHN Master Data API.
        """
        if not shipping_address:
            raise ValueError("Đơn hàng chưa có địa chỉ giao hàng.")

        parts = [p.strip() for p in shipping_address.split(",") if p.strip()]
        norm_full = _normalize_vn(shipping_address)
        norm_parts = [_normalize_vn(p) for p in parts]

        # 1. Tìm Tỉnh / Thành phố
        prov_resp = requests.get(
            f"{self.api_url}/master-data/province",
            headers=self._headers(include_shop=False),
            timeout=10,
        ).json()
        provinces = prov_resp.get("data") or []

        matched_province = None
        # Ưu tiên khớp từ phần cuối chuỗi địa chỉ (thường là Tỉnh/TP)
        for part in reversed(norm_parts):
            for p in provinces:
                p_name = _normalize_vn(p.get("ProvinceName", ""))
                if p_name and (p_name == part or p_name in part or part in p_name):
                    matched_province = p
                    break
            if matched_province:
                break

        if not matched_province:
            for p in provinces:
                p_name = _normalize_vn(p.get("ProvinceName", ""))
                if p_name and p_name in norm_full:
                    matched_province = p
                    break

        if not matched_province:
            raise ValueError(
                f"Không xác định được Tỉnh/Thành phố từ địa chỉ: '{shipping_address}'"
            )

        province_id = matched_province["ProvinceID"]

        # 2. Lấy danh sách Quận/Huyện thuộc Tỉnh/TP đó
        dist_resp = requests.post(
            f"{self.api_url}/master-data/district",
            json={"province_id": province_id},
            headers=self._headers(include_shop=False),
            timeout=10,
        ).json()
        districts = [
            d
            for d in (dist_resp.get("data") or [])
            if d.get("Status", 1) == 1 and d.get("IsEnable", 1) != 0
        ]

        # 3. Tìm Phường/Xã khớp với chuỗi địa chỉ
        # Ưu tiên kiểm tra Quận/Huyện nếu chuỗi địa chỉ có nhắc tới
        hinted_districts = []
        for d in districts:
            d_name = _normalize_vn(d.get("DistrictName", ""))
            if d_name and any(d_name == part or d_name in part for part in norm_parts):
                hinted_districts.append(d)

        search_districts = hinted_districts + [
            d for d in districts if d not in hinted_districts
        ]

        for d in search_districts:
            d_id = d["DistrictID"]
            ward_resp = requests.post(
                f"{self.api_url}/master-data/ward",
                json={"district_id": d_id},
                headers=self._headers(include_shop=False),
                timeout=10,
            ).json()
            wards = [
                w
                for w in (ward_resp.get("data") or [])
                if w.get("Status", 1) == 1 and w.get("IsEnable", 1) != 0
            ]

            for part in reversed(norm_parts):
                if not part:
                    continue
                for w in wards:
                    w_name = _normalize_vn(w.get("WardName", ""))
                    if w_name and (w_name == part or w_name in part):
                        return int(d_id), str(w["WardCode"])

            for w in wards:
                w_name = _normalize_vn(w.get("WardName", ""))
                if w_name and len(w_name) >= 3 and w_name in norm_full:
                    return int(d_id), str(w["WardCode"])

        raise ValueError(
            f"Không tìm thấy Phường/Xã hợp lệ trên GHN cho địa chỉ: '{shipping_address}'"
        )

    def calculate_shipping_fee(
        self,
        to_district_id: int,
        to_ward_code: str,
        weight: int = 3000,
        insurance_value: int = 500000,
        length: int = 50,
        width: int = 50,
        height: int = 90,
    ) -> dict:
        actual_weight = self._weight_in_grams(weight)
        length = max(int(length), 1)
        width = max(int(width), 1)
        height = max(int(height), 1)
        volumetric_weight = int(length * width * height / 5000)
        chargeable_weight = max(actual_weight, volumetric_weight)

        payload = {
            "from_district_id": self.from_district_id,
            "from_ward_code": self.from_ward_code,
            "service_type_id": 2,
            "to_district_id": int(to_district_id),
            "to_ward_code": str(to_ward_code),
            "height": height,
            "length": length,
            "weight": chargeable_weight,
            "width": width,
            "insurance_value": min(int(insurance_value), 5000000),
        }
        try:
            res = requests.post(
                f"{self.api_url}/v2/shipping-order/fee",
                json=payload,
                headers=self._headers(include_shop=True),
                timeout=10,
            ).json()
            if res.get("code") == 200 and res.get("data"):
                total_fee = int(res["data"].get("total", 0))
                return {"success": True, "shipping_fee": total_fee, "raw": res["data"]}
            return {
                "success": False,
                "shipping_fee": 35000,
                "message": res.get("message", "Không tính được cước GHN"),
            }
        except Exception as e:
            return {"success": False, "shipping_fee": 35000, "message": str(e)}

    def create_shipping_order(self, order: dict, items: list) -> dict:
        shipping_address = (order.get("shipping_address") or "").strip()
        to_name = (order.get("customer_name") or "").strip() or "Khách hàng"
        to_phone = re.sub(r"\D", "", str(order.get("phone_number") or ""))
        if len(to_phone) < 9:
            to_phone = "0905000000"

        # Ưu tiên lấy ID nếu đơn đã lưu sẵn, nếu chưa thì tự động phân giải từ chuỗi địa chỉ
        to_district_id = order.get("to_district_id")
        to_ward_code = order.get("to_ward_code")
        if not to_district_id or not to_ward_code:
            to_district_id, to_ward_code = self.resolve_location_from_address(
                shipping_address
            )

        ghn_items = []
        total_weight = 0
        package_length = 50
        package_width = 50
        package_height = 90
        for it in items:
            qty = int(it.get("quantity") or 1)
            item_weight = self._weight_in_grams(it.get("weight") or 3000)
            total_weight += item_weight * qty
            name = str(it.get("name") or "").lower()
            if "sofa" in name:
                package_length = max(package_length, 200)
                package_width = max(package_width, 90)
                package_height = max(package_height, 80)
            elif "bàn" in name or "ban " in name or "table" in name:
                package_length = max(package_length, 120)
                package_width = max(package_width, 80)
                package_height = max(package_height, 50)
            ghn_items.append(
                {
                    "name": it.get("name") or "Sản phẩm nội thất",
                    "code": str(it.get("product_id") or "ITEM"),
                    "quantity": qty,
                    "price": int(float(it.get("price") or 0)),
                    "weight": item_weight,
                }
            )

        if not ghn_items:
            ghn_items = [
                {
                    "name": "Đơn hàng nội thất",
                    "code": "FURN",
                    "quantity": 1,
                    "price": int(float(order.get("amount") or 0)),
                    "weight": 3000,
                }
            ]
            total_weight = 3000

        volumetric_weight = int(package_length * package_width * package_height / 5000)
        chargeable_weight = max(total_weight, volumetric_weight)

        # Khách đã thanh toán toàn bộ (tiền hàng + ship) qua VNPAY -> COD = 0, Shop trả cước cho GHN
        payload = {
            "payment_type_id": 1,
            "note": f"Đơn hàng #{str(order.get('id', ''))[:8]} - Đã thanh toán VNPAY",
            "required_note": "CHOXEMHANGKHONGTHU",
            "from_name": self.from_name,
            "from_phone": self.from_phone,
            "from_address": self.from_address,
            "from_ward_name": "Phường Hòa Khánh Bắc",
            "from_district_name": "Quận Liên Chiểu",
            "from_province_name": "Đà Nẵng",
            "return_phone": self.from_phone,
            "return_address": self.from_address,
            "return_district_id": self.from_district_id,
            "return_ward_code": self.from_ward_code,
            "to_name": to_name,
            "to_phone": to_phone,
            "to_address": shipping_address,
            "to_ward_code": str(to_ward_code),
            "to_district_id": int(to_district_id),
            "cod_amount": 0,
            "content": "Đồ nội thất trang trí",
            "weight": max(chargeable_weight, 500),
            "length": package_length,
            "width": package_width,
            "height": package_height,
            "insurance_value": min(int(float(order.get("amount") or 500000)), 5000000),
            "service_type_id": 2,
            "items": ghn_items,
        }

        resp = requests.post(
            f"{self.api_url}/v2/shipping-order/create",
            json=payload,
            headers=self._headers(include_shop=True),
            timeout=15,
        ).json()

        if resp.get("code") != 200 or not resp.get("data"):
            raise ValueError(
                f"GHN từ chối tạo đơn: {resp.get('message', 'Lỗi không xác định')}"
            )

        data = resp["data"]
        order_code = data.get("order_code")
        return {
            "order_code": order_code,
            "expected_delivery": data.get("expected_delivery_time", ""),
            "total_fee": data.get("total_fee", 0),
            "mode": "GHN Sandbox Live API",
            "ghn_portal_url": "https://5sao.ghn.dev/order",
            "ghn_tracking_url": f"https://tracking.ghn.dev/?order_code={order_code}",
        }

    def cancel_shipping_order(self, order_code: str) -> dict:
        try:
            resp = requests.post(
                f"{self.api_url}/v2/switch-status/cancel",
                json={"order_codes": [order_code]},
                headers=self._headers(include_shop=True),
                timeout=10,
            ).json()
            return {"success": resp.get("code") == 200, "data": resp}
        except Exception as e:
            return {"success": False, "error": str(e)}


ghn_service = GHNService()