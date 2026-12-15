import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import { useCart } from '../context/CartContext';
import { ArrowLeft, ImagePlus, X } from 'lucide-react';
import { findBestLocationMatch, MERGED_PROVINCE_ALIASES } from '../utils/locationMatching';

const API_BASE = 'http://localhost:8005/api/v1';
const BACKEND_ORIGIN = 'http://localhost:8005';

const CATEGORY_LABELS = {
  SOFA: 'Sofa & ghế thư giãn',
  BAN: 'Bàn trà & bàn ăn',
  GHE: 'Ghế đơn & ghế ăn',
  TU: 'Tủ & kệ trang trí',
  DEN: 'Đèn & chiếu sáng'
};

const STYLE_THEMES = {
  JAPANDI: {
    label: 'Japandi',
    cardBg: '#FCF9F0',
    cardBorder: '#E6D7AC',
    badgeBg: '#F6EED3',
    badgeText: '#7C6226',
    btnBg: '#8C6E32',
    priceColor: '#7C6226'
  },
  MODERN: {
    label: 'Modern',
    cardBg: '#F3F7FB',
    cardBorder: '#C7D8E8',
    badgeBg: '#E3EEF7',
    badgeText: '#355C7D',
    btnBg: '#3B658A',
    priceColor: '#355C7D'
  },
  SCANDINAVIAN: {
    label: 'Scandinavian',
    cardBg: '#F4F8F8',
    cardBorder: '#C9D9DC',
    badgeBg: '#E4EFF1',
    badgeText: '#3E636B',
    btnBg: '#466E77',
    priceColor: '#3E636B'
  },
  MINIMALIST: {
    label: 'Minimalist',
    cardBg: '#F8F7F5',
    cardBorder: '#DDD8D0',
    badgeBg: '#ECEAE5',
    badgeText: '#544F49',
    btnBg: '#4F4A44',
    priceColor: '#4F4A44'
  },
  INDUSTRIAL: {
    label: 'Industrial',
    cardBg: '#F5F3F1',
    cardBorder: '#CFC7C0',
    badgeBg: '#E8E2DC',
    badgeText: '#574B43',
    btnBg: '#5E5047',
    priceColor: '#574B43'
  },
  INDOCHINE: {
    label: 'Indochine',
    cardBg: '#F2F7F3',
    cardBorder: '#C3D6C7',
    badgeBg: '#E1EFE4',
    badgeText: '#3B5E44',
    btnBg: '#42694C',
    priceColor: '#3B5E44'
  },
  LUXURY: {
    label: 'Luxury',
    cardBg: '#FAF4F6',
    cardBorder: '#E2CAD3',
    badgeBg: '#F3E4EA',
    badgeText: '#754558',
    btnBg: '#7D4B5F',
    priceColor: '#754558'
  },
  DEFAULT: {
    label: 'Tuyển chọn',
    cardBg: '#FFFFFF',
    cardBorder: '#EAE4DC',
    badgeBg: '#EFE8DE',
    badgeText: '#6E5641',
    btnBg: '#2C2621',
    priceColor: '#735740'
  }
};

const QUICK_REVIEW_TAGS = [
  'Hoàn thiện sắc sảo, chắc chắn',
  'Màu sắc và chất liệu chuẩn hình ảnh',
  'Đóng gói cẩn thận, giao hàng đúng hẹn',
  'Phối hợp rất hài hòa với phòng khách'
];

const RATING_TEXT = {
  5: 'Tuyệt vời',
  4: 'Rất hài lòng',
  3: 'Hài lòng',
  2: 'Tạm ổn',
  1: 'Chưa hài lòng'
};

const getStyleTheme = (styleTag) => {
  const key = String(styleTag || '').toUpperCase().trim();
  return STYLE_THEMES[key] || STYLE_THEMES.DEFAULT;
};

const minDelay = (ms = 1000) => new Promise((resolve) => setTimeout(resolve, ms));

const resolveMediaUrl = (rawUrl) => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  const cleanUrl = rawUrl.trim();
  if (
    cleanUrl.startsWith('http://') ||
    cleanUrl.startsWith('https://') ||
    cleanUrl.startsWith('data:') ||
    cleanUrl.startsWith('blob:')
  ) {
    return cleanUrl;
  }
  return `${BACKEND_ORIGIN}${cleanUrl.startsWith('/') ? '' : '/'}${cleanUrl}`;
};

const getProductImage = (prod) => {
  const FALLBACK = 'https://via.placeholder.com/600x450/F3EFEA/8C6D53?text=Furniture+AI';
  if (!prod) return FALLBACK;

  let candidate =
    prod.image_url ||
    prod.primary_image ||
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

  return resolveMediaUrl(candidate) || FALLBACK;
};

export default function ProductDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const streetInputRef = useRef(null);
  const pendingWardCandidatesRef = useRef([]);
  const reviewFileInputRef = useRef(null);

  const [product, setProduct] = useState(null);
  const [similarProducts, setSimilarProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [quantity, setQuantity] = useState(1);
  const [draftQuantity, setDraftQuantity] = useState('1');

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

  // Đánh giá & nhận xét sản phẩm (kèm ảnh thực tế)
  const [reviews, setReviews] = useState([]);
  const [reviewFilterStar, setReviewFilterStar] = useState('ALL');
  const [ratingInput, setRatingInput] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [commentInput, setCommentInput] = useState('');
  const [reviewImageFile, setReviewImageFile] = useState(null);
  const [reviewImagePreview, setReviewImagePreview] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Xem ảnh đánh giá kích thước lớn
  const [lightboxImageUrl, setLightboxImageUrl] = useState(null);

  // Trả lời tiếp dưới một bình luận
  const [replyingReviewId, setReplyingReviewId] = useState(null);
  const [replyTextMap, setReplyTextMap] = useState({});
  const [sendingReplyId, setSendingReplyId] = useState(null);

  // Thông báo Toast tinh tế
  const [toastMessage, setToastMessage] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = (msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Giải phóng URL tạm khi đổi ảnh hoặc unmount
  useEffect(() => {
    return () => {
      if (reviewImagePreview && reviewImagePreview.startsWith('blob:')) {
        URL.revokeObjectURL(reviewImagePreview);
      }
    };
  }, [reviewImagePreview]);

  const formatVND = (val) => new Intl.NumberFormat('vi-VN').format(Math.round(val || 0)) + ' VNĐ';

  const maxStock = product
    ? Math.max(0, Number(product.available_stock ?? product.stock_quantity ?? 0))
    : 0;
  const isOutOfStock = !loading && maxStock <= 0;

  useEffect(() => {
    setDraftQuantity(isOutOfStock ? '0' : String(quantity));
  }, [quantity, isOutOfStock]);

  useEffect(() => {
    if (!product) return;
    if (maxStock <= 0) {
      setQuantity(1);
    } else if (quantity > maxStock) {
      setQuantity(maxStock);
    } else if (quantity < 1) {
      setQuantity(1);
    }
  }, [product, maxStock]);

  useEffect(() => {
    const userStr = localStorage.getItem('user_info');
    if (userStr && useAccountInfo) {
      try {
        const u = JSON.parse(userStr);
        setReceiverName(u.full_name || u.name || 'Khách hàng');
        setReceiverPhone(u.phone_number || u.phone || '0905000000');
      } catch (e) {
        // ignore
      }
    }
  }, [useAccountInfo]);

  useEffect(() => {
    let cancelled = false;
    const fetchData = async () => {
      setLoading(true);
      setReviewFilterStar('ALL');
      setReplyingReviewId(null);

      try {
        const [prodRes, provRes, revRes, relRes] = await Promise.all([
          axios.get(`${API_BASE}/products/${id}`),
          axios.get(`${API_BASE}/logistics/locations/provinces`),
          axios.get(`${API_BASE}/products/${id}/reviews`).catch(() => ({ data: { data: [] } })),
          axios.get(`${API_BASE}/products/${id}/related`).catch(() => ({ data: { data: [] } })),
          minDelay(1000)
        ]);
        if (cancelled) return;

        const pData = prodRes.data?.data || prodRes.data;
        setProduct(pData);
        setReviews(revRes.data?.data || pData?.reviews || []);
        setSimilarProducts(relRes.data?.data || []);
        setProvinces(provRes.data?.data || []);
        setQuantity(1);
        setDraftQuantity('1');
      } catch (err) {
        console.error('Lỗi tải chi tiết sản phẩm:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchData();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!selectedProvinceId) {
      setWards([]);
      setSelectedWardCode('');
      return;
    }

    let cancelled = false;
    const fetchWards = async () => {
      try {
        const res = await axios.get(`${API_BASE}/logistics/locations/wards-by-province`, {
          params: { province_id: selectedProvinceId }
        });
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
              prev ? `${prev} (vui lòng chọn phường/xã)` : 'Vui lòng chọn phường/xã thủ công.'
            );
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Lỗi tải phường/xã:', err);
          setWards([]);
        }
      }
    };

    fetchWards();
    return () => {
      cancelled = true;
    };
  }, [selectedProvinceId]);

  useEffect(() => {
    const wardObj = wards.find((w) => String(w.ward_code) === String(selectedWardCode));
    if (!wardObj || !product) {
      setShippingFee(0);
      return;
    }
    const calcFee = async () => {
      setCalculatingFee(true);
      try {
        const rawWeight = Number(product.weight || 3000);
        const weightPerItem = rawWeight > 0 && rawWeight <= 50 ? rawWeight * 1000 : rawWeight;
        const weight = weightPerItem * quantity;
        const insurance = Number(product.price || 500000) * quantity;
        const productName = String(product.name || '').toLowerCase();
        const dimensions =
          productName.includes('sofa')
            ? { length: 200, width: 90, height: 80 }
            : (productName.includes('bàn') || productName.includes('ban ') || productName.includes('table'))
              ? { length: 120, width: 80, height: 50 }
              : { length: 50, width: 50, height: 90 };
        const res = await axios.get(`${API_BASE}/logistics/calculate-fee`, {
          params: {
            to_district_id: wardObj.district_id,
            to_ward_code: wardObj.ward_code,
            weight,
            insurance_value: insurance,
            ...dimensions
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
  }, [selectedWardCode, wards, quantity, product]);

  const applyExactQuantity = (rawValue) => {
    if (!product) return quantity;

    if (isOutOfStock) {
      setDraftQuantity('0');
      return 0;
    }

    const parsed = parseInt(String(rawValue).trim(), 10);

    if (Number.isNaN(parsed)) {
      setDraftQuantity(String(quantity));
      return quantity;
    }

    if (parsed <= 0) {
      showToast(
        parsed < 0
          ? `Số lượng không hợp lệ (${parsed}). Tối thiểu là 1 sản phẩm.`
          : 'Số lượng đặt mua tối thiểu là 1 sản phẩm.'
      );
      setQuantity(1);
      setDraftQuantity('1');
      return 1;
    }

    if (parsed > maxStock) {
      showToast(`Kho chỉ còn ${maxStock} sản phẩm "${product.name}".`);
      const clampedQty = Math.max(1, maxStock);
      setQuantity(clampedQty);
      setDraftQuantity(String(clampedQty));
      return clampedQty;
    }

    setQuantity(parsed);
    setDraftQuantity(String(parsed));
    return parsed;
  };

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
            // fallback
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
                setGpsStatusMsg(`Vị trí: ${matchedProv.province_name} (vui lòng chọn phường/xã)`);
              }
            } else {
              pendingWardCandidatesRef.current = wardCandidates;
              setSelectedWardCode('');
              setSelectedProvinceId(provIdStr);
            }
          } else {
            const fallbackLabel = provinceCandidates[0] || 'không xác định';
            setGpsStatusMsg('');
            showToast(`Đã xác định "${fallbackLabel}", vui lòng chọn tỉnh/thành phố thủ công.`);
          }

          setStreetAddress('');
          setTimeout(() => streetInputRef.current?.focus(), 120);
        } catch (err) {
          console.error('Lỗi định vị GPS:', err);
          showToast('Không thể kết nối dịch vụ bản đồ. Vui lòng chọn tỉnh/thành phố thủ công.');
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
    if (isOutOfStock) {
      showToast('Sản phẩm này hiện đã tạm hết hàng.');
      return;
    }

    const validQty = applyExactQuantity(draftQuantity);
    if (validQty <= 0 || validQty > maxStock) {
      return;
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
      showToast('Vui lòng chọn đầy đủ tỉnh/thành phố và phường/xã.');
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
    const itemWeight = Number(product.weight || 3000);
    const subtotal = Number(product.price || 0) * validQty;
    const totalAmount = subtotal + Number(shippingFee || 0);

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
        items: [
          {
            product_id: product.id,
            name: product.name,
            image_url: getProductImage(product),
            quantity: validQty,
            price: Number(product.price || 0),
            weight: itemWeight,
            stock_quantity: maxStock
          }
        ],
        subtotal,
        shipping_fee: Number(shippingFee || 0),
        total_amount: totalAmount,
        total_weight: itemWeight * validQty,
        clearCartAfterOrder: false
      }
    });
  };

  // Chọn ảnh thực tế đính kèm nhận xét
  const handleSelectReviewImage = (e) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) {
      showToast('Vui lòng chọn ảnh định dạng JPG, PNG hoặc WEBP.');
      e.target.value = '';
      return;
    }

    if (selected.size > 5 * 1024 * 1024) {
      showToast('Dung lượng ảnh tối đa là 5MB.');
      e.target.value = '';
      return;
    }

    setReviewImageFile(selected);
    setReviewImagePreview(URL.createObjectURL(selected));
  };

  const handleClearReviewImage = () => {
    setReviewImageFile(null);
    setReviewImagePreview('');
    if (reviewFileInputRef.current) {
      reviewFileInputRef.current.value = '';
    }
  };

  // Gửi nhận xét mới (kèm ảnh thực tế nếu có) tới POST /api/v1/products/{id}/reviews
  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (!commentInput.trim()) {
      showToast('Vui lòng nhập nội dung nhận xét trước khi gửi.');
      return;
    }

    setSubmittingReview(true);
    try {
      const token = localStorage.getItem('access_token');
      const userStr = localStorage.getItem('user_info');
      let authorName = receiverName?.trim() || 'Khách hàng';
      if (userStr) {
        try {
          const u = JSON.parse(userStr);
          if (u.full_name || u.name) authorName = u.full_name || u.name;
        } catch {
          // ignore
        }
      }

      const formData = new FormData();
      formData.append('user_name', authorName);
      formData.append('rating', String(ratingInput));
      formData.append('comment', commentInput.trim());
      if (reviewImageFile) {
        formData.append('file', reviewImageFile);
      }

      const res = await axios.post(`${API_BASE}/products/${id}/reviews`, formData, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });

      const savedReview = res.data?.data || {
        id: Date.now(),
        user_name: authorName,
        rating: ratingInput,
        comment: commentInput.trim(),
        image_url: reviewImagePreview || null,
        created_at: 'Vừa xong',
        replies: []
      };

      setReviews((prev) => [savedReview, ...prev]);
      setCommentInput('');
      handleClearReviewImage();
      setReviewFilterStar('ALL');
      showToast('Cảm ơn bạn đã gửi đánh giá sản phẩm');
    } catch (err) {
      showToast(err.response?.data?.detail || 'Không thể gửi đánh giá lúc này.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleSendReviewReply = async (reviewId) => {
    const msg = (replyTextMap[reviewId] || '').trim();
    if (!msg) {
      showToast('Vui lòng nhập nội dung phản hồi.');
      return;
    }

    setSendingReplyId(reviewId);
    try {
      const token = localStorage.getItem('access_token');
      const senderName = receiverName?.trim() || 'Khách hàng';

      await axios.post(
        `${API_BASE}/products/${id}/reviews/${reviewId}/reply`,
        {
          sender_name: senderName,
          message: msg
        },
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );

      setReviews((prev) =>
        prev.map((rv) =>
          String(rv.id) === String(reviewId)
            ? {
                ...rv,
                replies: [
                  ...(rv.replies || []),
                  {
                    id: Date.now(),
                    sender_role: 'CUSTOMER',
                    sender_name: senderName,
                    message: msg,
                    created_at: 'Vừa xong'
                  }
                ]
              }
            : rv
        )
      );

      setReplyTextMap((prev) => ({ ...prev, [reviewId]: '' }));
      setReplyingReviewId(null);
      showToast('Đã gửi phản hồi của bạn');
    } catch (err) {
      showToast(err.response?.data?.detail || 'Không thể gửi phản hồi lúc này.');
    } finally {
      setSendingReplyId(null);
    }
  };

  const handleAppendQuickTag = (tagText) => {
    setCommentInput((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return tagText;
      if (trimmed.includes(tagText)) return prev;
      return `${trimmed}. ${tagText}`;
    });
  };

  const resolvedImage = getProductImage(product);
  const subtotal = Number(product?.price || 0) * quantity;
  const totalPayable = subtotal + Number(shippingFee || 0);

  const canDecrease = !isOutOfStock && quantity > 1;
  const canIncrease = !isOutOfStock && quantity < maxStock;
  const styleTheme = getStyleTheme(product?.style_tag);
  const categoryDisplay =
    CATEGORY_LABELS[String(product?.category || '').toUpperCase()] || product?.category || 'Nội thất';

  const totalReviews = reviews.length;
  const averageRating =
    totalReviews > 0
      ? (reviews.reduce((sum, r) => sum + Number(r.rating || 5), 0) / totalReviews).toFixed(1)
      : '5.0';

  const starCounts = [5, 4, 3, 2, 1].reduce((acc, star) => {
    acc[star] = reviews.filter((r) => Number(r.rating || 5) === star).length;
    return acc;
  }, {});

  const filteredReviews =
    reviewFilterStar === 'ALL'
      ? reviews
      : reviews.filter((r) => Number(r.rating || 5) === Number(reviewFilterStar));

  const activeStarDisplay = hoverRating || ratingInput;

  return (
    <div className="fc-detail-shell">
      <style>{`
        .fc-detail-shell {
          min-height: 100vh;
          background-color: #FAF8F5;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          position: relative;
          display: flex;
          flex-direction: column;
        }

        .fc-watermark-bg {
          position: fixed;
          inset: 0;
          pointer-events: none;
          z-index: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
        }

        .fc-detail-main {
          position: relative;
          z-index: 1;
          flex: 1;
          padding: 28px 24px 64px;
        }

        .fc-detail-container {
          max-width: 1140px;
          margin: 0 auto;
        }

        @keyframes fcFadeSlideUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes fcOrbitCW {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        @keyframes fcOrbitCCW {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }

        @keyframes fcPulseBreath {
          0%, 100% { opacity: 0.72; transform: scale(0.97); }
          50% { opacity: 1; transform: scale(1.03); }
        }

        @keyframes fcToastIn {
          from { opacity: 0; transform: translateY(14px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        .fc-animate-in {
          animation: fcFadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-loader-overlay {
          position: fixed;
          inset: 0;
          background-color: rgba(250, 248, 245, 0.82);
          backdrop-filter: blur(5px);
          z-index: 9990;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 18px;
        }

        .fc-loader-orbital {
          position: relative;
          width: 76px;
          height: 76px;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .fc-ring-outer {
          position: absolute;
          inset: 0;
          border-radius: 50%;
          border: 1.5px solid #E4DDD2;
          border-top-color: #8C6D53;
          border-right-color: #2C2621;
          animation: fcOrbitCW 1.35s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
        }

        .fc-ring-inner {
          position: absolute;
          inset: 11px;
          border-radius: 50%;
          border: 1.5px dashed #C7B9A7;
          border-bottom-color: #8C6D53;
          animation: fcOrbitCCW 1.8s linear infinite;
        }

        .fc-loader-core {
          animation: fcPulseBreath 1.6s ease-in-out infinite;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .fc-back-link {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          color: #6E655D;
          text-decoration: none;
          font-size: 13.5px;
          font-weight: 500;
          margin-bottom: 24px;
          transition: color 0.2s ease, transform 0.2s ease;
        }

        .fc-back-link:hover {
          color: #2C2621;
          transform: translateX(-2px);
        }

        .fc-product-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
          gap: 36px;
          align-items: start;
        }

        .fc-image-frame {
          border-radius: 18px;
          overflow: hidden;
          border-width: 1px;
          border-style: solid;
          box-shadow: 0 12px 32px rgba(44, 38, 33, 0.04);
        }

        .fc-product-img {
          width: 100%;
          height: 440px;
          object-fit: cover;
          display: block;
          transition: transform 0.7s cubic-bezier(0.22, 1, 0.36, 1);
        }

        .fc-image-frame:hover .fc-product-img {
          transform: scale(1.025);
        }

        .fc-assurance-strip {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          margin-top: 14px;
          padding: 12px 16px;
          background-color: rgba(243, 239, 234, 0.9);
          border: 1px solid #E6DFD5;
          border-radius: 12px;
          font-size: 12.5px;
          color: #5C534B;
          flex-wrap: wrap;
        }

        .fc-title {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 32px;
          font-weight: 600;
          color: #2C2621;
          margin: 10px 0 8px;
          line-height: 1.25;
        }

        .fc-desc-box {
          border-width: 1px;
          border-style: solid;
          border-radius: 12px;
          padding: 14px 16px;
          font-size: 13.5px;
          color: #5C534B;
          line-height: 1.65;
          margin-bottom: 20px;
        }

        .fc-qty-group {
          display: inline-flex;
          align-items: center;
          background-color: #FFFFFF;
          border: 1px solid #DFD7CC;
          border-radius: 10px;
          overflow: hidden;
        }

        .fc-qty-btn {
          width: 38px;
          height: 42px;
          background: transparent;
          color: #2C2621;
          border: none;
          font-size: 16px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 0.2s ease, opacity 0.2s ease;
        }

        .fc-qty-btn:hover:not(:disabled) {
          background-color: #F3EFEA;
        }

        .fc-qty-btn:disabled {
          opacity: 0.32;
          cursor: not-allowed;
        }

        .fc-qty-input {
          width: 48px;
          height: 42px;
          text-align: center;
          background: transparent;
          color: #2C2621;
          border: none;
          border-left: 1px solid #EAE4DC;
          border-right: 1px solid #EAE4DC;
          font-weight: 600;
          font-size: 14px;
          outline: none;
        }

        .fc-style-cta {
          color: #FFFFFF;
          border: none;
          padding: 13px 20px;
          border-radius: 10px;
          font-weight: 500;
          font-size: 14px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          text-decoration: none;
          transition: filter 0.22s ease, transform 0.18s ease, box-shadow 0.22s ease;
        }

        .fc-style-cta:hover:not(:disabled) {
          filter: brightness(0.92);
          box-shadow: 0 8px 20px rgba(44, 38, 33, 0.14);
        }

        .fc-style-cta:active:not(:disabled) {
          transform: scale(0.985);
        }

        .fc-style-cta:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .fc-btn-secondary {
          background-color: #FFFFFF;
          color: #2C2621;
          border: 1px solid #DFD7CC;
          padding: 11px 18px;
          border-radius: 10px;
          font-weight: 500;
          font-size: 13.5px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          text-decoration: none;
          transition: background-color 0.22s ease, border-color 0.22s ease, transform 0.18s ease;
        }

        .fc-btn-secondary:hover:not(:disabled) {
          background-color: #F3EFEA;
          border-color: #C9BEB0;
        }

        .fc-btn-secondary:active:not(:disabled) {
          transform: scale(0.985);
        }

        .fc-btn-secondary:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .fc-order-card {
          background-color: #FFFFFF;
          border: 1px solid #E6DFD5;
          border-radius: 16px;
          padding: 22px;
          box-shadow: 0 8px 24px rgba(44, 38, 33, 0.03);
        }

        .fc-field-label {
          font-size: 12px;
          font-weight: 500;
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
          font-size: 12px;
          font-weight: 500;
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
          border-radius: 11px;
          padding: 13px 15px;
          margin-bottom: 16px;
          font-size: 13px;
          display: flex;
          flex-direction: column;
          gap: 7px;
        }

        /* Reviews Section */
        .fc-reviews-section {
          margin-top: 48px;
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 18px;
          padding: 28px 30px;
          box-shadow: 0 8px 24px rgba(44, 38, 33, 0.025);
        }

        .fc-reviews-overview {
          display: grid;
          grid-template-columns: 220px 1fr;
          gap: 28px;
          background-color: #FAF8F5;
          border: 1px solid #EAE4DC;
          border-radius: 14px;
          padding: 20px 24px;
          margin-bottom: 24px;
          align-items: center;
        }

        @media (max-width: 720px) {
          .fc-reviews-overview {
            grid-template-columns: 1fr;
          }
          .fc-reviews-section {
            padding: 22px 18px;
          }
        }

        .fc-filter-chip {
          background-color: #FFFFFF;
          color: #5C534B;
          border: 1px solid #DFD7CC;
          padding: 6px 13px;
          border-radius: 999px;
          font-size: 12.5px;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .fc-filter-chip:hover {
          background-color: #F3EFEA;
          color: #2C2621;
        }

        .fc-filter-chip.active {
          background-color: #2C2621;
          color: #FAF8F5;
          border-color: #2C2621;
          font-weight: 500;
        }

        .fc-star-picker-btn {
          background: transparent;
          border: none;
          padding: 2px 3px;
          font-size: 22px;
          line-height: 1;
          cursor: pointer;
          transition: transform 0.15s ease;
        }

        .fc-star-picker-btn:hover {
          transform: scale(1.12);
        }

        .fc-quick-chip {
          background-color: #F6F2EC;
          color: #5C4D3C;
          border: 1px solid #E4DDD2;
          border-radius: 999px;
          padding: 5px 12px;
          font-size: 12px;
          cursor: pointer;
          transition: background-color 0.2s ease, border-color 0.2s ease;
        }

        .fc-quick-chip:hover {
          background-color: #EFE8DE;
          border-color: #D2C6B6;
        }

        .fc-photo-upload-btn {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          background-color: #FFFFFF;
          color: #5C4D3C;
          border: 1px dashed #C7B9A7;
          border-radius: 9px;
          padding: 7px 13px;
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 0.2s ease, border-color 0.2s ease;
        }

        .fc-photo-upload-btn:hover {
          background-color: #F3EFEA;
          border-color: #8C6D53;
          color: #2C2621;
        }

        .fc-review-card {
          background-color: #FAF8F5;
          padding: 16px 18px;
          border-radius: 13px;
          border: 1px solid #EAE4DC;
        }

        .fc-review-avatar {
          width: 36px;
          height: 36px;
          border-radius: 50%;
          background-color: #EFE8DE;
          color: #735740;
          border: 1px solid #DFD4C5;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 13.5px;
          font-weight: 600;
          flex-shrink: 0;
        }

        .fc-review-photo-thumb {
          width: 112px;
          height: 112px;
          object-fit: cover;
          border-radius: 10px;
          border: 1px solid #DFD7CC;
          cursor: zoom-in;
          transition: transform 0.25s ease, box-shadow 0.25s ease;
        }

        .fc-review-photo-thumb:hover {
          transform: scale(1.03);
          box-shadow: 0 8px 18px rgba(44, 38, 33, 0.12);
        }

        /* Similar Products Grid */
        .fc-similar-section {
          margin-top: 44px;
          padding-top: 32px;
          border-top: 1px solid #E5DDD2;
        }

        .fc-sim-card {
          border-radius: 16px;
          border-width: 1px;
          border-style: solid;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1),
                      box-shadow 0.35s cubic-bezier(0.22, 1, 0.36, 1);
        }

        .fc-sim-card:hover {
          transform: translateY(-4px);
          box-shadow: 0 14px 28px rgba(44, 38, 33, 0.075);
        }

        .fc-sim-img-wrap {
          position: relative;
          height: 185px;
          background-color: #EFEAE2;
          overflow: hidden;
        }

        .fc-sim-img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          transition: transform 0.65s cubic-bezier(0.22, 1, 0.36, 1);
        }

        .fc-sim-card:hover .fc-sim-img {
          transform: scale(1.04);
        }

        /* Footer */
        .fc-footer {
          position: relative;
          z-index: 1;
          background-color: #F2ECE3;
          border-top: 1px solid #E2D9CC;
          padding: 40px 32px 32px;
          color: #5C534B;
        }

        .fc-footer-inner {
          max-width: 1140px;
          margin: 0 auto;
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
          gap: 28px;
        }

        .fc-footer-title {
          font-size: 13.5px;
          font-weight: 600;
          color: #2C2621;
          margin: 0 0 10px;
        }

        .fc-footer-text {
          font-size: 13px;
          line-height: 1.65;
          margin: 0 0 6px;
          color: #6E655D;
        }

        /* Lightbox xem ảnh lớn */
        .fc-lightbox-backdrop {
          position: fixed;
          inset: 0;
          background-color: rgba(44, 38, 33, 0.78);
          backdrop-filter: blur(4px);
          z-index: 9998;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 24px;
        }

        /* Toast */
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

      {/* THỦY ẤN KIẾN TRÚC NỘI THẤT ẨN CHÌM Ở PHÍA SAU */}
      <div className="fc-watermark-bg" aria-hidden="true">
        <svg
          width="680"
          height="680"
          viewBox="0 0 400 400"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ opacity: 0.038 }}
        >
          <path
            d="M85 335V165C85 101.487 136.487 50 200 50C263.513 50 315 101.487 315 165V335"
            stroke="#2C2621"
            strokeWidth="3"
          />
          <path
            d="M110 335V170C110 120.294 150.294 80 200 80C249.706 80 290 120.294 290 170V335"
            stroke="#8C6D53"
            strokeWidth="1.8"
          />
          <line x1="200" y1="80" x2="200" y2="142" stroke="#2C2621" strokeWidth="2.2" />
          <path
            d="M168 164C168 148 182 140 200 140C218 140 232 148 232 164H168Z"
            stroke="#2C2621"
            strokeWidth="2.5"
          />
          <path
            d="M135 232C135 212 155 202 200 202C245 202 265 212 265 232V268H135V232Z"
            stroke="#2C2621"
            strokeWidth="2.6"
          />
          <rect x="124" y="268" width="152" height="22" rx="11" stroke="#8C6D53" strokeWidth="2.4" />
          <line x1="148" y1="290" x2="138" y2="335" stroke="#2C2621" strokeWidth="2.6" />
          <line x1="252" y1="290" x2="262" y2="335" stroke="#2C2621" strokeWidth="2.6" />
          <line x1="65" y1="335" x2="335" y2="335" stroke="#2C2621" strokeWidth="2.4" />
        </svg>
      </div>

      {/* VÒNG XOAY CHỜ LOAD GIỮA MÀN HÌNH (TỐI THIỂU 1 GIÂY) */}
      {loading && (
        <div className="fc-loader-overlay" role="status" aria-live="polite">
          <div className="fc-loader-orbital">
            <div className="fc-ring-outer" />
            <div className="fc-ring-inner" />
            <div className="fc-loader-core">
              <svg width="26" height="26" viewBox="0 0 36 36" fill="none">
                <path
                  d="M9 28V16C9 11.0294 13.0294 7 18 7C22.9706 7 27 11.0294 27 16V28"
                  stroke="#2C2621"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <path
                  d="M12 22H24M14 22V28M22 22V28"
                  stroke="#8C6D53"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </div>
          <div style={{ fontSize: '13.5px', color: '#4E463F', fontWeight: 500 }}>
            Đang tải thông tin chi tiết thiết kế...
          </div>
        </div>
      )}

      <main className="fc-detail-main">
        <div className="fc-detail-container">
          <Link to="/" className="fc-back-link">
            <ArrowLeft size={15} strokeWidth={1.7} />
            <span>Quay lại bộ sưu tập</span>
          </Link>

          {!loading && !product ? (
            <div
              className="fc-animate-in"
              style={{
                textAlign: 'center',
                padding: '64px 24px',
                backgroundColor: '#FFFFFF',
                borderRadius: '18px',
                border: '1px solid #EAE4DC'
              }}
            >
              <p style={{ color: '#6E655D', fontSize: '15px', marginBottom: '16px' }}>
                Không tìm thấy thông tin sản phẩm này.
              </p>
              <Link
                to="/"
                className="fc-style-cta"
                style={{ backgroundColor: '#2C2621', padding: '11px 20px', fontSize: '13.5px' }}
              >
                Trở về trang sản phẩm
              </Link>
            </div>
          ) : product ? (
            <div className="fc-animate-in">
              <div className="fc-product-grid">
                {/* Cột trái: Hình ảnh */}
                <div>
                  <div
                    className="fc-image-frame"
                    style={{
                      backgroundColor: styleTheme.cardBg,
                      borderColor: styleTheme.cardBorder
                    }}
                  >
                    <img
                      src={resolvedImage}
                      alt={product.name}
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = 'https://via.placeholder.com/600x450/F3EFEA/8C6D53?text=Furniture+AI';
                      }}
                      className="fc-product-img"
                    />
                  </div>
                  <div className="fc-assurance-strip">
                    <span>Vận chuyển tiêu chuẩn toàn quốc (GHN)</span>
                    <span>Bảo hành kết cấu 12 tháng</span>
                  </div>
                </div>

                {/* Cột phải: Thông tin & đặt hàng */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        backgroundColor: '#EFE8DE',
                        color: '#735740',
                        padding: '4px 12px',
                        borderRadius: '999px',
                        fontSize: '12px',
                        fontWeight: 500
                      }}
                    >
                      {categoryDisplay}
                    </span>
                    {product.style_tag && (
                      <span
                        style={{
                          backgroundColor: styleTheme.badgeBg,
                          color: styleTheme.badgeText,
                          border: `1px solid ${styleTheme.cardBorder}`,
                          padding: '4px 12px',
                          borderRadius: '999px',
                          fontSize: '12px',
                          fontWeight: 600
                        }}
                      >
                        Phong cách {styleTheme.label}
                      </span>
                    )}
                  </div>

                  <h1 className="fc-title">{product.name}</h1>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', marginBottom: '12px' }}>
                    <span style={{ color: '#B8894A', letterSpacing: '1px' }}>★★★★★</span>
                    <span style={{ color: '#2C2621', fontWeight: 600 }}>{averageRating}</span>
                    <span style={{ color: '#9A9086' }}>({totalReviews} đánh giá)</span>
                  </div>

                  <div style={{ fontSize: '25px', fontWeight: 600, color: styleTheme.priceColor, marginBottom: '12px' }}>
                    {formatVND(product.price)}
                  </div>

                  <div style={{ marginBottom: '16px' }}>
                    {isOutOfStock ? (
                      <span
                        style={{
                          display: 'inline-block',
                          backgroundColor: '#F8ECEA',
                          color: '#9E473B',
                          border: '1px solid #EAD1CD',
                          padding: '4px 12px',
                          borderRadius: '999px',
                          fontSize: '12px',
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
                          padding: '4px 12px',
                          borderRadius: '999px',
                          fontSize: '12px',
                          fontWeight: 500
                        }}
                      >
                        Sẵn hàng tại kho · Còn {maxStock} sản phẩm
                      </span>
                    )}
                  </div>

                  <div
                    className="fc-desc-box"
                    style={{
                      backgroundColor: styleTheme.cardBg,
                      borderColor: styleTheme.cardBorder
                    }}
                  >
                    {product.description || 'Thiết kế nội thất tinh giản, hoàn thiện tỉ mỉ phù hợp với không gian sống đương đại.'}
                  </div>

                  {/* Bộ chọn số lượng & Thêm giỏ hàng */}
                  <div style={{ display: 'flex', gap: '12px', marginBottom: '22px', alignItems: 'center' }}>
                    <div className="fc-qty-group">
                      <button
                        type="button"
                        disabled={!canDecrease}
                        onClick={() => applyExactQuantity(quantity - 1)}
                        title={canDecrease ? 'Giảm số lượng' : 'Số lượng tối thiểu là 1'}
                        className="fc-qty-btn"
                      >
                        −
                      </button>

                      <input
                        type="number"
                        value={draftQuantity}
                        disabled={isOutOfStock}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraftQuantity(val);
                          const num = Number(val);
                          if (val !== '' && val !== '-' && !Number.isNaN(num) && num < 0) {
                            applyExactQuantity(num);
                          }
                        }}
                        onBlur={(e) => applyExactQuantity(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.currentTarget.blur();
                          }
                        }}
                        aria-label={`Số lượng ${product.name}`}
                        className="fc-qty-input"
                      />

                      <button
                        type="button"
                        disabled={!canIncrease}
                        onClick={() => applyExactQuantity(quantity + 1)}
                        title={canIncrease ? 'Tăng số lượng' : `Chỉ còn tối đa ${maxStock} sản phẩm trong kho`}
                        className="fc-qty-btn"
                      >
                        +
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={isOutOfStock}
                      onClick={async () => {
                        if (isOutOfStock) return;
                        const validQty = applyExactQuantity(draftQuantity);
                        if (validQty <= 0) return;
                        const added = await addToCart(
                          { ...product, image_url: resolvedImage, stock_quantity: maxStock },
                          validQty
                        );
                        if (added) {
                          showToast(`Đã thêm ${validQty} "${product.name}" vào giỏ hàng`);
                        }
                      }}
                      className="fc-btn-secondary"
                      style={{ flex: 1, height: '44px' }}
                    >
                      {isOutOfStock ? 'Tạm hết hàng' : 'Thêm vào giỏ hàng'}
                    </button>
                  </div>

                  {/* Khung đặt hàng & thanh toán VNPAY */}
                  <div className="fc-order-card">
                    <div
                      style={{
                        fontSize: '13.5px',
                        fontWeight: 600,
                        color: '#2C2621',
                        marginBottom: '14px'
                      }}
                    >
                      Đặt hàng nhanh và thanh toán trực tuyến
                    </div>

                    <div style={{ display: 'flex', gap: '20px', marginBottom: '14px', fontSize: '13px' }}>
                      <label style={{ cursor: 'pointer', color: useAccountInfo ? '#2C2621' : '#6E655D', fontWeight: useAccountInfo ? 600 : 400 }}>
                        <input
                          type="radio"
                          checked={useAccountInfo}
                          onChange={() => setUseAccountInfo(true)}
                          style={{ marginRight: '6px', accentColor: '#8C6D53' }}
                        />
                        Dùng thông tin tài khoản
                      </label>
                      <label style={{ cursor: 'pointer', color: !useAccountInfo ? '#2C2621' : '#6E655D', fontWeight: !useAccountInfo ? 600 : 400 }}>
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
                          placeholder="Nhập họ và tên..."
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

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
                      <span className="fc-field-label" style={{ marginBottom: 0 }}>
                        Khu vực giao hàng (Tỉnh/Thành phố và Phường/Xã)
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
                        <option value="">Chọn tỉnh / thành phố</option>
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
                        <option value="">Chọn phường / xã</option>
                        {wards.map((w) => (
                          <option key={w.ward_code} value={w.ward_code}>
                            {w.ward_name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ marginBottom: '16px' }}>
                      <label className="fc-field-label">Địa chỉ chi tiết (số nhà, tên đường)</label>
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
                        <span>Tạm tính ({quantity} sản phẩm)</span>
                        <span style={{ color: '#2C2621', fontWeight: 500 }}>{formatVND(subtotal)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#6E655D' }}>
                        <span>Phí vận chuyển GHN dự kiến</span>
                        <span style={{ color: '#8C6D53', fontWeight: 500 }}>
                          {calculatingFee ? 'Đang tính cước...' : formatVND(shippingFee)}
                        </span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          borderTop: '1px solid #DFD7CC',
                          paddingTop: '8px',
                          marginTop: '2px',
                          fontWeight: 600,
                          fontSize: '15px',
                          color: '#2C2621'
                        }}
                      >
                        <span>Tổng thanh toán dự kiến</span>
                        <span style={{ color: styleTheme.priceColor }}>{formatVND(totalPayable)}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isOutOfStock}
                      onClick={handleProceedToReview}
                      className="fc-style-cta"
                      style={{
                        width: '100%',
                        backgroundColor: styleTheme.btnBg
                      }}
                    >
                      {isOutOfStock ? 'Sản phẩm tạm hết hàng' : 'Tiếp tục thanh toán qua VNPAY'}
                    </button>
                  </div>
                </div>
              </div>

              {/* KHU VỰC ĐÁNH GIÁ & NHẬN XÉT SẢN PHẨM (CÓ ĐÍNH KÈM ẢNH THỰC TẾ) */}
              <section className="fc-reviews-section">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '8px', marginBottom: '18px' }}>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 500, color: '#8C6D53', marginBottom: '3px' }}>
                      Đánh giá từ người mua
                    </div>
                    <h2 style={{ margin: 0, fontSize: '19px', fontWeight: 600, color: '#2C2621' }}>
                      Nhận xét và trải nghiệm thực tế ({totalReviews})
                    </h2>
                  </div>
                </div>

                {/* Bảng tổng hợp điểm sao & thanh phân bổ */}
                <div className="fc-reviews-overview">
                  <div style={{ textAlign: 'center', borderRight: '1px solid #EAE4DC', paddingRight: '16px' }}>
                    <div style={{ fontSize: '36px', fontWeight: 700, color: '#2C2621', lineHeight: 1.1 }}>
                      {averageRating}
                      <span style={{ fontSize: '16px', fontWeight: 500, color: '#9A9086' }}> / 5</span>
                    </div>
                    <div style={{ color: '#B8894A', fontSize: '16px', letterSpacing: '2px', margin: '6px 0 4px' }}>
                      ★★★★★
                    </div>
                    <div style={{ fontSize: '12.5px', color: '#6E655D' }}>
                      Dựa trên {totalReviews} lượt đánh giá
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                    {[5, 4, 3, 2, 1].map((star) => {
                      const count = starCounts[star] || 0;
                      const pct = totalReviews > 0 ? Math.round((count / totalReviews) * 100) : 0;
                      return (
                        <div key={star} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12.5px' }}>
                          <span style={{ width: '44px', color: '#5C534B', fontWeight: 500 }}>{star} sao</span>
                          <div style={{ flex: 1, height: '7px', backgroundColor: '#EAE4DC', borderRadius: '999px', overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${pct}%`,
                                height: '100%',
                                backgroundColor: '#B8894A',
                                borderRadius: '999px',
                                transition: 'width 0.4s ease'
                              }}
                            />
                          </div>
                          <span style={{ width: '36px', textAlign: 'right', color: '#8E847A' }}>{count}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Form viết đánh giá mới + đính kèm ảnh thực tế */}
                <form
                  onSubmit={handleSubmitReview}
                  style={{
                    backgroundColor: '#FAF8F5',
                    border: '1px solid #EAE4DC',
                    borderRadius: '14px',
                    padding: '18px 20px',
                    marginBottom: '24px'
                  }}
                >
                  <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#2C2621', marginBottom: '10px' }}>
                    Chia sẻ đánh giá của bạn về sản phẩm này
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onMouseEnter={() => setHoverRating(star)}
                          onMouseLeave={() => setHoverRating(0)}
                          onClick={() => setRatingInput(star)}
                          className="fc-star-picker-btn"
                          style={{ color: star <= activeStarDisplay ? '#B8894A' : '#D8CFC2' }}
                          aria-label={`Chọn ${star} sao`}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                    <span
                      style={{
                        fontSize: '12.5px',
                        fontWeight: 500,
                        color: '#735740',
                        backgroundColor: '#EFE8DE',
                        padding: '3px 10px',
                        borderRadius: '999px'
                      }}
                    >
                      {RATING_TEXT[activeStarDisplay]}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px', marginBottom: '12px' }}>
                    {QUICK_REVIEW_TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleAppendQuickTag(tag)}
                        className="fc-quick-chip"
                      >
                        + {tag}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={3}
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    placeholder="Viết cảm nhận chi tiết về chất liệu, độ hoàn thiện, màu sắc thực tế trong không gian của bạn..."
                    className="fc-input"
                    style={{ resize: 'vertical', lineHeight: 1.55, marginBottom: '12px', backgroundColor: '#FFFFFF' }}
                  />

                  {/* Khu vực chọn và xem trước ảnh thực tế */}
                  <div style={{ marginBottom: '14px' }}>
                    <input
                      ref={reviewFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleSelectReviewImage}
                      style={{ display: 'none' }}
                    />

                    {!reviewImagePreview ? (
                      <button
                        type="button"
                        onClick={() => reviewFileInputRef.current?.click()}
                        className="fc-photo-upload-btn"
                      >
                        <ImagePlus size={15} strokeWidth={1.6} />
                        <span>Thêm ảnh chụp thực tế (tối đa 5MB)</span>
                      </button>
                    ) : (
                      <div style={{ display: 'inline-flex', alignItems: 'flex-start', gap: '10px', position: 'relative' }}>
                        <img
                          src={reviewImagePreview}
                          alt="Ảnh xem trước đánh giá"
                          style={{
                            width: '88px',
                            height: '88px',
                            objectFit: 'cover',
                            borderRadius: '10px',
                            border: '1px solid #DFD7CC'
                          }}
                        />
                        <button
                          type="button"
                          onClick={handleClearReviewImage}
                          title="Xóa ảnh đã chọn"
                          style={{
                            position: 'absolute',
                            top: '-7px',
                            right: '-7px',
                            width: '22px',
                            height: '22px',
                            borderRadius: '50%',
                            backgroundColor: '#2C2621',
                            color: '#FAF8F5',
                            border: '1px solid #FAF8F5',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            padding: 0
                          }}
                        >
                          <X size={12} strokeWidth={2} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                    <span style={{ fontSize: '12px', color: '#8E847A' }}>
                      Nhận xét kèm hình ảnh thực tế giúp khách hàng khác dễ dàng tham khảo.
                    </span>
                    <button
                      type="submit"
                      disabled={submittingReview}
                      className="fc-style-cta"
                      style={{
                        backgroundColor: styleTheme.btnBg,
                        padding: '9px 18px',
                        fontSize: '13px'
                      }}
                    >
                      {submittingReview ? 'Đang gửi nhận xét...' : 'Gửi nhận xét'}
                    </button>
                  </div>
                </form>

                {/* Bộ lọc bình luận theo số sao */}
                {totalReviews > 0 && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
                    <button
                      type="button"
                      onClick={() => setReviewFilterStar('ALL')}
                      className={`fc-filter-chip ${reviewFilterStar === 'ALL' ? 'active' : ''}`}
                    >
                      Tất cả ({totalReviews})
                    </button>
                    {[5, 4, 3, 2, 1].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setReviewFilterStar(String(star))}
                        className={`fc-filter-chip ${String(reviewFilterStar) === String(star) ? 'active' : ''}`}
                      >
                        {star} sao ({starCounts[star] || 0})
                      </button>
                    ))}
                  </div>
                )}

                {/* Danh sách bình luận + ảnh thực tế + chuỗi phản hồi */}
                {filteredReviews.length === 0 ? (
                  <div
                    style={{
                      textAlign: 'center',
                      padding: '32px 16px',
                      backgroundColor: '#FAF8F5',
                      borderRadius: '12px',
                      border: '1px dashed #DFD7CC',
                      color: '#8E847A',
                      fontSize: '13.5px'
                    }}
                  >
                    {totalReviews === 0
                      ? 'Chưa có nhận xét nào cho thiết kế này. Hãy là người đầu tiên chia sẻ trải nghiệm của bạn.'
                      : `Chưa có nhận xét nào ở mức ${reviewFilterStar} sao.`}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {filteredReviews.map((rv, idx) => {
                      const revId = rv.id || idx;
                      const author = rv.user_name || 'Khách hàng';
                      const initial = author.trim().charAt(0).toUpperCase();
                      const starNum = Math.min(5, Math.max(1, Number(rv.rating || 5)));
                      const repliesList = Array.isArray(rv.replies) ? rv.replies : [];
                      const reviewPhoto = resolveMediaUrl(rv.image_url);

                      return (
                        <div key={revId} className="fc-review-card">
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', marginBottom: '8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div className="fc-review-avatar">{initial}</div>
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                  <span style={{ fontWeight: 600, fontSize: '13.5px', color: '#2C2621' }}>
                                    {author}
                                  </span>
                                  <span
                                    style={{
                                      fontSize: '11px',
                                      color: '#4A6344',
                                      backgroundColor: '#EEF2EC',
                                      border: '1px solid #D5E0D2',
                                      padding: '1px 8px',
                                      borderRadius: '999px',
                                      fontWeight: 500
                                    }}
                                  >
                                    Khách hàng đã trải nghiệm
                                  </span>
                                </div>
                                <div style={{ color: '#B8894A', fontSize: '12.5px', letterSpacing: '1px', marginTop: '2px' }}>
                                  {'★'.repeat(starNum)}
                                  <span style={{ color: '#DDD5C8' }}>{'★'.repeat(5 - starNum)}</span>
                                </div>
                              </div>
                            </div>

                            <span style={{ fontSize: '12px', color: '#9A9086', whiteSpace: 'nowrap' }}>
                              {rv.created_at || 'Gần đây'}
                            </span>
                          </div>

                          <p style={{ margin: '0 0 0 46px', fontSize: '13.5px', color: '#4E463F', lineHeight: 1.6 }}>
                            {rv.comment}
                          </p>

                          {/* Hiển thị ảnh chụp thực tế của khách hàng (bấm để phóng to) */}
                          {reviewPhoto && (
                            <div style={{ margin: '10px 0 0 46px' }}>
                              <img
                                src={reviewPhoto}
                                alt={`Ảnh thực tế từ ${author}`}
                                onClick={() => setLightboxImageUrl(reviewPhoto)}
                                className="fc-review-photo-thumb"
                              />
                            </div>
                          )}

                          {/* Chuỗi phản hồi qua lại giữa CSKH và khách hàng */}
                          {repliesList.length > 0 && (
                            <div style={{ margin: '10px 0 0 46px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              {repliesList.map((rep) => {
                                const isStaff = String(rep.sender_role || '').toUpperCase() !== 'CUSTOMER';
                                return (
                                  <div
                                    key={rep.id}
                                    style={{
                                      padding: '10px 14px',
                                      backgroundColor: isStaff ? '#F3EFEA' : '#FFFFFF',
                                      borderLeft: `2.5px solid ${isStaff ? '#8C6D53' : '#C9BEB0'}`,
                                      borderRadius: '8px',
                                      fontSize: '12.5px',
                                      color: '#5C534B'
                                    }}
                                  >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginBottom: '3px' }}>
                                      <strong style={{ color: '#2C2621' }}>
                                        {isStaff ? `Phản hồi từ ${rep.sender_name || 'Furniture AI Store'}` : rep.sender_name || 'Khách hàng'}
                                      </strong>
                                      {rep.created_at && (
                                        <span style={{ fontSize: '11px', color: '#9A9086' }}>{rep.created_at}</span>
                                      )}
                                    </div>
                                    <div style={{ lineHeight: 1.55 }}>{rep.message}</div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Nút & ô nhập phản hồi tiếp nối */}
                          {rv.id && (
                            <div style={{ margin: '8px 0 0 46px' }}>
                              {replyingReviewId === rv.id ? (
                                <div style={{ display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
                                  <input
                                    type="text"
                                    value={replyTextMap[rv.id] || ''}
                                    onChange={(e) =>
                                      setReplyTextMap((prev) => ({ ...prev, [rv.id]: e.target.value }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleSendReviewReply(rv.id);
                                      }
                                    }}
                                    placeholder="Nhập phản hồi của bạn..."
                                    className="fc-input"
                                    style={{ flex: 1, minWidth: '200px', backgroundColor: '#FFFFFF', padding: '7px 11px' }}
                                  />
                                  <button
                                    type="button"
                                    disabled={sendingReplyId === rv.id}
                                    onClick={() => handleSendReviewReply(rv.id)}
                                    className="fc-style-cta"
                                    style={{ backgroundColor: styleTheme.btnBg, padding: '7px 14px', fontSize: '12px' }}
                                  >
                                    {sendingReplyId === rv.id ? 'Đang gửi...' : 'Gửi'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setReplyingReviewId(null)}
                                    className="fc-btn-secondary"
                                    style={{ padding: '7px 12px', fontSize: '12px' }}
                                  >
                                    Hủy
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setReplyingReviewId(rv.id)}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    padding: '2px 0',
                                    fontSize: '12px',
                                    color: '#8C6D53',
                                    fontWeight: 500,
                                    cursor: 'pointer'
                                  }}
                                >
                                  Phản hồi nhận xét này
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* DANH SÁCH SẢN PHẨM TƯƠNG TỰ & PHỐI ĐỒNG ĐIỆU */}
              {similarProducts.length > 0 && (
                <section className="fc-similar-section">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 500, color: '#8C6D53', marginBottom: '3px' }}>
                        Gợi ý khám phá thêm
                      </div>
                      <h2 style={{ margin: 0, fontSize: '19px', fontWeight: 600, color: '#2C2621' }}>
                        Sản phẩm tương tự và đồng điệu phong cách
                      </h2>
                    </div>

                    <Link to="/" className="fc-btn-secondary" style={{ padding: '8px 14px', fontSize: '12.5px' }}>
                      Xem toàn bộ bộ sưu tập
                    </Link>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '20px' }}>
                    {similarProducts.map((sp) => {
                      const simTheme = getStyleTheme(sp.style_tag);
                      const simCatText =
                        CATEGORY_LABELS[String(sp.category || '').toUpperCase()] || sp.category || 'Nội thất';
                      const simImg = getProductImage(sp);

                      return (
                        <div
                          key={sp.id}
                          className="fc-sim-card"
                          style={{
                            backgroundColor: simTheme.cardBg,
                            borderColor: simTheme.cardBorder
                          }}
                        >
                          <div>
                            <div className="fc-sim-img-wrap">
                              <img src={simImg} alt={sp.name} className="fc-sim-img" />
                              {sp.style_tag && (
                                <span
                                  style={{
                                    position: 'absolute',
                                    top: '10px',
                                    left: '10px',
                                    backgroundColor: simTheme.badgeBg,
                                    color: simTheme.badgeText,
                                    border: `1px solid ${simTheme.cardBorder}`,
                                    fontSize: '11px',
                                    fontWeight: 600,
                                    padding: '3px 10px',
                                    borderRadius: '999px'
                                  }}
                                >
                                  {simTheme.label}
                                </span>
                              )}
                            </div>

                            <div style={{ padding: '14px 16px 8px' }}>
                              <div style={{ fontSize: '11.5px', color: '#6E655D', marginBottom: '4px' }}>
                                {simCatText} · {sp.match_label || 'Thiết kế đồng điệu'}
                              </div>
                              <h3 style={{ color: '#2C2621', fontSize: '14.5px', fontWeight: 600, margin: '0 0 8px', lineHeight: 1.4 }}>
                                {sp.name}
                              </h3>
                              <div style={{ color: simTheme.priceColor, fontWeight: 600, fontSize: '15px' }}>
                                {formatVND(sp.price)}
                              </div>
                            </div>
                          </div>

                          <div style={{ padding: '10px 16px 16px', display: 'flex', gap: '8px' }}>
                            <Link
                              to={`/products/${sp.id}`}
                              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                              className="fc-style-cta"
                              style={{
                                flex: 1,
                                padding: '8px 12px',
                                fontSize: '12.5px',
                                backgroundColor: simTheme.btnBg
                              }}
                            >
                              Xem thiết kế
                            </Link>

                            <button
                              type="button"
                              onClick={async () => {
                                const added = await addToCart({ ...sp, image_url: simImg }, 1);
                                if (added) showToast(`Đã thêm "${sp.name}" vào giỏ hàng`);
                              }}
                              className="fc-btn-secondary"
                              style={{ padding: '8px 11px', fontSize: '12px' }}
                            >
                              Thêm giỏ
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          ) : null}
        </div>
      </main>

      {/* THÔNG TIN CỬA HÀNG Ở CUỐI TRANG */}
      <footer className="fc-footer">
        <div className="fc-footer-inner">
          <div>
            <h3 className="fc-footer-title">Furniture AI Store</h3>
            <p className="fc-footer-text">
              Không gian nội thất tinh giản ứng dụng công nghệ nhận diện thẩm mỹ AI, giúp bạn kiến tạo tổ ấm hài hòa và chuẩn gu.
            </p>
          </div>

          <div>
            <h4 className="fc-footer-title">Showroom &amp; liên hệ</h4>
            <p className="fc-footer-text">Địa chỉ: 54 Trần Văn Ơn, P. Hòa Khánh Bắc, Q. Liên Chiểu, TP. Đà Nẵng</p>
            <p className="fc-footer-text">Điện thoại tư vấn: 0905 686 868</p>
            <p className="fc-footer-text">Email: cskh@furnitureaistore.vn</p>
          </div>

          <div>
            <h4 className="fc-footer-title">Giờ mở cửa &amp; dịch vụ</h4>
            <p className="fc-footer-text">Thứ 2 – Chủ nhật: 08:00 – 21:00</p>
            <p className="fc-footer-text">Bảo hành chính hãng 12 tháng tận nơi</p>
            <p className="fc-footer-text">Giao hàng toàn quốc · Kiểm tra trước khi nhận</p>
          </div>
        </div>

        <div
          style={{
            maxWidth: '1140px',
            margin: '24px auto 0',
            paddingTop: '16px',
            borderTop: '1px solid #E2D9CC',
            fontSize: '12px',
            color: '#8E847A',
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px'
          }}
        >
          <span>© 2026 Furniture AI Store. Bản quyền được bảo lưu.</span>
          <span>Thiết kế &amp; trải nghiệm nội thất thông minh tại Đà Nẵng</span>
        </div>
      </footer>

      {/* LIGHTBOX PHÓNG TO ẢNH ĐÁNH GIÁ */}
      {lightboxImageUrl && (
        <div
          className="fc-lightbox-backdrop"
          onClick={() => setLightboxImageUrl(null)}
          role="dialog"
          aria-modal="true"
        >
          <div style={{ position: 'relative', maxWidth: '88vw', maxHeight: '88vh' }} onClick={(e) => e.stopPropagation()}>
            <img
              src={lightboxImageUrl}
              alt="Ảnh đánh giá thực tế"
              style={{
                maxWidth: '88vw',
                maxHeight: '84vh',
                borderRadius: '14px',
                border: '2px solid #FAF8F5',
                display: 'block'
              }}
            />
            <button
              type="button"
              onClick={() => setLightboxImageUrl(null)}
              style={{
                position: 'absolute',
                top: '-14px',
                right: '-14px',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                backgroundColor: '#2C2621',
                color: '#FAF8F5',
                border: '1.5px solid #FAF8F5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
              aria-label="Đóng xem ảnh"
            >
              <X size={16} strokeWidth={2} />
            </button>
          </div>
        </div>
      )}

      {/* THÔNG BÁO TOAST */}
      {toastMessage && (
        <div className="fc-toast" role="status">
          {toastMessage}
        </div>
      )}
    </div>
  );
}