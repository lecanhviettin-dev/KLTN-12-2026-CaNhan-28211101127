import requests

TOKEN = "237a4971-e431-46e1-989e-ba98f277b4c0"
SHOP_ID = "239088"
ORDER_CODE = "LYCXTY"

headers = {
    "Content-Type": "application/json",
    "Token": TOKEN,
    "ShopId": SHOP_ID,
}

# Các biến thể route path chuyển sang Đang giao & Đã giao của GHN Sandbox
candidate_urls = [
    # 1. Endpoint gốc /shiip/public-api/v2/switch-status/
    "https://dev-online-gateway.ghn.vn/shiip/public-api/v2/switch-status/delivering",
    "https://dev-online-gateway.ghn.vn/shiip/public-api/v2/switch-status/delivered",
    # 2. Endpoint rút gọn /v2/switch-status/
    "https://dev-online-gateway.ghn.vn/v2/switch-status/delivering",
    "https://dev-online-gateway.ghn.vn/v2/switch-status/delivered",
    # 3. Endpoint shipper /lastmile hoặc /delivery
    "https://dev-online-gateway.ghn.vn/shiip/public-api/v2/switch-status/delivery",
    "https://dev-online-gateway.ghn.vn/shiip/public-api/v2/switch-status/finish",
]

for url in candidate_urls:
    res = requests.post(url, json={"order_codes": [ORDER_CODE]}, headers=headers)
    print(f"{url.split('/')[-1]} ({url}) -> HTTP {res.status_code}: {res.text}")