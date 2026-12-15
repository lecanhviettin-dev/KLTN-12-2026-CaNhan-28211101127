import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useCart } from '../context/CartContext';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { findBestLocationMatch, MERGED_PROVINCE_ALIASES } from '../utils/locationMatching';

const API_BASE = 'http://localhost:8005/api/v1';
const BACKEND_ORIGIN = 'http://localhost:8005';

const getProductImage = (prod) => {
  const FALLBACK = 'https://via.placeholder.com/600x450/F3EFEA/8C6D53?text=Furniture+AI';
  if (!prod) return FALLBACK;

  let candidate =
    prod.image_url ||
    prod.image ||
    prod.img_url ||
    prod.thumbnail ||
    (Array.isArray(prod.images) && prod.images.length > 0 ? prod.images[0] : null);

  if (candidate && typeof candidate === 'object') {
    candidate =
      candidate.image_url ||
      candidate.url ||
      candidate.src ||
      candidate.path ||
      candidate.file_path ||
      '';
  }

  if (typeof candidate !== 'string' || !candidate.trim()) {
    return FALLBACK;
  }

  const cleanUrl = candidate.trim();
  if (
    cleanUrl.startsWith('http://') ||
    cleanUrl.startsWith('https://') ||
    cleanUrl.startsWith('data:')
  ) {
    return cleanUrl;
  }

  return `${BACKEND_ORIGIN}${cleanUrl.startsWith('/') ? '' : '/'}${cleanUrl}`;
};

export default function Cart() {
  const navigate = useNavigate();
  const cartCtx = useCart();
  const cartItems = cartCtx.cartItems || cartCtx.items || [];
  const { setItemQuantity, removeFromCart, cartError, clearCartError } = cartCtx;

  const streetInputRef = useRef(null);
  const pendingWardCandidatesRef = useRef([]);

  // Tồn kho & cân nặng ngầm thực tế theo product_id
  const [stockMap, setStockMap] = useState({});
  const [weightMap, setWeightMap] = useState({});
  const [draftQuantities, setDraftQuantities] = useState({});

  // Thông tin người nhận
  const [useAccountInfo, setUseAccountInfo] = useState(true);
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');

  // Địa giới hành chính 2 cấp GHN
  const [provinces, setProvinces] = useState([]);
  const [wards, setWards] = useState([]);
  const [selectedProvinceId, setSelectedProvinceId] = useState('');
  const [selectedWardCode, setSelectedWardCode] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [locatingGPS, setLocatingGPS] = useState(false);
  const [gpsStatusMsg, setGpsStatusMsg] = useState('');

  // Phí vận chuyển GHN
  const [shippingFee, setShippingFee] = useState(0);
  const [calculatingFee, setCalculatingFee] = useState(false);

  // Thông báo Toast tinh tế
  const [toastMessage, setToastMessage] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (cartError) {
      showToast(cartError);
      clearCartError();
    }
  }, [cartError, clearCartError, showToast]);

  const formatVND = (val) => new Intl.NumberFormat('vi-VN').format(Math.round(val || 0)) + ' VNĐ';

  // Đồng bộ tồn kho & cân nặng ngầm mới nhất của các sản phẩm trong giỏ hàng từ backend
  const itemIdsKey = cartItems
    .map((it) => String(it.id || it.product_id || ''))
    .filter(Boolean)
    .join(',');

  useEffect(() => {
    if (!itemIdsKey) {
      setStockMap({});
      setWeightMap({});
      return;
    }

    let cancelled = false;
    const syncProductMeta = async () => {
      const ids = itemIdsKey.split(',');
      const nextStockMap = {};
      const nextWeightMap = {};

      await Promise.all(
        ids.map(async (pid) => {
          try {
            const res = await axios.get(`${API_BASE}/products/${pid}`);
            const pData = res.data?.data || res.data;
            if (pData) {
              nextStockMap[pid] = Math.max(
                0,
                Number(pData.available_stock ?? pData.stock_quantity ?? 0)
              );
              nextWeightMap[pid] = Math.max(1, Number(pData.weight || 3000));
            }
          } catch (_) {
            const localItem = cartItems.find((x) => String(x.id || x.product_id) === pid);
            if (localItem) {
              if (localItem.stock_quantity !== undefined) {
                nextStockMap[pid] = Math.max(0, Number(localItem.stock_quantity));
              }
              nextWeightMap[pid] = Math.max(1, Number(localItem.weight || 3000));
            }
          }
        })
      );

      if (!cancelled) {
        setStockMap((prev) => ({ ...prev, ...nextStockMap }));
        setWeightMap((prev) => ({ ...prev, ...nextWeightMap }));
      }
    };

    syncProductMeta();
    return () => {
      cancelled = true;
    };
  }, [itemIdsKey]);

  // Đồng bộ ô nhập liệu thủ công mỗi khi cartItems thay đổi
  useEffect(() => {
    const updated = {};
    cartItems.forEach((it) => {
      const pid = String(it.id || it.product_id);
      updated[pid] = String(it.quantity || 1);
    });
    setDraftQuantities(updated);
  }, [cartItems]);

  // Tự động ép lại nếu số lượng trong giỏ đang lớn hơn tồn kho thực tế mới cập nhật
  useEffect(() => {
    cartItems.forEach((item) => {
      const pid = String(item.id || item.product_id);
      if (stockMap[pid] !== undefined) {
        const maxStock = stockMap[pid];
        const currentQty = Number(item.quantity || 1);
        if (maxStock > 0 && currentQty > maxStock && setItemQuantity) {
          setItemQuantity(pid, maxStock);
        }
      }
    });
  }, [stockMap]);

  useEffect(() => {
    const userStr = localStorage.getItem('user_info');
    if (userStr && useAccountInfo) {
      try {
        const u = JSON.parse(userStr);
        setReceiverName(u.full_name || u.name || 'KhachHang');
        setReceiverPhone(u.phone_number || u.phone || '0905000000');
      } catch (e) {
        // ignore
      }
    }
  }, [useAccountInfo]);

  useEffect(() => {
    axios
      .get(`${API_BASE}/logistics/locations/provinces`)
      .then((res) => setProvinces(res.data?.data || []))
      .catch(() => setProvinces([]));
  }, []);

  // Lấy danh sách Phường/Xã theo Tỉnh/TP (kèm tự khớp Phường/Xã sau định vị GPS)
  useEffect(() => {
    if (!selectedProvinceId) {
      setWards([]);
      setSelectedWardCode('');
      return;
    }

    let cancelled = false;
    axios
      .get(`${API_BASE}/logistics/locations/wards-by-province`, {
        params: { province_id: selectedProvinceId }
      })
      .then((res) => {
        if (cancelled) return;
        const wardList = res.data?.data || [];
        setWards(wardList);

        if (pendingWardCandidatesRef.current.length > 0) {
          const matchedWard = findBestLocationMatch(
            wardList,
            pendingWardCandidatesRef.current,
            (w) => w.ward_name
          );
          pendingWardCandidatesRef.current = [];

          if (matchedWard) {
            setSelectedWardCode(String(matchedWard.ward_code));
            setGpsStatusMsg((prev) =>
              prev ? `${prev} · ${matchedWard.ward_name}` : `Đã định vị: ${matchedWard.ward_name}`
            );
          } else {
            setSelectedWardCode('');
            setGpsStatusMsg((prev) =>
              prev ? `${prev} (vui lòng chọn Phường/Xã)` : 'Vui lòng chọn Phường/Xã thủ công.'
            );
          }
        }
      })
      .catch(() => {
        if (!cancelled) setWards([]);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedProvinceId]);

  const getItemWeight = (item) => {
    const pid = String(item.id || item.product_id);
    const rawWeight =
      weightMap[pid] !== undefined
        ? weightMap[pid]
        : Number(item.weight || 3000);
    return rawWeight > 0 && rawWeight <= 50 ? rawWeight * 1000 : Math.max(1, rawWeight);
  };

  const subtotal = cartItems.reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1),
    0
  );
  const totalWeight = cartItems.reduce(
    (sum, item) => sum + getItemWeight(item) * Number(item.quantity || 1),
    0
  );
  const totalPayable = subtotal + Number(shippingFee || 0);

  // Tính cước GHN ngầm theo tổng cân nặng thực tế của giỏ hàng
  useEffect(() => {
    const wardObj = wards.find((w) => String(w.ward_code) === String(selectedWardCode));
    if (!wardObj || cartItems.length === 0) {
      setShippingFee(0);
      return;
    }
    const calcFee = async () => {
      setCalculatingFee(true);
      try {
        let length = 50;
        let width = 50;
        let height = 90;
        cartItems.forEach((item) => {
          const name = String(item.name || item.product_name || '').toLowerCase();
          if (name.includes('sofa')) {
            length = Math.max(length, 200);
            width = Math.max(width, 90);
            height = Math.max(height, 80);
          } else if (name.includes('bàn') || name.includes('ban ') || name.includes('table')) {
            length = Math.max(length, 120);
            width = Math.max(width, 80);
            height = Math.max(height, 50);
          }
        });
        const res = await axios.get(`${API_BASE}/logistics/calculate-fee`, {
          params: {
            to_district_id: wardObj.district_id,
            to_ward_code: wardObj.ward_code,
            weight: Math.max(totalWeight, 500),
            insurance_value: Math.max(subtotal, 500000),
            length,
            width,
            height
          }
        });
        setShippingFee(Number(res.data?.shipping_fee || 35000));
      } catch (err) {
        setShippingFee(35000);
      } finally {
        setCalculatingFee(false);
      }
    };
    calcFee();
  }, [selectedWardCode, wards, totalWeight, subtotal, cartItems.length]);

  const getAvailableStock = (item) => {
    const pid = String(item.id || item.product_id);
    if (stockMap[pid] !== undefined) return stockMap[pid];
    if (item.available_stock !== undefined) return Math.max(0, Number(item.available_stock));
    if (item.stock_quantity !== undefined) return Math.max(0, Number(item.stock_quantity));
    return null;
  };

  // Áp dụng số lượng chính xác (từ nút +/- hoặc nhập thủ công)
  const applyExactQuantity = (item, rawValue) => {
    const pid = String(item.id || item.product_id);
    const currentQty = Number(item.quantity || 1);
    const maxStock = getAvailableStock(item);

    const parsed = parseInt(String(rawValue).trim(), 10);

    if (Number.isNaN(parsed)) {
      setDraftQuantities((prev) => ({ ...prev, [pid]: String(currentQty) }));
      return;
    }

    if (parsed <= 0) {
      const confirmDelete = window.confirm(
        parsed < 0
          ? `Số lượng không hợp lệ (${parsed}). Bạn có muốn xóa sản phẩm "${item.name}" khỏi giỏ hàng không?`
          : `Số lượng bằng 0. Bạn có muốn xóa sản phẩm "${item.name}" khỏi giỏ hàng không?`
      );
      if (confirmDelete) {
        removeFromCart && removeFromCart(pid);
        showToast(`Đã xóa "${item.name}" khỏi giỏ hàng`);
      } else {
        setItemQuantity && setItemQuantity(pid, 1);
        setDraftQuantities((prev) => ({ ...prev, [pid]: '1' }));
      }
      return;
    }

    if (maxStock !== null && parsed > maxStock) {
      showToast(
        maxStock <= 0
          ? `Sản phẩm "${item.name}" hiện đã tạm hết hàng trong kho.`
          : `Kho chỉ còn ${maxStock} sản phẩm "${item.name}".`
      );
      const clampedQty = Math.max(1, maxStock);
      setItemQuantity && setItemQuantity(pid, clampedQty);
      setDraftQuantities((prev) => ({ ...prev, [pid]: String(clampedQty) }));
      return;
    }

    setItemQuantity && setItemQuantity(pid, parsed);
    setDraftQuantities((prev) => ({ ...prev, [pid]: String(parsed) }));
  };

  // Định vị GPS -> bóc tách đa cấp hành chính -> tự điền Tỉnh/TP & Phường/Xã
  const handleDetectGPS = () => {
    if (!navigator.geolocation) {
      showToast('Trình duyệt không hỗ trợ định vị GPS.');
      return;
    }

    setLocatingGPS(true);
    setGpsStatusMsg('');

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const provinceCandidates = [];
          const wardCandidates = [];

          try {
            const bdcRes = await axios.get(
              `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=vi`,
              { timeout: 7000 }
            );
            const d = bdcRes.data || {};
            const adminList = Array.isArray(d.localityInfo?.administrative)
              ? [...d.localityInfo.administrative].sort((a, b) => (b.order || 0) - (a.order || 0))
              : [];

            if (d.principalSubdivision) provinceCandidates.push(d.principalSubdivision);
            if (d.city) provinceCandidates.push(d.city);
            adminList.forEach((item) => {
              if (item?.name) {
                provinceCandidates.push(item.name);
                wardCandidates.push(item.name);
              }
            });
            if (d.locality) wardCandidates.unshift(d.locality);
          } catch (_) {
            // Chuyển sang Nominatim nếu BigDataCloud lỗi
          }

          if (wardCandidates.length === 0 || provinceCandidates.length === 0) {
            try {
              const nomRes = await axios.get(
                `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=18&addressdetails=1&accept-language=vi`,
                { timeout: 7000 }
              );
              const addr = nomRes.data?.address || {};
              [addr.city, addr.state, addr.province].filter(Boolean).forEach((v) => provinceCandidates.push(v));
              [addr.quarter, addr.suburb, addr.village, addr.town, addr.hamlet, addr.city_district]
                .filter(Boolean)
                .forEach((v) => wardCandidates.push(v));
            } catch (_) {
              // ignore
            }
          }

          const matchedProv = findBestLocationMatch(
            provinces,
            provinceCandidates,
            (p) => p.province_name,
            MERGED_PROVINCE_ALIASES
          );

          if (matchedProv) {
            const provIdStr = String(matchedProv.province_id);
            setGpsStatusMsg(`Vị trí: ${matchedProv.province_name}`);

            if (provIdStr === String(selectedProvinceId) && wards.length > 0) {
              const matchedWard = findBestLocationMatch(wards, wardCandidates, (w) => w.ward_name);
              if (matchedWard) {
                setSelectedWardCode(String(matchedWard.ward_code));
                setGpsStatusMsg(`Vị trí: ${matchedProv.province_name} · ${matchedWard.ward_name}`);
              } else {
                setSelectedWardCode('');
                setGpsStatusMsg(`Vị trí: ${matchedProv.province_name} (vui lòng chọn Phường/Xã)`);
              }
            } else {
              pendingWardCandidatesRef.current = wardCandidates;
              setSelectedWardCode('');
              setSelectedProvinceId(provIdStr);
            }
          } else {
            const fallbackLabel = provinceCandidates[0] || 'không xác định';
            setGpsStatusMsg('');
            showToast(`Đã xác định "${fallbackLabel}", vui lòng chọn Tỉnh/Thành phố thủ công.`);
          }

          setStreetAddress('');
          setTimeout(() => streetInputRef.current?.focus(), 120);
        } catch (err) {
          console.error('Lỗi định vị GPS:', err);
          showToast('Không thể kết nối dịch vụ bản đồ. Vui lòng chọn Tỉnh/Thành phố thủ công.');
        } finally {
          setLocatingGPS(false);
        }
      },
      (geoErr) => {
        setLocatingGPS(false);
        if (geoErr.code === 1) {
          showToast('Bạn đã từ chối quyền truy cập vị trí trên trình duyệt.');
        } else {
          showToast('Không lấy được tín hiệu GPS. Vui lòng chọn địa chỉ thủ công.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const handleProceedToReview = () => {
    if (cartItems.length === 0) return;

    for (const item of cartItems) {
      const maxStock = getAvailableStock(item);
      const qty = Number(item.quantity || 1);
      if (maxStock !== null && (maxStock <= 0 || qty > maxStock)) {
        showToast(
          `Kho chỉ còn ${Math.max(0, maxStock)} sản phẩm "${item.name}".`
        );
        return;
      }
    }

    if (!receiverName.trim()) {
      showToast('Vui lòng nhập tên người nhận hàng.');
      return;
    }
    const cleanPhone = receiverPhone.replace(/\D/g, '');
    if (cleanPhone.length < 9 || cleanPhone.length > 11) {
      showToast('Vui lòng nhập số điện thoại hợp lệ (10 số).');
      return;
    }
    if (!selectedProvinceId || !selectedWardCode) {
      showToast('Vui lòng chọn đầy đủ Tỉnh/Thành phố và Phường/Xã.');
      return;
    }
    if (!streetAddress.trim()) {
      showToast('Vui lòng nhập số nhà, tên đường cụ thể.');
      streetInputRef.current?.focus();
      return;
    }

    const provObj = provinces.find((p) => String(p.province_id) === String(selectedProvinceId));
    const wardObj = wards.find((w) => String(w.ward_code) === String(selectedWardCode));
    const fullAddress = `${streetAddress.trim()}, ${wardObj?.ward_name || ''}, ${provObj?.province_name || ''}`;

    navigate('/checkout-review', {
      state: {
        customer_name: receiverName.trim(),
        phone_number: cleanPhone,
        shipping_address: fullAddress,
        province_name: provObj?.province_name || '',
        ward_name: wardObj?.ward_name || '',
        district_name: wardObj?.district_name || '',
        to_district_id: wardObj?.district_id,
        to_ward_code: wardObj?.ward_code,
        items: cartItems.map((it) => ({
          product_id: it.id || it.product_id,
          name: it.name,
          image_url: getProductImage(it),
          quantity: Number(it.quantity || 1),
          price: Number(it.price || 0),
          weight: getItemWeight(it)
        })),
        subtotal,
        shipping_fee: Number(shippingFee || 0),
        total_amount: totalPayable,
        total_weight: totalWeight,
        clearCartAfterOrder: true
      }
    });
  };

  return (
    <div className="fc-cart-page">
      <style>{`
        .fc-cart-page {
          min-height: 100vh;
          background-color: #FAF8F5;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          padding: 28px 24px 72px;
        }

        .fc-cart-container {
          max-width: 1140px;
          margin: 0 auto;
        }

        @keyframes fcFadeSlideUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes fcShimmer {
          0% { background-position: -300px 0; }
          100% { background-position: 300px 0; }
        }

        @keyframes fcToastIn {
          from { opacity: 0; transform: translateY(14px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        .fc-animate-in {
          animation: fcFadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-back-link {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          color: #6E655D;
          text-decoration: none;
          font-size: 13.5px;
          font-weight: 500;
          margin-bottom: 18px;
          transition: color 0.2s ease, transform 0.2s ease;
        }

        .fc-back-link:hover {
          color: #2C2621;
          transform: translateX(-2px);
        }

        .fc-page-title {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 30px;
          font-weight: 600;
          color: #2C2621;
          margin: 4px 0 24px;
        }

        .fc-cart-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
          gap: 28px;
          align-items: start;
        }

        .fc-card {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 18px;
          padding: 22px 24px;
          box-shadow: 0 8px 24px rgba(44, 38, 33, 0.03);
        }

        .fc-item-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 14px;
          padding: 16px 0;
          flex-wrap: wrap;
          transition: background-color 0.2s ease;
        }

        .fc-item-thumb {
          width: 76px;
          height: 76px;
          object-fit: cover;
          border-radius: 11px;
          border: 1px solid #EAE4DC;
          background-color: #F3EFEA;
          transition: transform 0.4s cubic-bezier(0.22, 1, 0.36, 1);
        }

        .fc-item-row:hover .fc-item-thumb {
          transform: scale(1.03);
        }

        /* Stepper */
        .fc-qty-group {
          display: inline-flex;
          align-items: center;
          background-color: #FAF8F5;
          border: 1px solid #DFD7CC;
          border-radius: 9px;
          overflow: hidden;
        }

        .fc-qty-btn {
          width: 32px;
          height: 34px;
          background: transparent;
          color: #2C2621;
          border: none;
          font-size: 15px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 0.2s ease, opacity 0.2s ease;
        }

        .fc-qty-btn:hover:not(:disabled) {
          background-color: #EFE9E0;
        }

        .fc-qty-btn:disabled {
          opacity: 0.32;
          cursor: not-allowed;
        }

        .fc-qty-input {
          width: 42px;
          height: 34px;
          text-align: center;
          background: #FFFFFF;
          color: #2C2621;
          border: none;
          border-left: 1px solid #EAE4DC;
          border-right: 1px solid #EAE4DC;
          font-weight: 600;
          font-size: 13px;
          outline: none;
        }

        .fc-remove-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 34px;
          height: 34px;
          margin-left: 4px;
          background-color: transparent;
          color: #9A9086;
          border: 1px solid transparent;
          border-radius: 8px;
          cursor: pointer;
          transition: color 0.2s ease, background-color 0.2s ease, border-color 0.2s ease;
        }

        .fc-remove-btn:hover {
          color: #9E473B;
          background-color: #F8ECEA;
          border-color: #EAD1CD;
        }

        /* Form Elements */
        .fc-field-label {
          font-size: 11.5px;
          font-weight: 600;
          letter-spacing: 0.03em;
          color: #6E655D;
          display: block;
          margin-bottom: 5px;
        }

        .fc-input {
          width: 100%;
          box-sizing: border-box;
          padding: 10px 12px;
          background-color: #FAF8F5;
          border: 1px solid #E2DBD0;
          border-radius: 9px;
          color: #2C2621;
          font-size: 13px;
          outline: none;
          transition: border-color 0.2s ease, background-color 0.2s ease;
        }

        .fc-input:focus {
          border-color: #8C6D53;
          background-color: #FFFFFF;
        }

        .fc-input:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .fc-gps-btn {
          background-color: #F3EFEA;
          color: #735740;
          border: 1px solid #DFD4C5;
          border-radius: 8px;
          padding: 5px 11px;
          font-size: 11.5px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.2s ease;
        }

        .fc-gps-btn:hover:not(:disabled) {
          background-color: #E8E0D5;
        }

        .fc-gps-btn:disabled {
          opacity: 0.65;
          cursor: wait;
        }

        .fc-summary-box {
          background-color: #F6F2EC;
          border: 1px solid #E6DFD5;
          border-radius: 12px;
          padding: 14px 16px;
          margin-bottom: 16px;
          font-size: 13px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .fc-btn-primary {
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #2C2621;
          padding: 13px 20px;
          border-radius: 10px;
          font-weight: 500;
          font-size: 14px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          text-decoration: none;
          transition: background-color 0.25s ease, transform 0.18s ease, box-shadow 0.25s ease;
        }

        .fc-btn-primary:hover:not(:disabled) {
          background-color: #433A33;
          box-shadow: 0 8px 20px rgba(44, 38, 33, 0.14);
        }

        .fc-btn-primary:active:not(:disabled) {
          transform: scale(0.985);
        }

        .fc-skeleton-pill {
          display: inline-block;
          width: 110px;
          height: 16px;
          border-radius: 999px;
          background: linear-gradient(90deg, #F2EDE6 25%, #FAF8F5 50%, #F2EDE6 75%);
          background-size: 600px 100%;
          animation: fcShimmer 1.4s infinite linear;
        }

        .fc-toast {
          position: fixed;
          bottom: 26px;
          right: 26px;
          background-color: #2C2621;
          color: #FAF8F5;
          padding: 12px 20px;
          border-radius: 12px;
          font-size: 13.5px;
          box-shadow: 0 12px 28px rgba(44, 38, 33, 0.18);
          border: 1px solid #4A4038;
          z-index: 9999;
          animation: fcToastIn 0.3s cubic-bezier(0.22, 1, 0.36, 1);
        }
      `}</style>

      <div className="fc-cart-container">
        <Link to="/" className="fc-back-link">
          <ArrowLeft size={15} strokeWidth={1.7} />
          <span>Tiếp tục khám phá sản phẩm</span>
        </Link>

        {cartItems.length === 0 ? (
          <div
            className="fc-animate-in"
            style={{
              maxWidth: '520px',
              margin: '56px auto',
              padding: '48px 32px',
              backgroundColor: '#FFFFFF',
              borderRadius: '20px',
              border: '1px solid #EAE4DC',
              textAlign: 'center',
              boxShadow: '0 10px 30px rgba(44, 38, 33, 0.03)'
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 600,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: '#8C6D53',
                marginBottom: '8px'
              }}
            >
              Giỏ hàng cá nhân
            </div>
            <h2
              style={{
                fontFamily: "'Be Vietnam Pro', 'Segoe UI', sans-serif",
                fontSize: '28px',
                fontWeight: 600,
                margin: '0 0 10px',
                color: '#2C2621'
              }}
            >
              Giỏ hàng của bạn đang trống
            </h2>
            <p style={{ color: '#6E655D', fontSize: '14px', lineHeight: 1.6, marginBottom: '26px' }}>
              Hãy khám phá các thiết kế nội thất tinh giản và lựa chọn mảnh ghép phù hợp cho không gian sống của bạn.
            </p>
            <Link to="/" className="fc-btn-primary">
              Khám phá bộ sưu tập
            </Link>
          </div>
        ) : (
          <div className="fc-animate-in">
            <div
              style={{
                fontSize: '11px',
                fontWeight: 600,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: '#8C6D53'
              }}
            >
              Hoàn tất đơn hàng
            </div>
            <h1 className="fc-page-title">Giỏ Hàng &amp; Thông Tin Giao Hàng</h1>

            <div className="fc-cart-grid">
              {/* CỘT TRÁI: DANH SÁCH SẢN PHẨM TRONG GIỎ */}
              <div className="fc-card">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingBottom: '12px',
                    borderBottom: '1px solid #EAE4DC',
                    marginBottom: '4px'
                  }}
                >
                  <span
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                      color: '#8C6D53'
                    }}
                  >
                    Sản phẩm đã chọn ({cartItems.length})
                  </span>
                </div>

                {cartItems.map((item, idx) => {
                  const itemId = String(item.id || item.product_id);
                  const qty = Number(item.quantity || 1);
                  const maxStock = getAvailableStock(item);
                  const isOutOfStock = maxStock !== null && maxStock <= 0;
                  const canDecrease = !isOutOfStock && qty > 1;
                  const canIncrease = !isOutOfStock && (maxStock === null || qty < maxStock);
                  const inputValue =
                    draftQuantities[itemId] !== undefined ? draftQuantities[itemId] : String(qty);

                  return (
                    <div
                      key={itemId || idx}
                      className="fc-item-row"
                      style={{
                        borderBottom: idx < cartItems.length - 1 ? '1px solid #EAE4DC' : 'none'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flex: '1 1 220px' }}>
                        <img
                          src={getProductImage(item)}
                          alt={item.name}
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = 'https://via.placeholder.com/80/F3EFEA/8C6D53?text=Furniture';
                          }}
                          className="fc-item-thumb"
                        />
                        <div>
                          <Link
                            to={`/products/${itemId}`}
                            style={{
                              fontWeight: 600,
                              fontSize: '14.5px',
                              color: '#2C2621',
                              textDecoration: 'none',
                              display: 'block',
                              lineHeight: 1.35
                            }}
                          >
                            {item.name}
                          </Link>
                          <div style={{ color: '#735740', fontWeight: 600, fontSize: '13.5px', marginTop: '4px' }}>
                            {formatVND(item.price)}
                          </div>
                          <div style={{ marginTop: '6px' }}>
                            {maxStock === null ? (
                              <span className="fc-skeleton-pill" />
                            ) : isOutOfStock ? (
                              <span
                                style={{
                                  display: 'inline-block',
                                  backgroundColor: '#F8ECEA',
                                  color: '#9E473B',
                                  border: '1px solid #EAD1CD',
                                  padding: '2px 9px',
                                  borderRadius: '999px',
                                  fontSize: '11px',
                                  fontWeight: 600
                                }}
                              >
                                Tạm hết hàng
                              </span>
                            ) : (
                              <span
                                style={{
                                  display: 'inline-block',
                                  backgroundColor: '#EEF2EC',
                                  color: '#4A6344',
                                  border: '1px solid #D5E0D2',
                                  padding: '2px 9px',
                                  borderRadius: '999px',
                                  fontSize: '11px',
                                  fontWeight: 500
                                }}
                              >
                                Còn {maxStock} sản phẩm
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Bộ chọn số lượng & Xóa */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <div className="fc-qty-group">
                          <button
                            type="button"
                            disabled={!canDecrease}
                            onClick={() => applyExactQuantity(item, qty - 1)}
                            title={canDecrease ? 'Giảm số lượng' : 'Số lượng tối thiểu là 1'}
                            className="fc-qty-btn"
                          >
                            −
                          </button>

                          <input
                            type="number"
                            value={inputValue}
                            disabled={isOutOfStock}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDraftQuantities((prev) => ({ ...prev, [itemId]: val }));
                              const num = Number(val);
                              if (val !== '' && val !== '-' && !Number.isNaN(num) && num < 0) {
                                applyExactQuantity(item, num);
                              }
                            }}
                            onBlur={(e) => applyExactQuantity(item, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              }
                            }}
                            aria-label={`Số lượng ${item.name}`}
                            className="fc-qty-input"
                          />

                          <button
                            type="button"
                            disabled={!canIncrease}
                            onClick={() => applyExactQuantity(item, qty + 1)}
                            title={canIncrease ? 'Tăng số lượng' : `Chỉ còn tối đa ${maxStock} sản phẩm trong kho`}
                            className="fc-qty-btn"
                          >
                            +
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            removeFromCart && removeFromCart(itemId);
                            showToast(`Đã xóa "${item.name}" khỏi giỏ hàng`);
                          }}
                          title="Xóa khỏi giỏ hàng"
                          aria-label={`Xóa ${item.name}`}
                          className="fc-remove-btn"
                        >
                          <Trash2 size={15} strokeWidth={1.6} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* CỘT PHẢI: FORM ĐỊA CHỈ & TÍNH CƯỚC GHN */}
              <div className="fc-card">
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: '#8C6D53',
                    marginBottom: '14px'
                  }}
                >
                  Thông Tin Người Nhận &amp; Thanh Toán
                </div>

                <div style={{ display: 'flex', gap: '20px', marginBottom: '14px', fontSize: '13px' }}>
                  <label
                    style={{
                      cursor: 'pointer',
                      color: useAccountInfo ? '#2C2621' : '#6E655D',
                      fontWeight: useAccountInfo ? 600 : 400
                    }}
                  >
                    <input
                      type="radio"
                      checked={useAccountInfo}
                      onChange={() => setUseAccountInfo(true)}
                      style={{ marginRight: '6px', accentColor: '#8C6D53' }}
                    />
                    Dùng thông tin tài khoản
                  </label>
                  <label
                    style={{
                      cursor: 'pointer',
                      color: !useAccountInfo ? '#2C2621' : '#6E655D',
                      fontWeight: !useAccountInfo ? 600 : 400
                    }}
                  >
                    <input
                      type="radio"
                      checked={!useAccountInfo}
                      onChange={() => {
                        setUseAccountInfo(false);
                        setReceiverName('');
                        setReceiverPhone('');
                      }}
                      style={{ marginRight: '6px', accentColor: '#8C6D53' }}
                    />
                    Người nhận khác
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
                  <div>
                    <label className="fc-field-label">Tên người nhận</label>
                    <input
                      type="text"
                      value={receiverName}
                      onChange={(e) => setReceiverName(e.target.value)}
                      placeholder="Nhập họ tên..."
                      className="fc-input"
                      style={{ fontWeight: 500 }}
                    />
                  </div>
                  <div>
                    <label className="fc-field-label">Số điện thoại</label>
                    <input
                      type="text"
                      value={receiverPhone}
                      onChange={(e) => setReceiverPhone(e.target.value)}
                      placeholder="0905xxxxxx"
                      className="fc-input"
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '8px',
                    gap: '8px',
                    flexWrap: 'wrap'
                  }}
                >
                  <span className="fc-field-label" style={{ marginBottom: 0 }}>
                    Khu vực giao hàng (Tỉnh/TP &amp; Phường/Xã)
                  </span>
                  <button
                    type="button"
                    onClick={handleDetectGPS}
                    disabled={locatingGPS}
                    className="fc-gps-btn"
                  >
                    {locatingGPS ? 'Đang xác định vị trí...' : 'Định vị vị trí hiện tại'}
                  </button>
                </div>

                {gpsStatusMsg && (
                  <div style={{ fontSize: '12px', color: '#4A6344', marginBottom: '10px', fontWeight: 500 }}>
                    {gpsStatusMsg}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                  <select
                    value={selectedProvinceId}
                    onChange={(e) => {
                      pendingWardCandidatesRef.current = [];
                      setGpsStatusMsg('');
                      setSelectedProvinceId(e.target.value);
                    }}
                    className="fc-input"
                  >
                    <option value="">Chọn Tỉnh / Thành phố</option>
                    {provinces.map((p) => (
                      <option key={p.province_id} value={p.province_id}>
                        {p.province_name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={selectedWardCode}
                    onChange={(e) => setSelectedWardCode(e.target.value)}
                    disabled={!selectedProvinceId}
                    className="fc-input"
                  >
                    <option value="">Chọn Phường / Xã</option>
                    {wards.map((w) => (
                      <option key={w.ward_code} value={w.ward_code}>
                        {w.ward_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label className="fc-field-label">Địa chỉ chi tiết (Số nhà, tên đường)</label>
                  <input
                    ref={streetInputRef}
                    type="text"
                    value={streetAddress}
                    onChange={(e) => setStreetAddress(e.target.value)}
                    placeholder="Ví dụ: 54 Trần Văn Ơn..."
                    className="fc-input"
                  />
                </div>

                <div className="fc-summary-box">
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#6E655D' }}>
                    <span>Tạm tính tiền hàng</span>
                    <span style={{ color: '#2C2621', fontWeight: 500 }}>{formatVND(subtotal)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#6E655D' }}>
                    <span>Cước vận chuyển GHN dự kiến</span>
                    <span style={{ color: '#8C6D53', fontWeight: 500 }}>
                      {calculatingFee ? 'Đang tính cước...' : formatVND(shippingFee)}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      borderTop: '1px solid #DFD7CC',
                      paddingTop: '9px',
                      marginTop: '2px',
                      fontWeight: 600,
                      fontSize: '15.5px',
                      color: '#2C2621'
                    }}
                  >
                    <span>Tổng thanh toán</span>
                    <span style={{ color: '#735740' }}>{formatVND(totalPayable)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleProceedToReview}
                  className="fc-btn-primary"
                  style={{ width: '100%' }}
                >
                  Tiếp tục thanh toán qua VNPAY
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* TOAST NOTIFICATION */}
      {toastMessage && (
        <div className="fc-toast" role="status">
          {toastMessage}
        </div>
      )}
    </div>
  );
}