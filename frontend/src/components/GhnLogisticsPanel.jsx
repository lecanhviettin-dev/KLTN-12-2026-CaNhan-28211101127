import React, { useState, useEffect } from 'react';
import axiosClient from '../api/axiosClient';
import { Truck, Send, CheckCircle2, PackageCheck, AlertTriangle, RefreshCw } from 'lucide-react';

const GHN_BADGES = {
  ready_to_pick: { label: 'Chờ lấy hàng (ready_to_pick)', color: '#38bdf8' },
  picking: { label: 'Tài xế đang đến lấy (picking)', color: '#60a5fa' },
  picked: { label: 'Đã lấy hàng - Xuất kho (picked)', color: '#c084fc' },
  delivering: { label: 'Shipper đang giao (delivering)', color: '#a855f7' },
  delivered: { label: 'Giao thành công (delivered)', color: '#28a745' },
  delivery_fail: { label: 'Giao thất bại - Chờ giao lại', color: '#f59e0b' },
  cancel: { label: 'Đã hủy vận đơn (cancel)', color: '#dc3545' }
};

export default function GhnLogisticsPanel() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [processingId, setProcessingId] = useState(null);

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const res = await axiosClient.get('/logistics/orders');
      if (res.data?.success) {
        setOrders(res.data.data);
      }
    } catch (err) {
      console.error('Lỗi tải đơn hàng Logistics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  const handlePushToGHN = async (orderId) => {
    setProcessingId(orderId);
    try {
      const res = await axiosClient.post(`/logistics/orders/${orderId}/push-ghn`);
      if (res.data?.success) {
        alert(res.data.message);
        fetchOrders();
      }
    } catch (err) {
      alert('Lỗi đẩy đơn sang GHN: ' + (err.response?.data?.detail || err.message));
    } finally {
      setProcessingId(null);
    }
  };

  const handleSimulateWebhook = async (orderId, ghnStatus) => {
    setProcessingId(orderId);
    try {
      const res = await axiosClient.post(`/logistics/orders/${orderId}/ghn-simulate`, {
        ghn_status: ghnStatus
      });
      if (res.data?.success) {
        alert(res.data.message);
        fetchOrders();
      }
    } catch (err) {
      alert('Lỗi cập nhật trạng thái GHN: ' + (err.response?.data?.detail || err.message));
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div style={{ backgroundColor: '#1a1a1a', borderRadius: '14px', padding: '22px', border: '1px solid #333', marginTop: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h3 style={{ color: '#ff7a00', margin: 0, fontSize: '17px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Truck size={20} /> Điều Phối Vận Đơn Giao Hàng Nhanh (GHN Sandbox)
          </h3>
          <p style={{ color: '#888', fontSize: '12.5px', margin: '4px 0 0 0' }}>
            Đẩy đơn hàng sang cổng GHN Staging và đồng bộ hành trình shipper tự động về trang khách hàng
          </p>
        </div>

        <button
          onClick={fetchOrders}
          style={{ backgroundColor: '#262626', color: '#fff', border: '1px solid #444', padding: '7px 14px', borderRadius: '6px', fontSize: '12.5px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
        >
          <RefreshCw size={14} /> Làm mới danh sách
        </button>
      </div>

      {loading ? (
        <p style={{ color: '#aaa', textAlign: 'center', padding: '30px' }}>⏳ Đang tải danh sách đơn vận...</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {orders.map((ord) => {
            const ghnBadge = ord.ghn_status ? GHN_BADGES[ord.ghn_status] : null;
            const isBusy = processingId === ord.id;

            return (
              <div
                key={ord.id}
                style={{
                  backgroundColor: '#131313',
                  border: '1px solid #2b2b2b',
                  borderRadius: '10px',
                  padding: '16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '14px'
                }}
              >
                <div style={{ flex: 1, minWidth: '260px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <span style={{ color: '#fff', fontWeight: 'bold', fontSize: '14.5px' }}>
                      Đơn #{ord.id.slice(0, 8)}
                    </span>
                    {ord.tracking_code && (
                      <span style={{ backgroundColor: '#2b1b0e', color: '#ff8c24', border: '1px solid #ff7a00', padding: '2px 9px', borderRadius: '6px', fontSize: '11.5px', fontWeight: 'bold' }}>
                        Mã GHN: {ord.tracking_code}
                      </span>
                    )}
                    {ghnBadge && (
                      <span style={{ color: ghnBadge.color, fontSize: '12px', fontWeight: 'bold' }}>
                        • {ghnBadge.label}
                      </span>
                    )}
                  </div>

                  <div style={{ color: '#94a3b8', fontSize: '12.5px', marginTop: '6px' }}>
                    Khách: <b style={{ color: '#e2e8f0' }}>{ord.customer_name}</b> ({ord.phone_number}) • ĐC: {ord.shipping_address}
                  </div>
                  <div style={{ color: '#28a745', fontSize: '12.5px', fontWeight: 'bold', marginTop: '4px' }}>
                    Giá trị: {Number(ord.amount).toLocaleString('vi-VN')} VNĐ
                    {ord.stock_deducted && <span style={{ color: '#38bdf8', marginLeft: '10px' }}>✓ Đã xuất trừ tồn kho</span>}
                  </div>
                </div>

                {/* CÁC NÚT ĐIỀU PHỐI GHN */}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  {!ord.ghn_status && ord.status !== 'CANCELLED' && (
                    <button
                      disabled={isBusy}
                      onClick={() => handlePushToGHN(ord.id)}
                      style={{
                        backgroundColor: '#ff7a00',
                        color: '#fff',
                        border: 'none',
                        padding: '9px 15px',
                        borderRadius: '8px',
                        fontWeight: 'bold',
                        fontSize: '12.5px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                    >
                      <Send size={14} /> {isBusy ? 'Đang gửi GHN...' : 'Đẩy đơn sang GHN'}
                    </button>
                  )}

                  {ord.ghn_status && ord.status !== 'DELIVERED' && ord.status !== 'CANCELLED' && (
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', backgroundColor: '#1c1c1c', padding: '6px 10px', borderRadius: '8px', border: '1px solid #333' }}>
                      <span style={{ color: '#888', fontSize: '11px', alignSelf: 'center', marginRight: '4px' }}>
                        Webhook GHN:
                      </span>

                      {ord.ghn_status === 'ready_to_pick' && (
                        <button
                          disabled={isBusy}
                          onClick={() => handleSimulateWebhook(ord.id, 'picking')}
                          style={{ backgroundColor: '#1d4ed8', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '5px', fontSize: '11.5px', cursor: 'pointer' }}
                        >
                          1. Tài xế đến lấy
                        </button>
                      )}

                      {(ord.ghn_status === 'ready_to_pick' || ord.ghn_status === 'picking') && (
                        <button
                          disabled={isBusy}
                          onClick={() => handleSimulateWebhook(ord.id, 'picked')}
                          style={{ backgroundColor: '#7e22ce', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '5px', fontSize: '11.5px', cursor: 'pointer' }}
                        >
                          2. Đã lấy hàng (Trừ kho)
                        </button>
                      )}

                      {ord.ghn_status === 'picked' && (
                        <button
                          disabled={isBusy}
                          onClick={() => handleSimulateWebhook(ord.id, 'delivering')}
                          style={{ backgroundColor: '#9333ea', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '5px', fontSize: '11.5px', cursor: 'pointer' }}
                        >
                          3. Đang giao hàng
                        </button>
                      )}

                      {(ord.ghn_status === 'picked' || ord.ghn_status === 'delivering' || ord.ghn_status === 'delivery_fail') && (
                        <>
                          <button
                            disabled={isBusy}
                            onClick={() => handleSimulateWebhook(ord.id, 'delivered')}
                            style={{ backgroundColor: '#28a745', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '5px', fontSize: '11.5px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                          >
                            <CheckCircle2 size={12} /> 4. Giao thành công
                          </button>

                          <button
                            disabled={isBusy}
                            onClick={() => handleSimulateWebhook(ord.id, 'delivery_fail')}
                            style={{ backgroundColor: '#b45309', color: '#fff', border: 'none', padding: '5px 9px', borderRadius: '5px', fontSize: '11.5px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                          >
                            <AlertTriangle size={12} /> Giao thất bại
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {ord.status === 'DELIVERED' && (
                    <span style={{ color: '#28a745', fontSize: '12.5px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <PackageCheck size={16} /> Hoàn tất giao vận GHN
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}