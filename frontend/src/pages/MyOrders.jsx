import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { ChevronDown, ChevronUp, RefreshCw, Star } from 'lucide-react';

const STATUS_CONFIG = {
  PENDING: {
    label: 'Chờ thanh toán',
    color: '#8C6239',
    bg: '#FBF5EC',
    border: '#EAD7BE',
    step: 1
  },
  PAID: {
    label: 'Đã thanh toán · Đang đóng gói',
    color: '#3B6478',
    bg: '#EEF4F7',
    border: '#CEDEE6',
    step: 2
  },
  SHIPPING: {
    label: 'Đang vận chuyển',
    color: '#735740',
    bg: '#EFE8DE',
    border: '#DFD2C0',
    step: 3
  },
  DELIVERED: {
    label: 'Giao hàng thành công',
    color: '#4A6344',
    bg: '#EEF2EC',
    border: '#D5E0D2',
    step: 4
  },
  CANCELLED: {
    label: 'Đã hủy',
    color: '#9E473B',
    bg: '#F8ECEA',
    border: '#EAD1CD',
    step: 0
  }
};

const GHN_SUB_LABELS = {
  ready_to_pick: 'GHN đã tiếp nhận, chờ tài xế lấy hàng',
  picking: 'Tài xế GHN đang trên đường đến kho lấy hàng',
  picked: 'GHN đã lấy hàng & xuất kho',
  delivering: 'Shipper GHN đang trên đường giao đến bạn',
  delivered: 'GHN đã giao hàng thành công',
  delivery_fail: 'GHN giao chưa thành công · Sẽ giao lại',
  cancel: 'Vận đơn GHN đã hủy',
  returned: 'Đơn hàng đã hoàn trả về kho'
};

const TRACKING_STEPS = [
  { step: 1, title: 'Đặt hàng', desc: 'Tiếp nhận đơn' },
  { step: 2, title: 'Chuẩn bị hàng', desc: 'Đóng gói tại kho' },
  { step: 3, title: 'Đang vận chuyển', desc: 'Giao tới địa chỉ nhận' },
  { step: 4, title: 'Đã giao hàng', desc: 'Hoàn tất bàn giao' }
];

export default function MyOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [expandedOrderIds, setExpandedOrderIds] = useState({});

  const [toastMessage, setToastMessage] = useState(null);
  const toastTimerRef = useRef(null);
  const isFetchingRef = useRef(false);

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

  const getImageUrl = (url) => {
    if (!url) return 'https://via.placeholder.com/120/F3EFEA/8C6D53?text=Furniture';
    if (url.startsWith('http') || url.startsWith('data:')) return url;
    return `http://localhost:8005${url.startsWith('/') ? '' : '/'}${url}`;
  };

  const formatVND = (val) => new Intl.NumberFormat('vi-VN').format(Math.round(val || 0)) + ' VNĐ';

  const fetchOrders = async (silent = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    if (!silent) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }

    try {
      const userStr = localStorage.getItem('user_info');
      let query = '';
      if (userStr) {
        try {
          const u = JSON.parse(userStr);
          const params = new URLSearchParams();
          if (u.full_name) params.append('customer_name', u.full_name);
          if (u.phone || u.phone_number) params.append('phone_number', u.phone || u.phone_number);
          const qs = params.toString();
          if (qs) query = `?${qs}`;
        } catch (_) {
          // Bỏ qua nếu user_info trong localStorage không hợp lệ
        }
      }

      const res = await axiosClient.get(`/orders/my-orders${query}`);
      if (res.data?.success) {
        setOrders(Array.isArray(res.data.data) ? res.data.data : []);
      }
    } catch (err) {
      console.error('Lỗi tải đơn hàng:', err);
    } finally {
      isFetchingRef.current = false;
      if (!silent) setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOrders(false);
    const timer = setInterval(() => {
      if (!document.hidden) {
        fetchOrders(true);
      }
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  const toggleTrackingDetail = (orderId) => {
    setExpandedOrderIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId]
    }));
  };

  const handleCancelOrder = async (orderId) => {
    if (!window.confirm('Bạn có chắc chắn muốn hủy đơn hàng này không?')) return;
    try {
      const res = await axiosClient.put(`/orders/${orderId}/cancel`);
      if (res.data?.success) {
        showToast(res.data.message || 'Đã hủy đơn hàng thành công');
        fetchOrders(false);
      }
    } catch (err) {
      showToast('Lỗi hủy đơn: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleConfirmDelivered = async (orderId) => {
    if (!window.confirm('Xác nhận bạn đã nhận được đầy đủ sản phẩm nguyên vẹn?')) return;
    try {
      const res = await axiosClient.put(`/orders/${orderId}/confirm-delivered`);
      if (res.data?.success) {
        showToast(res.data.message || 'Đã xác nhận nhận hàng thành công');
        fetchOrders(false);
      }
    } catch (err) {
      showToast('Lỗi xác nhận nhận hàng: ' + (err.response?.data?.detail || err.message));
    }
  };

  const filteredOrders = orders.filter((o) => {
    if (activeFilter === 'ALL') return true;
    return o.status === activeFilter;
  });

  const countByStatus = (st) => orders.filter((o) => o.status === st).length;

  return (
    <div className="fc-orders-page">
      <style>{`
        .fc-orders-page {
          min-height: 100vh;
          background-color: #FAF8F5;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          padding: 32px 24px 72px;
        }

        .fc-orders-container {
          max-width: 1080px;
          margin: 0 auto;
        }

        @keyframes fcFadeSlideUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes fcShimmer {
          0% { background-position: -450px 0; }
          100% { background-position: 450px 0; }
        }

        @keyframes fcSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        @keyframes fcToastIn {
          from { opacity: 0; transform: translateY(14px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        .fc-animate-in {
          animation: fcFadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-spin {
          animation: fcSpin 0.9s linear infinite;
        }

        .fc-page-title {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 31px;
          font-weight: 600;
          color: #2C2621;
          margin: 4px 0 6px;
          line-height: 1.25;
        }

        /* Tabs */
        .fc-tabs-bar {
          display: flex;
          gap: 8px;
          margin-bottom: 26px;
          overflow-x: auto;
          padding-bottom: 4px;
        }

        .fc-tab-btn {
          padding: 9px 16px;
          border-radius: 999px;
          border: 1px solid #E2DBD0;
          background-color: #FFFFFF;
          color: #6E655D;
          font-weight: 500;
          font-size: 13px;
          cursor: pointer;
          white-space: nowrap;
          transition: all 0.22s ease;
        }

        .fc-tab-btn:hover {
          background-color: #F3EFEA;
          color: #2C2621;
        }

        .fc-tab-btn.active {
          background-color: #2C2621;
          color: #FAF8F5;
          border-color: #2C2621;
        }

        /* Order Card */
        .fc-order-card {
          background-color: #FFFFFF;
          border-radius: 18px;
          padding: 24px 26px;
          border: 1px solid #EAE4DC;
          box-shadow: 0 8px 24px rgba(44, 38, 33, 0.025);
          transition: box-shadow 0.3s ease, border-color 0.3s ease;
        }

        .fc-order-card:hover {
          border-color: #DCD3C6;
          box-shadow: 0 12px 30px rgba(44, 38, 33, 0.045);
        }

        /* Stepper Box */
        .fc-stepper-box {
          background-color: #F3EFEA;
          border-radius: 14px;
          padding: 18px 20px;
          margin-bottom: 20px;
          border: 1px solid #E6DFD5;
        }

        .fc-stepper-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 10px;
          position: relative;
        }

        .fc-step-node {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 12.5px;
          font-weight: 600;
          margin-bottom: 8px;
          transition: all 0.25s ease;
        }

        /* Product Row */
        .fc-product-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 14px;
          background-color: #FAF8F5;
          padding: 12px 14px;
          border-radius: 12px;
          border: 1px solid #EAE4DC;
          flex-wrap: wrap;
        }

        .fc-product-thumb {
          width: 60px;
          height: 60px;
          border-radius: 10px;
          object-fit: cover;
          border: 1px solid #EAE4DC;
          background-color: #F3EFEA;
        }

        /* Buttons */
        .fc-btn-primary {
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #2C2621;
          padding: 9px 16px;
          border-radius: 9px;
          font-weight: 500;
          font-size: 13px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          text-decoration: none;
          transition: background-color 0.22s ease, transform 0.18s ease;
        }

        .fc-btn-primary:hover {
          background-color: #433A33;
        }

        .fc-btn-primary:active {
          transform: scale(0.985);
        }

        .fc-btn-secondary {
          background-color: #FFFFFF;
          color: #2C2621;
          border: 1px solid #DFD7CC;
          padding: 8px 14px;
          border-radius: 9px;
          font-weight: 500;
          font-size: 12.5px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          text-decoration: none;
          transition: background-color 0.2s ease, border-color 0.2s ease;
        }

        .fc-btn-secondary:hover {
          background-color: #F3EFEA;
          border-color: #C9BEB0;
        }

        .fc-btn-danger-outline {
          background-color: #FFFFFF;
          color: #9E473B;
          border: 1px solid #E4C5C0;
          padding: 8px 14px;
          border-radius: 9px;
          font-weight: 500;
          font-size: 12.5px;
          cursor: pointer;
          transition: background-color 0.2s ease, border-color 0.2s ease;
        }

        .fc-btn-danger-outline:hover {
          background-color: #F8ECEA;
          border-color: #D4A39B;
        }

        /* Timeline Logs */
        .fc-timeline-box {
          margin-top: 18px;
          background-color: #FAF8F5;
          border-radius: 13px;
          padding: 18px 22px;
          border: 1px solid #E6DFD5;
          animation: fcFadeSlideUp 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        /* Skeleton */
        .fc-skeleton {
          background: linear-gradient(90deg, #F2EDE6 25%, #FAF8F5 50%, #F2EDE6 75%);
          background-size: 900px 100%;
          animation: fcShimmer 1.5s infinite linear;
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

      <div className="fc-orders-container">
        {/* TIÊU ĐỀ & NÚT LÀM MỚI */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            marginBottom: '24px',
            flexWrap: 'wrap',
            gap: '14px'
          }}
        >
          <div>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 600,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: '#8C6D53'
              }}
            >
              Quản lý mua sắm
            </div>
            <h1 className="fc-page-title">Lịch Sử &amp; Theo Dõi Đơn Hàng</h1>
            <p style={{ color: '#6E655D', margin: 0, fontSize: '13.5px' }}>
              Cập nhật trạng thái đóng gói, xuất kho và hành trình giao nhận GHN theo thời gian thực.
            </p>
          </div>

          <button
            type="button"
            onClick={() => fetchOrders(false)}
            className="fc-btn-secondary"
          >
            <RefreshCw size={14} strokeWidth={1.6} className={refreshing ? 'fc-spin' : ''} />
            <span>Làm mới trạng thái</span>
          </button>
        </div>

        {/* THANH TAB LỌC TRẠNG THÁI ĐƠN HÀNG */}
        <div className="fc-tabs-bar">
          {[
            { id: 'ALL', label: `Tất cả (${orders.length})` },
            { id: 'PENDING', label: `Chờ thanh toán (${countByStatus('PENDING')})` },
            { id: 'PAID', label: `Đang chuẩn bị (${countByStatus('PAID')})` },
            { id: 'SHIPPING', label: `Đang giao (${countByStatus('SHIPPING')})` },
            { id: 'DELIVERED', label: `Đã giao (${countByStatus('DELIVERED')})` },
            { id: 'CANCELLED', label: `Đã hủy (${countByStatus('CANCELLED')})` }
          ].map((tab) => {
            const isActive = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`fc-tab-btn ${isActive ? 'active' : ''}`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* DANH SÁCH THẺ ĐƠN HÀNG */}
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {[1, 2].map((n) => (
              <div
                key={n}
                className="fc-order-card"
                style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <div className="fc-skeleton" style={{ height: '22px', width: '240px', borderRadius: '8px' }} />
                  <div className="fc-skeleton" style={{ height: '26px', width: '140px', borderRadius: '999px' }} />
                </div>
                <div className="fc-skeleton" style={{ height: '94px', borderRadius: '14px' }} />
                <div className="fc-skeleton" style={{ height: '76px', borderRadius: '12px' }} />
              </div>
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <div
            className="fc-animate-in"
            style={{
              backgroundColor: '#FFFFFF',
              borderRadius: '18px',
              padding: '56px 28px',
              textAlign: 'center',
              border: '1px solid #EAE4DC'
            }}
          >
            <p style={{ color: '#6E655D', fontSize: '14.5px', marginBottom: '20px' }}>
              Chưa có đơn hàng nào trong danh mục này.
            </p>
            <Link to="/" className="fc-btn-primary">
              Khám phá bộ sưu tập nội thất
            </Link>
          </div>
        ) : (
          <div className="fc-animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
            {filteredOrders.map((order) => {
              const cfg = STATUS_CONFIG[order.status] || STATUS_CONFIG.PENDING;
              const currentStep = cfg.step;
              const isExpanded = !!expandedOrderIds[order.id];
              const ghnNormalized = String(order.ghn_status || '').toLowerCase();
              const canCustomerCancel =
                (order.status === 'PENDING' || order.status === 'PAID') &&
                !['picked', 'delivering', 'delivered', 'returned'].includes(ghnNormalized);

              return (
                <div
                  key={order.id}
                  className="fc-order-card"
                  style={{
                    borderColor: order.status === 'SHIPPING' ? '#C9B7A1' : '#EAE4DC'
                  }}
                >
                  {/* PHẦN 1: HEADER ĐƠN HÀNG + MÃ VẬN ĐƠN + TRẠNG THÁI GHN */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      borderBottom: '1px solid #EAE4DC',
                      paddingBottom: '16px',
                      marginBottom: '18px',
                      flexWrap: 'wrap',
                      gap: '12px'
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <span style={{ color: '#2C2621', fontWeight: 600, fontSize: '15.5px' }}>
                          Đơn hàng #{String(order.id || '').slice(0, 8).toUpperCase()}
                        </span>
                        <span
                          style={{
                            backgroundColor: '#F3EFEA',
                            color: '#5C534B',
                            padding: '3px 10px',
                            borderRadius: '6px',
                            fontSize: '12px',
                            border: '1px solid #E2DBD0'
                          }}
                        >
                          Mã vận đơn: <strong style={{ color: '#2C2621' }}>{order.tracking_code || 'Đang cấp mã'}</strong>
                        </span>
                        {order.ghn_status && GHN_SUB_LABELS[order.ghn_status] && (
                          <span
                            style={{
                              backgroundColor: '#EFE8DE',
                              color: '#735740',
                              padding: '3px 10px',
                              borderRadius: '6px',
                              fontSize: '12px',
                              border: '1px solid #DFD2C0',
                              fontWeight: 600
                            }}
                          >
                            {GHN_SUB_LABELS[order.ghn_status]}
                          </span>
                        )}
                      </div>
                      <div style={{ color: '#9A9086', fontSize: '12.5px', marginTop: '6px' }}>
                        Ngày đặt: {order.created_at} · Đơn vị vận chuyển:{' '}
                        <span style={{ color: '#5C534B', fontWeight: 500 }}>
                          {order.carrier_name || 'Giao Hàng Nhanh (GHN)'}
                        </span>
                      </div>
                    </div>

                    <span
                      style={{
                        backgroundColor: cfg.bg,
                        color: cfg.color,
                        border: `1px solid ${cfg.border}`,
                        padding: '5px 14px',
                        borderRadius: '999px',
                        fontSize: '12px',
                        fontWeight: 600
                      }}
                    >
                      {cfg.label}
                    </span>
                  </div>

                  {/* PHẦN 2: THANH TIẾN ĐỘ GIAO HÀNG 4 CHẶNG (STEPPER) */}
                  {order.status !== 'CANCELLED' ? (
                    <div className="fc-stepper-box">
                      <div className="fc-stepper-grid">
                        {TRACKING_STEPS.map((st) => {
                          const isCompleted = currentStep >= st.step;
                          const isCurrent = currentStep === st.step;

                          return (
                            <div
                              key={st.step}
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                textAlign: 'center',
                                zIndex: 1
                              }}
                            >
                              <div
                                className="fc-step-node"
                                style={{
                                  backgroundColor: isCurrent
                                    ? '#2C2621'
                                    : isCompleted
                                    ? '#8C6D53'
                                    : '#FFFFFF',
                                  border: isCurrent
                                    ? '2px solid #2C2621'
                                    : isCompleted
                                    ? '2px solid #8C6D53'
                                    : '1px solid #D8CFC3',
                                  color: isCompleted ? '#FAF8F5' : '#9A9086',
                                  boxShadow: isCurrent ? '0 4px 12px rgba(44, 38, 33, 0.16)' : 'none'
                                }}
                              >
                                {st.step}
                              </div>
                              <div
                                style={{
                                  fontSize: '12.5px',
                                  fontWeight: 600,
                                  color: isCompleted ? '#2C2621' : '#9A9086'
                                }}
                              >
                                {st.title}
                              </div>
                              <div
                                style={{
                                  fontSize: '11px',
                                  color: isCurrent ? '#735740' : '#9A9086',
                                  marginTop: '2px',
                                  fontWeight: isCurrent ? 500 : 400
                                }}
                              >
                                {st.desc}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {order.status !== 'DELIVERED' && (
                        <div
                          style={{
                            marginTop: '14px',
                            paddingTop: '12px',
                            borderTop: '1px dashed #D8CFC3',
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: '12.5px',
                            color: '#6E655D',
                            flexWrap: 'wrap',
                            gap: '8px'
                          }}
                        >
                          <span>
                            Điểm đến: <strong style={{ color: '#2C2621' }}>{order.shipping_address}</strong>
                          </span>
                          {(order.expected_delivery_time || order.estimated_delivery) && (
                            <span>
                              Dự kiến giao hàng:{' '}
                              <strong style={{ color: '#4A6344' }}>
                                {order.expected_delivery_time || order.estimated_delivery}
                              </strong>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      style={{
                        backgroundColor: '#F8ECEA',
                        border: '1px solid #EAD1CD',
                        borderRadius: '11px',
                        padding: '12px 16px',
                        marginBottom: '18px',
                        color: '#9E473B',
                        fontSize: '13px'
                      }}
                    >
                      Đơn hàng này đã bị hủy. Nếu cần đặt lại, vui lòng truy cập trang chi tiết sản phẩm.
                    </div>
                  )}

                  {/* PHẦN 3: DANH SÁCH SẢN PHẨM TRONG ĐƠN */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '18px' }}>
                    {order.items && order.items.length > 0 ? (
                      order.items.map((item, idx) => (
                        <div key={idx} className="fc-product-row">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '13px' }}>
                            <img
                              src={getImageUrl(item.image_url)}
                              alt={item.product_name}
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = 'https://via.placeholder.com/120/F3EFEA/8C6D53?text=Furniture';
                              }}
                              className="fc-product-thumb"
                            />
                            <div>
                              <Link
                                to={`/products/${item.product_id}`}
                                style={{
                                  color: '#2C2621',
                                  fontWeight: 600,
                                  fontSize: '14px',
                                  textDecoration: 'none'
                                }}
                              >
                                {item.product_name}
                              </Link>
                              <div style={{ color: '#6E655D', fontSize: '12.5px', marginTop: '4px' }}>
                                Số lượng: <strong style={{ color: '#2C2621' }}>{item.quantity}</strong> ×{' '}
                                {formatVND(item.price)}
                              </div>
                            </div>
                          </div>

                          {order.status === 'DELIVERED' && (
                            <Link
                              to={`/products/${item.product_id}`}
                              className="fc-btn-secondary"
                              style={{ padding: '6px 12px', fontSize: '12px' }}
                            >
                              <Star size={13} strokeWidth={1.6} color="#8C6D53" />
                              <span>Đánh giá sản phẩm</span>
                            </Link>
                          )}
                        </div>
                      ))
                    ) : (
                      <div style={{ color: '#9A9086', fontSize: '13px', fontStyle: 'italic' }}>
                        Đơn hàng nội thất cao cấp
                      </div>
                    )}
                  </div>

                  {/* PHẦN 4: FOOTER TỔNG TIỀN & CÁC NÚT THAO TÁC */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      borderTop: '1px solid #EAE4DC',
                      paddingTop: '16px',
                      flexWrap: 'wrap',
                      gap: '14px'
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleTrackingDetail(order.id)}
                      className="fc-btn-secondary"
                    >
                      <span>{isExpanded ? 'Ẩn nhật ký hành trình' : 'Xem hành trình vận đơn'}</span>
                      {isExpanded ? (
                        <ChevronUp size={15} strokeWidth={1.6} />
                      ) : (
                        <ChevronDown size={15} strokeWidth={1.6} />
                      )}
                    </button>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                      {order.status === 'SHIPPING' && (
                        <button
                          type="button"
                          onClick={() => handleConfirmDelivered(order.id)}
                          className="fc-btn-primary"
                        >
                          Đã nhận được hàng
                        </button>
                      )}

                      {canCustomerCancel && (
                        <button
                          type="button"
                          onClick={() => handleCancelOrder(order.id)}
                          className="fc-btn-danger-outline"
                        >
                          Hủy đơn hàng
                        </button>
                      )}

                      <div style={{ textAlign: 'right' }}>
                        <span style={{ fontSize: '12px', color: '#6E655D', marginRight: '8px' }}>
                          Tổng thanh toán:
                        </span>
                        <span style={{ color: '#735740', fontWeight: 600, fontSize: '17px' }}>
                          {formatVND(order.amount ?? order.total_amount)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* PHẦN 5: TIMELINE NHẬT KÝ VẬN ĐƠN CHI TIẾT (MỞ RỘNG) */}
                  {isExpanded && (
                    <div className="fc-timeline-box">
                      <div
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 600,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                          color: '#8C6D53',
                          marginBottom: '14px'
                        }}
                      >
                        Nhật Ký Hành Trình Vận Đơn ({order.tracking_code || 'GHN'})
                      </div>

                      {order.tracking_logs && order.tracking_logs.length > 0 ? (
                        <div
                          style={{
                            borderLeft: '2px solid #D5C8B8',
                            paddingLeft: '18px',
                            marginLeft: '6px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '14px'
                          }}
                        >
                          {order.tracking_logs.map((log, lIdx) => (
                            <div key={log.id || lIdx} style={{ position: 'relative' }}>
                              <span
                                style={{
                                  position: 'absolute',
                                  left: '-24px',
                                  top: '4px',
                                  width: '10px',
                                  height: '10px',
                                  borderRadius: '50%',
                                  backgroundColor: lIdx === 0 ? '#2C2621' : '#B5A898',
                                  border: '2px solid #FAF8F5'
                                }}
                              />
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: '6px'
                                }}
                              >
                                <span
                                  style={{
                                    color: lIdx === 0 ? '#2C2621' : '#5C534B',
                                    fontWeight: 600,
                                    fontSize: '13.5px'
                                  }}
                                >
                                  {log.title}
                                </span>
                                <span style={{ color: '#9A9086', fontSize: '12px' }}>{log.time_str}</span>
                              </div>
                              <p style={{ color: '#6E655D', fontSize: '12.5px', margin: '4px 0 0 0', lineHeight: 1.5 }}>
                                {log.description}
                              </p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p style={{ color: '#9A9086', fontSize: '13px', margin: 0 }}>
                          Đơn hàng đang được hệ thống tiếp nhận và xử lý.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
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