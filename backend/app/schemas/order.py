from pydantic import BaseModel
from typing import List

class CartItemCreate(BaseModel):
    sku_code: str
    quantity: int

class OrderCreate(BaseModel):
    shipping_address: str
    phone_number: str
    payment_method: str = "COD"  # COD hoặc VNPAY
    items: List[CartItemCreate]