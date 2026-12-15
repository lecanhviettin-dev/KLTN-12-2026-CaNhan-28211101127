import hashlib
import hmac
import urllib.parse
from datetime import datetime


class VNPay:

  def __init__(
      self,
      tmn_code: str,
      hash_secret: str,
      payment_url: str,
      return_url: str,
  ):
    self.tmn_code = tmn_code
    self.hash_secret = hash_secret
    self.payment_url = payment_url
    self.return_url = return_url

  def get_payment_url(
      self, order_id: str, amount: float, order_info: str, ip_address: str
  ) -> str:
    vnp_params = {
        'vnp_Version': '2.1.0',
        'vnp_Command': 'pay',
        'vnp_TmnCode': self.tmn_code,
        'vnp_Amount': str(int(amount * 100)),
        'vnp_CurrCode': 'VND',
        'vnp_TxnRef': str(order_id),
        'vnp_OrderInfo': order_info,
        'vnp_OrderType': 'other',
        'vnp_Locale': 'vn',
        'vnp_ReturnUrl': self.return_url,
        'vnp_IpAddr': ip_address,
        'vnp_CreateDate': datetime.now().strftime('%Y%m%d%H%M%S'),
    }

    sorted_params = sorted(vnp_params.items())
    query_string = '&'.join([
        f'{k}={urllib.parse.quote_plus(str(v))}' for k, v in sorted_params
    ])

    secure_hash = hmac.new(
        self.hash_secret.encode('utf-8'),
        query_string.encode('utf-8'),
        hashlib.sha512,
    ).hexdigest()

    return f'{self.payment_url}?{query_string}&vnp_SecureHash={secure_hash}'

  def validate_response(self, response_params: dict) -> bool:
    vnp_secure_hash = response_params.get('vnp_SecureHash', '')
    filtered_params = {
        k: v
        for k, v in response_params.items()
        if k not in ['vnp_SecureHash', 'vnp_SecureHashType']
    }
    sorted_params = sorted(filtered_params.items())
    query_string = '&'.join([
        f'{k}={urllib.parse.quote_plus(str(v))}' for k, v in sorted_params
    ])

    calculated_hash = hmac.new(
        self.hash_secret.encode('utf-8'),
        query_string.encode('utf-8'),
        hashlib.sha512,
    ).hexdigest()

    return vnp_secure_hash.lower() == calculated_hash.lower()


# Thông số Sandbox VNPAY chính chủ lấy từ Email của bạn
vnpay_client = VNPay(
    tmn_code='GXVJXWV4',
    hash_secret='IGOIVGOQHTTYSAFPFUARIIVCAFHBYTAM',
    payment_url='https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
    return_url='http://localhost:5173/payment-result',
)