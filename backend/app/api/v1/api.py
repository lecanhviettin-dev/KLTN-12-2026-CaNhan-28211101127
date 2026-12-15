from fastapi import APIRouter
from app.api.v1.endpoints import (
    auth,
    products,
    orders,
    admin,
    cskh,
    logistics,
    tax,
    ai_assistant,
    payments,
    recommendations,
    cart
)

api_router = APIRouter()

api_router.include_router(recommendations.router, prefix="/recommendations", tags=["Recommendations"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(products.router, prefix="/products", tags=["products"])
api_router.include_router(orders.router, prefix="/orders", tags=["orders"])
api_router.include_router(cart.router, prefix="/cart", tags=["cart"])
api_router.include_router(admin.router, prefix="/admin", tags=["admin"])
api_router.include_router(cskh.router, prefix="/cskh", tags=["cskh"])
api_router.include_router(logistics.router, prefix="/logistics", tags=["logistics"])
api_router.include_router(tax.router, prefix="/tax", tags=["tax"])
api_router.include_router(ai_assistant.router, prefix="/ai-assistant", tags=["ai-assistant"])
api_router.include_router(payments.router, prefix="/payments", tags=["payments"])