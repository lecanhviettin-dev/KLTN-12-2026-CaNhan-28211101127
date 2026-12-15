from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime

class SKUResponse(BaseModel):
    id: str
    sku_code: str
    color: str
    dimensions: str
    price: float
    stock_quantity: int

class ProductImageResponse(BaseModel):
    id: str
    image_url: str
    is_primary: bool

class ProductDetailResponse(BaseModel):
    id: str
    category_id: int
    name: str
    slug: str
    style_tag: str
    description: Optional[str] = None
    material: Optional[str] = None
    created_at: str
    images: List[ProductImageResponse] = []
    skus: List[SKUResponse] = []

class ProductListItemResponse(BaseModel):
    id: str
    category_id: int
    name: str
    slug: str
    style_tag: str
    min_price: Optional[float] = None
    primary_image: Optional[str] = None