import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axiosClient from '../api/axiosClient';

const CartContext = createContext();

const GUEST_CART_KEY = 'guest_cart_items';
export const MAX_CART_SLOTS = 20;

export function CartProvider({ children }) {
  const [cartItems, setCartItems] = useState([]);
  const [loadingCart, setLoadingCart] = useState(false);
  const [cartError, setCartError] = useState(null);

  const getAuthConfig = () => {
    const token = localStorage.getItem('access_token');
    return token ? { headers: { Authorization: `Bearer ${token}` } } : null;
  };

  const readGuestCart = () => {
    try {
      const saved = localStorage.getItem(GUEST_CART_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  };

  const writeGuestCart = (items) => {
    try {
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
    } catch {
      // Bỏ qua nếu storage bị chặn
    }
  };

  // Tải hoặc gộp giỏ hàng từ PostgreSQL theo tài khoản đang đăng nhập
  const syncCartWithAuth = useCallback(async () => {
    localStorage.removeItem('cart_items');

    const authConfig = getAuthConfig();
    if (!authConfig) {
      setCartItems(readGuestCart());
      return;
    }

    setLoadingCart(true);
    try {
      const guestItems = readGuestCart();
      if (guestItems.length > 0) {
        const mergeRes = await axiosClient.post(
          '/cart/merge',
          {
            items: guestItems.map((item) => ({
              product_id: item.id || item.product_id,
              quantity: item.quantity || 1
            }))
          },
          authConfig
        );
        localStorage.removeItem(GUEST_CART_KEY);
        setCartItems(mergeRes.data?.data || []);
        if (mergeRes.data?.warning) {
          alert(`⚠️ ${mergeRes.data.warning}`);
        }
      } else {
        const res = await axiosClient.get('/cart', authConfig);
        setCartItems(res.data?.data || []);
      }
    } catch (err) {
      console.error('Lỗi đồng bộ giỏ hàng từ Database:', err);
      setCartError(
        err.response?.data?.detail || 'Không thể đồng bộ giỏ hàng. Vui lòng thử lại.'
      );
    } finally {
      setLoadingCart(false);
    }
  }, []);

  useEffect(() => {
    syncCartWithAuth();

    const handleAuthChange = () => {
      syncCartWithAuth();
    };

    window.addEventListener('auth-change', handleAuthChange);
    return () => window.removeEventListener('auth-change', handleAuthChange);
  }, [syncCartWithAuth]);

  // Thêm sản phẩm vào giỏ (có kiểm tra trần 20 ô sản phẩm khác nhau)
  const addToCart = async (product, quantity = 1) => {
    const addQty = Math.max(1, Number(quantity) || 1);
    const targetId = String(product.id || product.product_id);

    const existingItem = cartItems.find(
      (item) => String(item.id || item.product_id) === targetId
    );

    // Nếu sản phẩm chưa có trong giỏ VÀ số ô đã đạt tối đa 20 -> chặn lại & thông báo
    if (!existingItem && cartItems.length >= MAX_CART_SLOTS) {
      alert(
        `⚠️ Giỏ hàng của bạn đã đầy (tối đa ${MAX_CART_SLOTS} ô sản phẩm khác nhau)!\nVui lòng xóa bớt sản phẩm trong giỏ hàng trước khi thêm sản phẩm mới.`
      );
      return false;
    }

    const authConfig = getAuthConfig();

    // Khách chưa đăng nhập -> lưu tạm ở trình duyệt
    if (!authConfig) {
      setCartItems((prevItems) => {
        const idx = prevItems.findIndex(
          (item) => String(item.id || item.product_id) === targetId
        );
        let nextItems;
        if (idx > -1) {
          nextItems = prevItems.map((item, i) => {
            if (i !== idx) return item;
            const rawMax = product.stock_quantity ?? item.stock_quantity;
            const maxStock =
              rawMax !== undefined && rawMax !== null ? Number(rawMax) : Infinity;
            const nextQty = item.quantity + addQty;
            const safeQty = maxStock > 0 ? Math.min(nextQty, maxStock) : nextQty;
            return { ...item, ...product, id: targetId, quantity: safeQty };
          });
        } else {
          if (prevItems.length >= MAX_CART_SLOTS) return prevItems;
          const rawMax = product.stock_quantity;
          const maxStock =
            rawMax !== undefined && rawMax !== null ? Number(rawMax) : Infinity;
          const safeQty = maxStock > 0 ? Math.min(addQty, maxStock) : addQty;
          nextItems = [...prevItems, { ...product, id: targetId, quantity: safeQty }];
        }
        writeGuestCart(nextItems);
        return nextItems;
      });
      return true;
    }

    // Đã đăng nhập -> lưu trực tiếp xuống PostgreSQL
    try {
      const res = await axiosClient.post(
        '/cart/items',
        { product_id: targetId, quantity: addQty },
        authConfig
      );
      if (res.data?.data) {
        setCartItems(res.data.data);
      }
      return true;
    } catch (err) {
      const msg =
        err.response?.data?.detail ||
        'Không thể thêm sản phẩm vào giỏ hàng. Vui lòng thử lại!';
      alert(`⚠️ ${msg}`);
      return false;
    }
  };

  // Cập nhật trực tiếp số lượng của 1 ô sản phẩm
  const setItemQuantity = async (productId, newQuantity) => {
    const targetId = String(productId);
    const parsedQty = Number(newQuantity);
    if (Number.isNaN(parsedQty)) return;

    const authConfig = getAuthConfig();
    const previousItems = cartItems;

    // Cập nhật giao diện mượt mà
    setCartItems((prevItems) => {
      let nextItems;
      if (parsedQty <= 0) {
        nextItems = prevItems.filter(
          (item) => String(item.id || item.product_id) !== targetId
        );
      } else {
        nextItems = prevItems.map((item) => {
          if (String(item.id || item.product_id) !== targetId) return item;
          const maxStock =
            item.stock_quantity !== undefined && item.stock_quantity !== null
              ? Number(item.stock_quantity)
              : Infinity;
          const safeQty = maxStock > 0 ? Math.min(parsedQty, maxStock) : parsedQty;
          return { ...item, quantity: safeQty };
        });
      }

      if (!authConfig) {
        writeGuestCart(nextItems);
      }
      return nextItems;
    });

    if (authConfig) {
      try {
        const res = await axiosClient.put(
          `/cart/items/${targetId}`,
          { quantity: parsedQty },
          authConfig
        );
        if (res.data?.data) {
          setCartItems(res.data.data);
        }
      } catch (err) {
        console.error('Lỗi cập nhật số lượng giỏ hàng DB:', err);
        setCartItems(previousItems);
        setCartError(
          err.response?.data?.detail || 'Không thể cập nhật giỏ hàng. Vui lòng thử lại.'
        );
        await syncCartWithAuth();
      }
    }
  };

  // Cập nhật số lượng theo độ lệch delta (+1 / -1)
  const updateQuantity = async (productId, delta) => {
    const targetId = String(productId);
    const step = Number(delta);
    if (Number.isNaN(step)) return;

    const currentItem = cartItems.find(
      (item) => String(item.id || item.product_id) === targetId
    );
    if (!currentItem) return;

    const nextQty = Number(currentItem.quantity || 1) + step;
    await setItemQuantity(targetId, nextQty);
  };

  // Xóa 1 ô sản phẩm khỏi giỏ
  const removeFromCart = async (productId) => {
    const targetId = String(productId);
    const authConfig = getAuthConfig();
    const previousItems = cartItems;

    setCartItems((prevItems) => {
      const nextItems = prevItems.filter(
        (item) => String(item.id || item.product_id) !== targetId
      );
      if (!authConfig) {
        writeGuestCart(nextItems);
      }
      return nextItems;
    });

    if (authConfig) {
      try {
        const res = await axiosClient.delete(`/cart/items/${targetId}`, authConfig);
        if (res.data?.data) {
          setCartItems(res.data.data);
        }
      } catch (err) {
        console.error('Lỗi xóa sản phẩm khỏi giỏ DB:', err);
        setCartItems(previousItems);
        setCartError(
          err.response?.data?.detail || 'Không thể xóa sản phẩm khỏi giỏ hàng. Vui lòng thử lại.'
        );
        await syncCartWithAuth();
      }
    }
  };

  // Làm sạch giỏ hàng (chỉ gọi sau khi thanh toán đơn hàng thành công)
  const clearCart = async () => {
    const authConfig = getAuthConfig();
    const previousItems = cartItems;
    setCartItems([]);

    if (!authConfig) {
      localStorage.removeItem(GUEST_CART_KEY);
      return;
    }

    try {
      await axiosClient.delete('/cart', authConfig);
    } catch (err) {
      console.error('Lỗi làm trống giỏ hàng DB:', err);
      setCartItems(previousItems);
      setCartError(
        err.response?.data?.detail || 'Không thể làm trống giỏ hàng. Vui lòng thử lại.'
      );
    }
  };

  const clearCartError = useCallback(() => setCartError(null), []);

  const totalAmount = cartItems.reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1),
    0
  );

  const totalCount = cartItems.reduce(
    (sum, item) => sum + Number(item.quantity || 1),
    0
  );

  // Số ô sản phẩm khác nhau hiện đang chiếm dụng (tối đa 20)
  const slotCount = cartItems.length;

  return (
    <CartContext.Provider
      value={{
        cartItems,
        loadingCart,
        cartError,
        clearCartError,
        addToCart,
        setItemQuantity,
        updateQuantity,
        removeFromCart,
        clearCart,
        syncCartWithAuth,
        totalAmount,
        totalCount,
        slotCount,
        maxSlots: MAX_CART_SLOTS
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export const useCart = () => useContext(CartContext);