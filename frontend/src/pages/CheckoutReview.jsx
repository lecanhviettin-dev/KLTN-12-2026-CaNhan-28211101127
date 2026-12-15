import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useCart } from '../context/CartContext';
import { ArrowLeft } from 'lucide-react';

const API_BASE = 'http://localhost:8005/api/v1';
const BACKEND_ORIGIN = 'http://localhost:8005';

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

const normalizeAdminCompare = (str = '') =>
  String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\b(tinh|thanh pho|tp\.?|quan|q\.?|huyen|h\.?|thi xa|tx\.?|phuong|p\.?|xa|x\.?|thi tran|tt\.?)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Chuẩn hóa địa chỉ 2 cấp sau sáp nhập: Số nhà/đường, Phường/Xã, Tỉnh/Thành phố (bỏ cấp Quận/Huyện)
const buildTwoTierShippingAddress = ({
  shipping_address,
  ward_name,
  district_name,
  province_name
}) => {
  const raw = String(shipping_address || '').trim();
  const rawParts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  const normDistrict = normalizeAdminCompare(district_name);
  const normWard = normalizeAdminCompare(ward_name);
  const normProvince = normalizeAdminCompare(province_name);

  // Giữ phần số nhà/tên đường, loại bỏ các phần trùng phường/quận/tỉnh cũ
  const streetParts = rawParts.filter((part, idx) => {
    if (idx === 0) return true;
    const normPart = normalizeAdminCompare(part);
    if (!normPart) return false;
    if (normDistrict && (normPart === normDistrict || /^quan\s|^huyen\s|^thi xa\s/i.test(part))) {
      return false;
    }
    if (normWard && normPart === normWard) return false;
    if (normProvince && normPart === normProvince) return false;
    return true;
  });

  const streetLine = streetParts.join(', ');
  const candidates = [streetLine, ward_name, province_name].filter(Boolean);
  const result = [];

  for (const part of candidates) {
    const cleanPart = String(part).trim();
    if (!cleanPart) continue;
    const normPart = normalizeAdminCompare(cleanPart);
    const alreadyIncluded = result.some((existing) => {
      const normExisting = normalizeAdminCompare(existing);
      return normPart && normExisting && (normExisting === normPart || normExisting.includes(normPart));
    });
    if (!alreadyIncluded) {
      result.push(cleanPart);
    }
  }

  return result.length > 0 ? result.join(', ') : raw;
};

export default function CheckoutReview() {
  const location = useLocation();
  const navigate = useNavigate();
  const { clearCart } = useCart();
  const checkoutData = location.state;

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [agreed, setAgreed] = useState(true);

  const formatVND = (val) => new Intl.NumberFormat('vi-VN').format(Math.round(val || 0)) + ' VNĐ';

  if (!checkoutData || !checkoutData.items || checkoutData.items.length === 0) {
    return (
      <div className="fc-checkout-page">
        <style>{`
          .fc-checkout-page {
            min-height: 100vh;
            background-color: #FAF8F5;
            color: #2C2621;
            font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
            padding: 40px 24px;
            position: relative;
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
          @keyframes fcFadeSlideUp {
            from { opacity: 0; transform: translateY(10px); }
            to { opacity: 1; transform: translateY(0); }
          }
          .fc-empty-card {
            position: relative;
            z-index: 1;
            max-width: 520px;
            margin: 56px auto;
            padding: 44px 32px;
            background-color: #FFFFFF;
            border: 1px solid #EAE4DC;
            border-radius: 20px;
            text-align: center;
            box-shadow: 0 10px 30px rgba(44, 38, 33, 0.03);
            animation: fcFadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
          }
          .fc-btn-primary {
            background-color: #2C2621;
            color: #FAF8F5;
            border: 1px solid #2C2621;
            padding: 12px 22px;
            border-radius: 10px;
            font-weight: 500;
            font-size: 14px;
            cursor: pointer;
            transition: background-color 0.25s ease, transform 0.18s ease;
          }
          .fc-btn-primary:hover {
            background-color: #433A33;
          }
        `}</style>

        <div className="fc-watermark-bg" aria-hidden="true">
          <svg
            width="620"
            height="620"
            viewBox="0 0 400 400"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            style={{ opacity: 0.036 }}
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
            <path
              d="M135 232C135 212 155 202 200 202C245 202 265 212 265 232V268H135V232Z"
              stroke="#2C2621"
              strokeWidth="2.6"
            />
            <rect x="124" y="268" width="152" height="22" rx="11" stroke="#8C6D53" strokeWidth="2.4" />
            <line x1="65" y1="335" x2="335" y2="335" stroke="#2C2621" strokeWidth="2.4" />
          </svg>
        </div>

        <div className="fc-empty-card">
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
            Xác nhận thanh toán
          </div>
          <h2
            style={{
              fontFamily: "'Be Vietnam Pro', 'Segoe UI', sans-serif",
              fontSize: '28px',
              fontWeight: 600,
              color: '#2C2621',
              margin: '0 0 10px'
            }}
          >
            Chưa có thông tin đơn hàng
          </h2>
          <p style={{ color: '#6E655D', fontSize: '14px', lineHeight: 1.6, marginBottom: '24px' }}>
            Vui lòng lựa chọn sản phẩm hoặc truy cập giỏ hàng để nhập địa chỉ nhận hàng trước khi tiến hành thanh toán.
          </p>
          <button onClick={() => navigate('/')} className="fc-btn-primary">
            Quay về trang chủ
          </button>
        </div>
      </div>
    );
  }

  const {
    customer_name,
    phone_number,
    customer_email,
    shipping_address,
    province_name,
    ward_name,
    district_name,
    to_district_id,
    to_ward_code,
    items,
    subtotal,
    shipping_fee,
    total_amount,
    note,
    clearCartAfterOrder = false
  } = checkoutData;

  // Địa chỉ hiển thị cho người dùng theo đơn vị hành chính 2 cấp sau sáp nhập
  const displayShippingAddress = buildTwoTierShippingAddress({
    shipping_address,
    ward_name,
    district_name,
    province_name
  });

  // Khu vực hành chính 2 cấp: Phường/Xã · Tỉnh/Thành phố
  const twoTierRegionSummary = [ward_name, province_name].filter(Boolean).join(' · ');

  const getRecipientEmail = () => {
    if (customer_email && String(customer_email).trim()) {
      return String(customer_email).trim();
    }
    try {
      const userStr = localStorage.getItem('user_info');
      if (userStr) {
        const u = JSON.parse(userStr);
        return (u.email || u.user_email || '').trim();
      }
    } catch (_) {
      // ignore
    }
    return '';
  };

  const handleConfirmAndPayVNPAY = async () => {
    if (!agreed) {
      setErrorMsg('Vui lòng tích xác nhận thông tin đơn hàng trước khi chuyển sang cổng VNPAY.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');

    try {
      const token = localStorage.getItem('access_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const resolvedEmail = getRecipientEmail();

      const payload = {
        customer_name,
        phone_number,
        customer_email: resolvedEmail || undefined,
        shipping_address: displayShippingAddress,
        province_name: province_name || '',
        ward_name: ward_name || '',
        // Giữ nguyên mã định tuyến ngầm của GHN để tính phí và tạo vận đơn chính xác
        to_district_id,
        to_ward_code,
        shipping_fee: Number(shipping_fee || 0),
        amount: Number(total_amount || 0),
        total_amount: Number(total_amount || 0),
        payment_method: 'VNPAY',
        note: note || '',
        items: items.map((it) => ({
          product_id: it.product_id || it.id,
          name: it.name,
          quantity: Number(it.quantity || 1),
          price: Number(it.price || 0),
          weight: Number(it.weight || 3000)
        }))
      };

      const res = await axios.post(`${API_BASE}/payments/create-vnpay-url`, payload, {
        headers
      });

      const paymentUrl =
        typeof res.data === 'string'
          ? res.data
          : res.data?.payment_url ||
            res.data?.vnpay_url ||
            res.data?.paymentUrl ||
            res.data?.url ||
            res.data?.data?.payment_url ||
            res.data?.data;

      if (clearCartAfterOrder && typeof clearCart === 'function') {
        clearCart();
      }

      if (typeof paymentUrl === 'string' && paymentUrl.startsWith('http')) {
        window.location.href = paymentUrl;
      } else {
        setErrorMsg('Không nhận được đường dẫn hợp lệ từ cổng VNPAY. Vui lòng thử lại.');
      }
    } catch (err) {
      console.error('Lỗi khởi tạo VNPAY:', err);
      const detail = err.response?.data?.detail;
      if (Array.isArray(detail)) {
        const msg = detail.map((d) => `${d.loc?.slice(-1)[0] || 'field'}: ${d.msg}`).join(' | ');
        setErrorMsg(`Dữ liệu chưa khớp Backend: ${msg}`);
      } else if (typeof detail === 'string') {
        setErrorMsg(detail);
      } else {
        setErrorMsg(err.message || 'Có lỗi xảy ra khi khởi tạo giao dịch VNPAY. Vui lòng thử lại.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fc-checkout-page">
      <style>{`
        .fc-checkout-page {
          min-height: 100vh;
          background-color: #FAF8F5;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          padding: 28px 24px 72px;
          position: relative;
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

        .fc-checkout-container {
          position: relative;
          z-index: 1;
          max-width: 1120px;
          margin: 0 auto;
        }

        @keyframes fcFadeSlideUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .fc-animate-in {
          animation: fcFadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-back-btn {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          background: none;
          border: none;
          color: #6E655D;
          cursor: pointer;
          padding: 0;
          font-size: 13.5px;
          font-weight: 500;
          margin-bottom: 10px;
          transition: color 0.2s ease, transform 0.2s ease;
        }

        .fc-back-btn:hover {
          color: #2C2621;
          transform: translateX(-2px);
        }

        .fc-header-card {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 18px;
          padding: 24px 28px;
          margin-bottom: 26px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 18px;
          box-shadow: 0 8px 24px rgba(44, 38, 33, 0.025);
        }

        .fc-page-title {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 29px;
          font-weight: 600;
          color: #2C2621;
          margin: 0;
          line-height: 1.25;
        }

        .fc-stepper {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          font-weight: 600;
          flex-wrap: wrap;
        }

        .fc-step-done {
          padding: 6px 13px;
          border-radius: 999px;
          background-color: #EEF2EC;
          color: #4A6344;
          border: 1px solid #D5E0D2;
        }

        .fc-step-active {
          padding: 6px 13px;
          border-radius: 999px;
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #2C2621;
        }

        .fc-step-next {
          padding: 6px 13px;
          border-radius: 999px;
          background-color: #F3EFEA;
          color: #9A9086;
          border: 1px solid #E6DFD5;
        }

        .fc-main-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
          gap: 26px;
          align-items: start;
        }

        .fc-card {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 18px;
          padding: 24px;
          box-shadow: 0 8px 24px rgba(44, 38, 33, 0.025);
        }

        .fc-card-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 1px solid #EAE4DC;
          padding-bottom: 13px;
          margin-bottom: 16px;
        }

        .fc-kicker {
          font-size: 11.5px;
          font-weight: 600;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #8C6D53;
          margin: 0;
        }

        .fc-info-tile {
          background-color: #FAF8F5;
          padding: 13px 15px;
          border-radius: 11px;
          border: 1px solid #EAE4DC;
        }

        .fc-info-label {
          font-size: 11.5px;
          color: #9A9086;
          margin-bottom: 4px;
        }

        .fc-info-value {
          font-size: 14.5px;
          font-weight: 600;
          color: #2C2621;
          line-height: 1.45;
        }

        .fc-item-thumb {
          width: 64px;
          height: 64px;
          object-fit: cover;
          border-radius: 10px;
          border: 1px solid #EAE4DC;
          background-color: #F3EFEA;
          flex-shrink: 0;
        }

        .fc-summary-panel {
          background-color: #F6F2EC;
          border: 1px solid #E6DFD5;
          border-radius: 12px;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 11px;
          font-size: 13.5px;
        }

        .fc-agree-box {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          background-color: #FAF8F5;
          border: 1px solid #E2DBD0;
          padding: 13px 14px;
          border-radius: 11px;
          margin-top: 18px;
          font-size: 12.5px;
          color: #5C534B;
          cursor: pointer;
          line-height: 1.5;
          transition: border-color 0.2s ease;
        }

        .fc-agree-box:hover {
          border-color: #C9BEB0;
        }

        .fc-error-box {
          margin-top: 14px;
          padding: 11px 14px;
          background-color: #F8ECEA;
          border: 1px solid #EAD1CD;
          color: #9E473B;
          border-radius: 10px;
          font-size: 12.5px;
          line-height: 1.5;
        }

        .fc-btn-primary {
          width: 100%;
          padding: 14px 20px;
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #2C2621;
          border-radius: 10px;
          font-size: 14.5px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 0.25s ease, transform 0.18s ease, box-shadow 0.25s ease;
        }

        .fc-btn-primary:hover:not(:disabled) {
          background-color: #433A33;
          box-shadow: 0 8px 20px rgba(44, 38, 33, 0.14);
        }

        .fc-btn-primary:active:not(:disabled) {
          transform: scale(0.985);
        }

        .fc-btn-primary:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .fc-btn-secondary {
          width: 100%;
          padding: 11px 18px;
          background-color: #FFFFFF;
          color: #2C2621;
          border: 1px solid #DFD7CC;
          border-radius: 10px;
          font-size: 13.5px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 0.22s ease, border-color 0.22s ease;
        }

        .fc-btn-secondary:hover:not(:disabled) {
          background-color: #F3EFEA;
          border-color: #C9BEB0;
        }

        .fc-btn-secondary:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }
      `}</style>

      {/* Thủy ấn kiến trúc nội thất tinh giản ở nền */}
      <div className="fc-watermark-bg" aria-hidden="true">
        <svg
          width="660"
          height="660"
          viewBox="0 0 400 400"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ opacity: 0.036 }}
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

      <div className="fc-checkout-container fc-animate-in">
        {/* Thanh tiêu đề & Tiến trình */}
        <div className="fc-header-card">
          <div>
            <button onClick={() => navigate(-1)} className="fc-back-btn">
              <ArrowLeft size={15} strokeWidth={1.7} />
              <span>Quay lại chỉnh sửa thông tin</span>
            </button>
            <h1 className="fc-page-title">Kiểm Tra &amp; Xác Nhận Đơn Hàng</h1>
            <p style={{ margin: '6px 0 0', fontSize: '13.5px', color: '#6E655D' }}>
              Vui lòng rà soát thông tin người nhận, địa chỉ giao hàng và tổng giá trị đơn hàng trước khi thanh toán.
            </p>
          </div>

          <div className="fc-stepper">
            <span className="fc-step-done">1. Nhập thông tin</span>
            <span style={{ color: '#9A9086' }}>→</span>
            <span className="fc-step-active">2. Xác nhận đơn</span>
            <span style={{ color: '#9A9086' }}>→</span>
            <span className="fc-step-next">3. Cổng VNPAY</span>
          </div>
        </div>

        <div className="fc-main-grid">
          {/* CỘT TRÁI: THÔNG TIN GIAO NHẬN & SẢN PHẨM */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
            {/* Thông tin giao nhận GHN */}
            <div className="fc-card">
              <div className="fc-card-header">
                <h2 className="fc-kicker">Thông Tin Giao Nhận &amp; Vận Chuyển</h2>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '4px 10px',
                    borderRadius: '999px',
                    backgroundColor: '#EFE8DE',
                    color: '#735740'
                  }}
                >
                  GHN Express
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                <div className="fc-info-tile">
                  <div className="fc-info-label">Tên người nhận</div>
                  <div className="fc-info-value">{customer_name}</div>
                </div>
                <div className="fc-info-tile">
                  <div className="fc-info-label">Số điện thoại liên hệ</div>
                  <div className="fc-info-value" style={{ color: '#735740' }}>{phone_number}</div>
                </div>
              </div>

              <div className="fc-info-tile" style={{ marginBottom: '12px' }}>
                <div className="fc-info-label">Địa chỉ giao hàng chi tiết</div>
                <div className="fc-info-value">{displayShippingAddress}</div>
                {twoTierRegionSummary && (
                  <div style={{ fontSize: '12px', color: '#6E655D', marginTop: '6px' }}>
                    Đơn vị hành chính (2 cấp):{' '}
                    <span style={{ color: '#735740', fontWeight: 500 }}>
                      {twoTierRegionSummary}
                    </span>
                  </div>
                )}
              </div>

              {note && String(note).trim() && (
                <div className="fc-info-tile" style={{ marginBottom: '12px' }}>
                  <div className="fc-info-label">Ghi chú giao hàng</div>
                  <div style={{ fontSize: '13.5px', color: '#4E463F', lineHeight: 1.5 }}>{note}</div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '12.5px' }}>
                <div className="fc-info-tile">
                  <div className="fc-info-label">Kho xuất hàng</div>
                  <div style={{ color: '#5C534B', lineHeight: 1.45 }}>
                    54 Trần Văn Ơn, P. Hòa Khánh, TP. Đà Nẵng
                  </div>
                </div>
                <div className="fc-info-tile">
                  <div className="fc-info-label">Chính sách giao &amp; Thu hộ</div>
                  <div style={{ color: '#4A6344', fontWeight: 600, lineHeight: 1.45 }}>
                    Đồng kiểm khi nhận · Thu hộ COD: 0 VNĐ
                  </div>
                </div>
              </div>
            </div>

            {/* Danh sách sản phẩm */}
            <div className="fc-card">
              <div className="fc-card-header">
                <h2 className="fc-kicker">Sản Phẩm Đặt Mua ({items.length} mặt hàng)</h2>
              </div>

              {items.map((item, idx) => {
                const qty = Number(item.quantity || 1);
                const price = Number(item.price || 0);
                const itemImg = resolveMediaUrl(item.image_url);

                return (
                  <div
                    key={item.product_id || item.id || idx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '14px',
                      padding: '13px 0',
                      borderBottom: idx < items.length - 1 ? '1px solid #EAE4DC' : 'none'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '13px' }}>
                      {itemImg ? (
                        <img
                          src={itemImg}
                          alt={item.name}
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = 'https://via.placeholder.com/120x120/F3EFEA/8C6D53?text=Noi+That';
                          }}
                          className="fc-item-thumb"
                        />
                      ) : (
                        <div
                          className="fc-item-thumb"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '11px',
                            color: '#9A9086'
                          }}
                        >
                          Nội thất
                        </div>
                      )}
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '14px', color: '#2C2621' }}>
                          {item.name}
                        </div>
                        <div style={{ fontSize: '12.5px', color: '#6E655D', marginTop: '4px' }}>
                          {formatVND(price)} × <strong style={{ color: '#2C2621' }}>{qty}</strong>
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#4A6344', marginTop: '3px' }}>
                          Bảo hành chính hãng 12 tháng
                        </div>
                      </div>
                    </div>
                    <div style={{ fontWeight: 600, color: '#735740', fontSize: '14px', whiteSpace: 'nowrap' }}>
                      {formatVND(price * qty)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* CỘT PHẢI: TỔNG KẾT THANH TOÁN VNPAY */}
          <div className="fc-card">
            <div className="fc-card-header">
              <h2 className="fc-kicker">Chi Tiết Thanh Toán VNPAY</h2>
            </div>

            <div className="fc-summary-panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#6E655D' }}>
                <span>Tạm tính tiền hàng</span>
                <span style={{ color: '#2C2621', fontWeight: 500 }}>{formatVND(subtotal)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#6E655D' }}>
                <span>Cước vận chuyển GHN</span>
                <span style={{ color: '#8C6D53', fontWeight: 500 }}>{formatVND(shipping_fee)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#9A9086', fontSize: '12.5px' }}>
                <span>Tiền thu hộ khi giao (COD)</span>
                <span>0 VNĐ (Đã thanh toán trước)</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#9A9086', fontSize: '12.5px' }}>
                <span>Phương thức thanh toán</span>
                <span style={{ color: '#2C2621', fontWeight: 500 }}>VNPAY QR / Thẻ nội địa / Quốc tế</span>
              </div>

              <div
                style={{
                  borderTop: '1px solid #DFD7CC',
                  paddingTop: '13px',
                  marginTop: '4px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center'
                }}
              >
                <span style={{ fontWeight: 600, fontSize: '15px', color: '#2C2621' }}>Tổng thanh toán</span>
                <span style={{ fontSize: '21px', fontWeight: 600, color: '#735740' }}>
                  {formatVND(total_amount)}
                </span>
              </div>
            </div>

            <label className="fc-agree-box">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                style={{ marginTop: '3px', accentColor: '#8C6D53' }}
              />
              <span>
                Tôi xác nhận thông tin người nhận, địa chỉ giao hàng và tổng số tiền thanh toán trên là hoàn toàn chính xác.
              </span>
            </label>

            {errorMsg && <div className="fc-error-box">{errorMsg}</div>}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '20px' }}>
              <button
                onClick={handleConfirmAndPayVNPAY}
                disabled={submitting}
                className="fc-btn-primary"
              >
                {submitting ? 'Đang chuyển sang cổng VNPAY...' : 'Xác nhận & Thanh toán VNPAY'}
              </button>

              <button
                type="button"
                onClick={() => navigate(-1)}
                disabled={submitting}
                className="fc-btn-secondary"
              >
                Chỉnh sửa lại thông tin
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}