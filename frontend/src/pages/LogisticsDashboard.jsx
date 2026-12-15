import React, { useState, useEffect } from 'react';
import axiosClient from '../api/axiosClient';
import { RefreshCw } from 'lucide-react';

const CATEGORIES = [
  { id: 'ALL', name: 'Tất cả danh mục' },
  { id: 'SOFA', name: 'Sofa và ghế thư giãn' },
  { id: 'BAN', name: 'Bàn trà và bàn ăn' },
  { id: 'GHE', name: 'Ghế đơn và ghế ăn' },
  { id: 'TU', name: 'Tủ và kệ trang trí' },
  { id: 'DEN', name: 'Đèn treo và chiếu sáng' }
];

const PRODUCT_CATEGORIES = CATEGORIES.filter((c) => c.id !== 'ALL');

const GHN_STATUS_META = {
  ready_to_pick: {
    label: 'Chờ tài xế lấy hàng (ready_to_pick)',
    color: '#5C4D3C',
    bg: '#F3EFEA',
    border: '#DCD3C6'
  },
  picking: {
    label: 'Tài xế đang đến kho lấy (picking)',
    color: '#735740',
    bg: '#EFE9E0',
    border: '#D6C8B8'
  },
  picked: {
    label: 'Đã lấy hàng và xuất kho (picked)',
    color: '#4A6344',
    bg: '#EEF2EC',
    border: '#D5E0D2'
  },
  delivering: {
    label: 'Nhân viên đang giao hàng (delivering)',
    color: '#735740',
    bg: '#F4ECE4',
    border: '#DEC9B5'
  },
  delivered: {
    label: 'Giao thành công (delivered)',
    color: '#4A6344',
    bg: '#EEF2EC',
    border: '#C8D8C4'
  },
  delivery_fail: {
    label: 'Giao thất bại - chờ giao lại (delivery_fail)',
    color: '#8C5A2B',
    bg: '#F7EFE6',
    border: '#E5CEB5'
  },
  cancel: {
    label: 'Đã hủy vận đơn GHN (cancel)',
    color: '#8C3B3B',
    bg: '#F7ECEC',
    border: '#E5C5C5'
  },
  returned: {
    label: 'Đã hoàn hàng về kho (returned)',
    color: '#8C3B3B',
    bg: '#F7ECEC',
    border: '#E5C5C5'
  }
};

export default function LogisticsDashboard() {
  const [activeTab, setActiveTab] = useState('inventory'); // 'inventory' | 'shipping' | 'import'
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [orderFilter, setOrderFilter] = useState('ALL'); // 'ALL' | 'UNPUSHED' | 'IN_GHN' | 'DONE'
  const [inventory, setInventory] = useState([]);
  const [orders, setOrders] = useState([]);
  const [importHistory, setImportHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [processingOrderId, setProcessingOrderId] = useState(null);
  const [toast, setToast] = useState(null);

  // State biểu mẫu nhập hàng
  const [importMode, setImportMode] = useState('EXISTING'); // 'EXISTING' | 'NEW'
  const [selectedProductId, setSelectedProductId] = useState('');
  const [newProductName, setNewProductName] = useState('');
  const [newProductCategory, setNewProductCategory] = useState('SOFA');
  const [importQuantity, setImportQuantity] = useState(5);
  const [costPrice, setCostPrice] = useState('');
  const [vatRate, setVatRate] = useState(8.0);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [supplierName, setSupplierName] = useState('Công ty Cung ứng Nội thất');
  const [supplierTaxCode, setSupplierTaxCode] = useState('0401990989');
  const [importNote, setImportNote] = useState('');
  const [submittingImport, setSubmittingImport] = useState(false);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3800);
  };

  const fetchInventory = async () => {
    setLoading(true);
    try {
      const q = selectedCategory !== 'ALL' ? `?category=${selectedCategory}` : '';
      const res = await axiosClient.get(`/logistics/inventory${q}`);
      if (res.data?.success) {
        setInventory(res.data.data);
        if (res.data.data.length > 0 && !selectedProductId) {
          setSelectedProductId(res.data.data[0].id);
          setCostPrice(res.data.data[0].cost_price || '');
        }
      }
    } catch (err) {
      console.error('Lỗi nạp kho:', err);
      showToast('Không thể tải dữ liệu tồn kho.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const fetchOrders = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await axiosClient.get('/logistics/orders');
      if (res.data?.success) setOrders(res.data.data);
    } catch (err) {
      console.error('Lỗi nạp đơn hàng:', err);
      if (!silent) showToast('Không thể tải danh sách vận đơn.', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchImportHistory = async () => {
    try {
      const res = await axiosClient.get('/logistics/import-history');
      if (res.data?.success) setImportHistory(res.data.data);
    } catch (err) {
      console.error('Lỗi nạp sổ sách nhập hàng:', err);
    }
  };

  useEffect(() => {
    if (activeTab === 'inventory') {
      fetchInventory();
    } else if (activeTab === 'shipping') {
      fetchOrders(false);
      const timer = setInterval(() => fetchOrders(true), 6000);
      return () => clearInterval(timer);
    } else if (activeTab === 'import') {
      fetchInventory();
      fetchImportHistory();
    }
  }, [activeTab, selectedCategory]);

  const handleStockUpdate = async (product_id, newStock) => {
    try {
      const res = await axiosClient.put(`/logistics/inventory/${product_id}`, { stock_quantity: newStock });
      if (res.data?.success) {
        showToast(res.data.message || 'Đã cập nhật số lượng tồn kho.');
        fetchInventory();
      }
    } catch (err) {
      showToast('Lỗi cập nhật tồn kho.', 'error');
    }
  };

  const handleStatusUpdate = async (order_id, newStatus) => {
    setProcessingOrderId(order_id);
    try {
      const res = await axiosClient.put(`/logistics/orders/${order_id}/status`, { status: newStatus });
      if (res.data?.success) {
        showToast(res.data.message || 'Đã cập nhật trạng thái đơn hàng.');
        await fetchOrders(false);
      }
    } catch (err) {
      showToast('Lỗi cập nhật trạng thái đơn hàng: ' + (err.response?.data?.detail || err.message), 'error');
    } finally {
      setProcessingOrderId(null);
    }
  };

  // Đẩy đơn hàng sang GHN Sandbox và tự động mở tab 5sao.ghn.dev không bị chặn popup
  const handlePushToGHN = async (order_id) => {
    setProcessingOrderId(order_id);

    const ghnWindow = window.open('', '_blank');
    if (ghnWindow) {
      ghnWindow.document.title = 'Đang đồng bộ Giao Hàng Nhanh';
      ghnWindow.document.body.innerHTML =
        '<div style="font-family:\'Be Vietnam Pro\',\'Segoe UI\',sans-serif;background:#FAF8F5;color:#2C2621;height:100vh;display:flex;align-items:center;justify-content:center;margin:0;"><p style="font-size:15px;letter-spacing:0.01em;">Đang đẩy vận đơn sang Giao Hàng Nhanh (GHN Staging)...</p></div>';
    }

    try {
      const res = await axiosClient.post(`/logistics/orders/${order_id}/push-ghn`);
      if (res.data?.success) {
        const ghnUrl = res.data.ghn_portal_url || 'https://5sao.ghn.dev/order';
        showToast('Đã tạo vận đơn trên hệ thống Giao Hàng Nhanh.');
        await fetchOrders(false);

        if (ghnWindow) {
          ghnWindow.location.href = ghnUrl;
        } else {
          window.open(ghnUrl, '_blank', 'noopener,noreferrer');
        }
      } else {
        if (ghnWindow) ghnWindow.close();
        showToast(res.data?.message || 'Không thể đẩy đơn sang GHN.', 'error');
      }
    } catch (err) {
      if (ghnWindow) ghnWindow.close();
      showToast('Lỗi đẩy đơn sang GHN: ' + (err.response?.data?.detail || err.message), 'error');
    } finally {
      setProcessingOrderId(null);
    }
  };

  // Mô phỏng cập nhật Webhook trạng thái từ nhân viên giao hàng GHN
  const handleSimulateGHNWebhook = async (order_id, ghnStatus) => {
    setProcessingOrderId(order_id);
    try {
      const res = await axiosClient.post(`/logistics/orders/${order_id}/ghn-simulate`, {
        ghn_status: ghnStatus
      });
      if (res.data?.success) {
        showToast(res.data.message || 'Đã đồng bộ trạng thái vận đơn GHN.');
        await fetchOrders(false);
      }
    } catch (err) {
      showToast('Lỗi đồng bộ trạng thái GHN: ' + (err.response?.data?.detail || err.message), 'error');
    } finally {
      setProcessingOrderId(null);
    }
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (importMode === 'EXISTING' && !selectedProductId) {
      showToast('Vui lòng chọn sản phẩm có sẵn trong hệ thống.', 'error');
      return;
    }
    if (importMode === 'NEW' && !newProductName.trim()) {
      showToast('Vui lòng nhập tên sản phẩm mới.', 'error');
      return;
    }
    if (!costPrice || Number(costPrice) <= 0 || Number(importQuantity) <= 0) {
      showToast('Vui lòng nhập số lượng và giá vốn chưa thuế lớn hơn 0.', 'error');
      return;
    }

    setSubmittingImport(true);
    try {
      const res = await axiosClient.post('/logistics/import-goods', {
        import_mode: importMode,
        product_id: importMode === 'EXISTING' ? selectedProductId : null,
        name: importMode === 'NEW' ? newProductName : '',
        category: newProductCategory,
        quantity: Number(importQuantity),
        cost_price: Number(costPrice),
        vat_rate: Number(vatRate),
        invoice_number: invoiceNumber,
        supplier_name: supplierName,
        supplier_tax_code: supplierTaxCode,
        note: importNote
      });

      if (res.data?.success) {
        showToast(res.data.message || 'Đã xác nhận nhập kho và lưu sổ sách.');
        setNewProductName('');
        setInvoiceNumber('');
        setImportNote('');
        fetchInventory();
        fetchImportHistory();
      }
    } catch (err) {
      showToast('Lỗi lập phiếu nhập kho: ' + (err.response?.data?.detail || err.message), 'error');
    } finally {
      setSubmittingImport(false);
    }
  };

  const filteredOrders = orders.filter((o) => {
    if (orderFilter === 'UNPUSHED') return !o.ghn_status && o.status !== 'CANCELLED' && o.status !== 'DELIVERED';
    if (orderFilter === 'IN_GHN') return !!o.ghn_status && o.status !== 'DELIVERED' && o.status !== 'CANCELLED';
    if (orderFilter === 'DONE') return o.status === 'DELIVERED' || o.status === 'CANCELLED';
    return true;
  });

  const unpushedCount = orders.filter((o) => !o.ghn_status && o.status !== 'CANCELLED' && o.status !== 'DELIVERED').length;
  const inGhnCount = orders.filter((o) => !!o.ghn_status && o.status !== 'DELIVERED' && o.status !== 'CANCELLED').length;
  const doneCount = orders.filter((o) => o.status === 'DELIVERED' || o.status === 'CANCELLED').length;

  return (
    <div className="lg-page-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap');

        @keyframes lgFadeSlideUp {
          from {
            opacity: 0;
            transform: translateY(10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes lgShimmerPulse {
          0% {
            background-position: 200% 0;
          }
          100% {
            background-position: -200% 0;
          }
        }

        @keyframes lgToastIn {
          from {
            opacity: 0;
            transform: translateY(14px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .lg-page-root {
          min-height: 100vh;
          background-color: #FAF8F5;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          padding: 32px 24px 56px;
        }

        .lg-container {
          max-width: 1240px;
          margin: 0 auto;
        }

        .lg-animate-in {
          animation: lgFadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .lg-header-banner {
          background-color: #F3EFEA;
          border: 1px solid #EAE4DC;
          border-radius: 16px;
          padding: 28px 32px;
          margin-bottom: 24px;
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          flex-wrap: wrap;
          gap: 20px;
        }

        .lg-kicker {
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #8C6D53;
          margin-bottom: 6px;
        }

        .lg-main-title {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 30px;
          font-weight: 700;
          color: #2C2621;
          margin: 0;
          line-height: 1.2;
        }

        .lg-subtitle {
          color: #6E655D;
          font-size: 13.5px;
          margin: 8px 0 0 0;
          line-height: 1.55;
          max-width: 640px;
        }

        .lg-tab-group {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }

        .lg-tab-btn {
          padding: 10px 18px;
          border-radius: 999px;
          border: 1px solid #DCD3C6;
          background-color: #FFFFFF;
          color: #6E655D;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.25s ease;
        }

        .lg-tab-btn:hover {
          border-color: #8C6D53;
          color: #2C2621;
        }

        .lg-tab-btn.active {
          background-color: #2C2621;
          border-color: #2C2621;
          color: #FAF8F5;
        }

        .lg-tab-btn:active,
        .lg-btn-primary:active,
        .lg-btn-secondary:active,
        .lg-btn-taupe:active {
          transform: scale(0.985);
        }

        .lg-surface-card {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 16px;
          padding: 28px;
          box-shadow: 0 4px 20px rgba(44, 38, 33, 0.025);
        }

        .lg-order-card {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 14px;
          padding: 22px 24px;
          display: flex;
          flex-direction: column;
          gap: 16px;
          transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.3s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.3s ease;
        }

        .lg-order-card:hover {
          transform: translateY(-2px);
          border-color: #D8CFC3;
          box-shadow: 0 14px 30px rgba(44, 38, 33, 0.055);
        }

        .lg-btn-primary {
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #2C2621;
          padding: 10px 18px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.25s ease, transform 0.15s ease;
        }

        .lg-btn-primary:hover:not(:disabled) {
          background-color: #433A33;
        }

        .lg-btn-primary:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .lg-btn-taupe {
          background-color: #8C6D53;
          color: #FAF8F5;
          border: 1px solid #8C6D53;
          padding: 10px 18px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.25s ease, transform 0.15s ease;
        }

        .lg-btn-taupe:hover:not(:disabled) {
          background-color: #735740;
        }

        .lg-btn-taupe:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .lg-btn-secondary {
          background-color: #FAF8F5;
          color: #2C2621;
          border: 1px solid #DCD3C6;
          padding: 8px 14px;
          border-radius: 10px;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          transition: all 0.25s ease;
        }

        .lg-btn-secondary:hover:not(:disabled) {
          background-color: #F3EFEA;
          border-color: #8C6D53;
        }

        .lg-input,
        .lg-select {
          width: 100%;
          padding: 10px 12px;
          border-radius: 10px;
          background-color: #FAF8F5;
          color: #2C2621;
          border: 1px solid #DCD3C6;
          font-family: inherit;
          font-size: 13.5px;
          box-sizing: border-box;
          transition: border-color 0.2s ease, background-color 0.2s ease;
        }

        .lg-input:focus,
        .lg-select:focus {
          outline: none;
          border-color: #8C6D53;
          background-color: #FFFFFF;
        }

        .lg-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13.5px;
          color: #2C2621;
        }

        .lg-table thead tr {
          background-color: #F3EFEA;
          border-bottom: 1px solid #EAE4DC;
          text-align: left;
        }

        .lg-table th {
          padding: 13px 14px;
          font-size: 12px;
          font-weight: 600;
          color: #6E655D;
          letter-spacing: 0.02em;
        }

        .lg-table td {
          padding: 14px;
          border-bottom: 1px solid #F0EBE3;
          vertical-align: middle;
        }

        .lg-table tbody tr {
          transition: background-color 0.2s ease;
        }

        .lg-table tbody tr:hover {
          background-color: #FAF8F5;
        }

        .lg-skeleton {
          background: linear-gradient(90deg, #F3EFEA 25%, #FAF8F5 50%, #F3EFEA 75%);
          background-size: 200% 100%;
          animation: lgShimmerPulse 1.5s infinite linear;
          border-radius: 10px;
        }

        .lg-toast {
          position: fixed;
          right: 24px;
          bottom: 24px;
          z-index: 9999;
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #433A33;
          padding: 13px 20px;
          border-radius: 12px;
          font-size: 13.5px;
          font-weight: 500;
          box-shadow: 0 12px 28px rgba(44, 38, 33, 0.18);
          animation: lgToastIn 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
          max-width: 420px;
        }

        .lg-toast.error {
          background-color: #FFFFFF;
          color: #8C3B3B;
          border-color: #D9A7A7;
        }
      `}</style>

      <div className="lg-container">
        {/* Header khu vực kho vận */}
        <div className="lg-header-banner">
          <div>
            <div className="lg-kicker">Kho vận và điều phối</div>
            <h1 className="lg-main-title">Trung tâm quản lý kho và vận chuyển</h1>
            <p className="lg-subtitle">
              Kiểm soát tồn kho thực tế, điều phối vận đơn Giao Hàng Nhanh (GHN Sandbox) và lưu trữ sổ sách nhập kho.
            </p>
          </div>

          <div className="lg-tab-group">
            <button
              type="button"
              onClick={() => setActiveTab('inventory')}
              className={`lg-tab-btn ${activeTab === 'inventory' ? 'active' : ''}`}
            >
              Quản lý tồn kho
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('shipping')}
              className={`lg-tab-btn ${activeTab === 'shipping' ? 'active' : ''}`}
            >
              Điều phối GHN và vận chuyển
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('import')}
              className={`lg-tab-btn ${activeTab === 'import' ? 'active' : ''}`}
            >
              Nhập hàng và sổ sách
            </button>
          </div>
        </div>

        {/* ===================================================================== */}
        {/* TAB 1: TỒN KHO VÀ SỐ LƯỢNG ĐANG ĐẶT GIỮ CHỖ                           */}
        {/* ===================================================================== */}
        {activeTab === 'inventory' && (
          <div className="lg-surface-card lg-animate-in">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '22px',
                flexWrap: 'wrap',
                gap: '12px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span style={{ color: '#6E655D', fontSize: '13.5px', fontWeight: 600 }}>Lọc danh mục:</span>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="lg-select"
                  style={{ width: '230px' }}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <button type="button" onClick={fetchInventory} className="lg-btn-secondary">
                <RefreshCw size={15} strokeWidth={1.6} />
                <span>Làm mới</span>
              </button>
            </div>

            {loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <div key={n} className="lg-skeleton" style={{ height: '52px', width: '100%' }} />
                ))}
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="lg-table">
                  <thead>
                    <tr>
                      <th>Tên sản phẩm</th>
                      <th>Danh mục</th>
                      <th>Giá bán</th>
                      <th>Số lượng tồn và đang đặt</th>
                      <th>Điều chỉnh tồn kho</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventory.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: 'center', padding: '40px', color: '#9A9086' }}>
                          Không có sản phẩm nào trong danh mục đã chọn.
                        </td>
                      </tr>
                    ) : (
                      inventory.map((item) => (
                        <tr key={item.id}>
                          <td style={{ fontWeight: 600, color: '#2C2621' }}>
                            <span>{item.name}</span>
                            {item.status === 'DRAFT' && (
                              <span
                                style={{
                                  marginLeft: '10px',
                                  fontSize: '11px',
                                  backgroundColor: '#F7EFE6',
                                  color: '#8C5A2B',
                                  padding: '3px 8px',
                                  borderRadius: '999px',
                                  border: '1px solid #E5CEB5',
                                  fontWeight: 600
                                }}
                              >
                                Chờ đăng bán
                              </span>
                            )}
                          </td>
                          <td>
                            <span
                              style={{
                                backgroundColor: '#F3EFEA',
                                color: '#5C4D3C',
                                border: '1px solid #E6DDD0',
                                padding: '3px 10px',
                                borderRadius: '999px',
                                fontWeight: 600,
                                fontSize: '11.5px'
                              }}
                            >
                              {item.category}
                            </span>
                          </td>
                          <td style={{ color: '#2C2621', fontWeight: 600 }}>
                            {Number(item.price).toLocaleString('vi-VN')} VNĐ
                          </td>

                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span
                                style={{
                                  fontWeight: 600,
                                  fontSize: '12.5px',
                                  padding: '3px 10px',
                                  borderRadius: '999px',
                                  backgroundColor: item.stock_quantity < 5 ? '#F7ECEC' : '#EEF2EC',
                                  color: item.stock_quantity < 5 ? '#8C3B3B' : '#4A6344',
                                  border: `1px solid ${item.stock_quantity < 5 ? '#E5C5C5' : '#D5E0D2'}`
                                }}
                              >
                                {item.stock_quantity < 5
                                  ? `Sắp hết: ${item.stock_quantity} cái`
                                  : `${item.stock_quantity} cái`}
                              </span>

                              {item.reserved_quantity > 0 && (
                                <span
                                  title="Số lượng khách đã đặt chờ xuất kho vận chuyển"
                                  style={{
                                    backgroundColor: '#E6DDD0',
                                    color: '#5C4D3C',
                                    border: '1px solid #D6C8B8',
                                    padding: '3px 10px',
                                    borderRadius: '999px',
                                    fontSize: '12px',
                                    fontWeight: 600
                                  }}
                                >
                                  Đang đặt: {item.reserved_quantity}
                                </span>
                              )}
                            </div>
                          </td>

                          <td>
                            <input
                              type="number"
                              defaultValue={item.stock_quantity}
                              key={`${item.id}-${item.stock_quantity}`}
                              onBlur={(e) => {
                                if (Number(e.target.value) !== item.stock_quantity) {
                                  handleStockUpdate(item.id, e.target.value);
                                }
                              }}
                              className="lg-input"
                              style={{ width: '88px', padding: '6px 10px' }}
                            />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 2: ĐIỀU PHỐI GIAO HÀNG NHANH (GHN SANDBOX) VÀ XUẤT KHO            */}
        {/* ===================================================================== */}
        {activeTab === 'shipping' && (
          <div className="lg-surface-card lg-animate-in">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                marginBottom: '20px',
                flexWrap: 'wrap',
                gap: '14px'
              }}
            >
              <div>
                <h2 style={{ color: '#2C2621', margin: 0, fontSize: '18px', fontWeight: 700 }}>
                  Điều phối vận đơn Giao Hàng Nhanh (GHN Sandbox)
                </h2>
                <p style={{ color: '#6E655D', margin: '6px 0 0 0', fontSize: '13.5px', lineHeight: 1.55 }}>
                  Đẩy đơn hàng sang cổng <strong style={{ color: '#8C6D53' }}>GHN Staging</strong> để cấp mã vận đơn,
                  tự động trừ tồn kho khi lấy hàng và cập nhật hành trình theo thời gian thực sang trang khách hàng.
                </p>
              </div>
              <button type="button" onClick={() => fetchOrders(false)} className="lg-btn-secondary">
                <RefreshCw size={15} strokeWidth={1.6} />
                <span>Làm mới danh sách</span>
              </button>
            </div>

            <div style={{ display: 'flex', gap: '8px', marginBottom: '22px', flexWrap: 'wrap' }}>
              {[
                { id: 'ALL', label: `Tất cả đơn (${orders.length})` },
                { id: 'UNPUSHED', label: `Chờ đẩy sang GHN (${unpushedCount})` },
                { id: 'IN_GHN', label: `Đang vận chuyển GHN (${inGhnCount})` },
                { id: 'DONE', label: `Hoàn tất và đã hủy (${doneCount})` }
              ].map((tab) => {
                const active = orderFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setOrderFilter(tab.id)}
                    style={{
                      padding: '8px 15px',
                      borderRadius: '999px',
                      border: active ? '1px solid #8C6D53' : '1px solid #EAE4DC',
                      backgroundColor: active ? '#F3EFEA' : '#FFFFFF',
                      color: active ? '#2C2621' : '#6E655D',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      transition: 'all 0.2s ease'
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {[1, 2, 3].map((n) => (
                  <div key={n} className="lg-skeleton" style={{ height: '164px', width: '100%', borderRadius: '14px' }} />
                ))}
              </div>
            ) : filteredOrders.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '48px 20px',
                  color: '#9A9086',
                  backgroundColor: '#FAF8F5',
                  border: '1px dashed #DCD3C6',
                  borderRadius: '12px',
                  fontSize: '13.5px'
                }}
              >
                Không có đơn hàng nào trong mục lọc hiện tại.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {filteredOrders.map((o) => {
                  const isBusy = processingOrderId === o.id;
                  const ghnMeta = o.ghn_status ? GHN_STATUS_META[o.ghn_status] : null;
                  const canPushGHN = !o.ghn_status && o.status !== 'CANCELLED' && o.status !== 'DELIVERED';
                  const isInGHNTransit = !!o.ghn_status && o.status !== 'DELIVERED' && o.status !== 'CANCELLED';

                  return (
                    <div key={o.id} className="lg-order-card">
                      {/* Hàng trên: thông tin đơn hàng và mã vận đơn GHN */}
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          flexWrap: 'wrap',
                          gap: '14px',
                          borderBottom: '1px solid #F0EBE3',
                          paddingBottom: '14px'
                        }}
                      >
                        <div style={{ flex: 1, minWidth: '280px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ color: '#2C2621', fontWeight: 700, fontSize: '15px' }}>
                              Đơn hàng #{o.id.slice(0, 8)}
                            </span>

                            {o.tracking_code ? (
                              <>
                                <span
                                  style={{
                                    backgroundColor: '#EFE9E0',
                                    color: '#5C4D3C',
                                    border: '1px solid #D6C8B8',
                                    padding: '3px 10px',
                                    borderRadius: '999px',
                                    fontSize: '12px',
                                    fontWeight: 600
                                  }}
                                >
                                  Mã vận đơn GHN: {o.tracking_code}
                                </span>
                                <a
                                  href={`https://tracking.ghn.dev/?order_code=${o.tracking_code}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    backgroundColor: '#FAF8F5',
                                    color: '#8C6D53',
                                    border: '1px solid #DCD3C6',
                                    padding: '3px 10px',
                                    borderRadius: '999px',
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    textDecoration: 'none'
                                  }}
                                >
                                  Tra cứu trên GHN
                                </a>
                              </>
                            ) : (
                              <span
                                style={{
                                  backgroundColor: '#FAF8F5',
                                  color: '#9A9086',
                                  border: '1px solid #EAE4DC',
                                  padding: '3px 10px',
                                  borderRadius: '999px',
                                  fontSize: '12px'
                                }}
                              >
                                Chưa đẩy vận chuyển
                              </span>
                            )}

                            {ghnMeta && (
                              <span
                                style={{
                                  backgroundColor: ghnMeta.bg,
                                  color: ghnMeta.color,
                                  border: `1px solid ${ghnMeta.border}`,
                                  padding: '3px 10px',
                                  borderRadius: '999px',
                                  fontSize: '12px',
                                  fontWeight: 600
                                }}
                              >
                                {ghnMeta.label}
                              </span>
                            )}

                            {o.stock_deducted && (
                              <span
                                style={{
                                  backgroundColor: '#EEF2EC',
                                  color: '#4A6344',
                                  border: '1px solid #D5E0D2',
                                  padding: '3px 10px',
                                  borderRadius: '999px',
                                  fontSize: '12px',
                                  fontWeight: 600
                                }}
                              >
                                Đã xuất trừ tồn kho
                              </span>
                            )}
                          </div>

                          <div style={{ color: '#2C2621', fontWeight: 600, fontSize: '13.5px', marginTop: '10px' }}>
                            Sản phẩm: <span style={{ fontWeight: 500, color: '#5C4D3C' }}>{o.items_summary}</span>
                          </div>

                          <div
                            style={{
                              color: '#6E655D',
                              fontSize: '13px',
                              marginTop: '6px',
                              display: 'flex',
                              gap: '16px',
                              flexWrap: 'wrap'
                            }}
                          >
                            <span>
                              Khách hàng: <strong style={{ color: '#2C2621' }}>{o.customer_name}</strong> ({o.phone_number})
                            </span>
                            <span>Địa chỉ: {o.shipping_address}</span>
                            {o.expected_delivery_time && (
                              <span style={{ color: '#4A6344' }}>
                                Dự kiến giao: <strong>{o.expected_delivery_time}</strong>
                              </span>
                            )}
                          </div>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <div style={{ color: '#2C2621', fontWeight: 700, fontSize: '16px' }}>
                            {Number(o.amount).toLocaleString('vi-VN')} VNĐ
                          </div>
                          <div style={{ color: '#9A9086', fontSize: '12px', marginTop: '4px' }}>
                            Đặt lúc: {o.created_at}
                          </div>
                        </div>
                      </div>

                      {/* Hàng dưới: điều khiển vận đơn GHN và trạng thái nội bộ */}
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '12px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          {canPushGHN && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handlePushToGHN(o.id)}
                              className="lg-btn-taupe"
                            >
                              {isBusy ? 'Đang gửi sang GHN...' : 'Đẩy đơn sang Giao Hàng Nhanh (GHN)'}
                            </button>
                          )}

                          {isInGHNTransit && (
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                flexWrap: 'wrap',
                                backgroundColor: '#FAF8F5',
                                padding: '8px 12px',
                                borderRadius: '10px',
                                border: '1px solid #EAE4DC'
                              }}
                            >
                              <span
                                style={{
                                  color: '#8C6D53',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  marginRight: '4px'
                                }}
                              >
                                Giả lập cập nhật GHN:
                              </span>

                              {o.ghn_status === 'ready_to_pick' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSimulateGHNWebhook(o.id, 'picking')}
                                  className="lg-btn-secondary"
                                  style={{ padding: '5px 10px', fontSize: '12px' }}
                                >
                                  1. Tài xế đến lấy (picking)
                                </button>
                              )}

                              {(o.ghn_status === 'ready_to_pick' || o.ghn_status === 'picking') && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSimulateGHNWebhook(o.id, 'picked')}
                                  className="lg-btn-secondary"
                                  style={{ padding: '5px 10px', fontSize: '12px' }}
                                >
                                  2. Đã lấy hàng và trừ kho (picked)
                                </button>
                              )}

                              {o.ghn_status === 'picked' && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSimulateGHNWebhook(o.id, 'delivering')}
                                  className="lg-btn-secondary"
                                  style={{ padding: '5px 10px', fontSize: '12px' }}
                                >
                                  3. Đang giao hàng (delivering)
                                </button>
                              )}

                              {(o.ghn_status === 'picked' ||
                                o.ghn_status === 'delivering' ||
                                o.ghn_status === 'delivery_fail') && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleSimulateGHNWebhook(o.id, 'delivered')}
                                    style={{
                                      backgroundColor: '#EEF2EC',
                                      color: '#4A6344',
                                      border: '1px solid #C8D8C4',
                                      padding: '5px 11px',
                                      borderRadius: '8px',
                                      fontSize: '12px',
                                      fontWeight: 600,
                                      cursor: 'pointer'
                                    }}
                                  >
                                    4. Giao thành công (delivered)
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleSimulateGHNWebhook(o.id, 'delivery_fail')}
                                    style={{
                                      backgroundColor: '#F7EFE6',
                                      color: '#8C5A2B',
                                      border: '1px solid #E5CEB5',
                                      padding: '5px 10px',
                                      borderRadius: '8px',
                                      fontSize: '12px',
                                      fontWeight: 600,
                                      cursor: 'pointer'
                                    }}
                                  >
                                    Giao thất bại
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleSimulateGHNWebhook(o.id, 'cancel')}
                                style={{
                                  backgroundColor: '#F7ECEC',
                                  color: '#8C3B3B',
                                  border: '1px solid #E5C5C5',
                                  padding: '5px 10px',
                                  borderRadius: '8px',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  cursor: 'pointer'
                                }}
                              >
                                Hủy vận đơn
                              </button>
                            </div>
                          )}

                          {o.status === 'DELIVERED' && (
                            <span style={{ color: '#4A6344', fontSize: '13px', fontWeight: 600 }}>
                              Đơn hàng đã giao thành công và đồng bộ khách hàng.
                            </span>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ color: '#6E655D', fontSize: '12.5px' }}>Trạng thái hệ thống:</span>
                          <select
                            disabled={isBusy}
                            value={o.status}
                            onChange={(e) => handleStatusUpdate(o.id, e.target.value)}
                            className="lg-select"
                            style={{ width: 'auto', padding: '7px 12px', fontSize: '12.5px', fontWeight: 600 }}
                          >
                            <option value="PENDING">Chờ thanh toán (giữ chỗ)</option>
                            <option value="PAID">Đã thanh toán (chờ giao)</option>
                            <option value="SHIPPING">Đang vận chuyển (trừ kho)</option>
                            <option value="DELIVERED">Đã giao thành công</option>
                            <option value="CANCELLED">Đã hủy</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ===================================================================== */}
        {/* TAB 3: NHẬP HÀNG VÀO KHO VÀ SỔ SÁCH LỊCH SỬ NHẬP HÀNG                 */}
        {/* ===================================================================== */}
        {activeTab === 'import' && (
          <div className="lg-animate-in" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            <div className="lg-surface-card">
              <h2 style={{ color: '#2C2621', marginTop: 0, marginBottom: '6px', fontSize: '18px', fontWeight: 700 }}>
                Lập phiếu nhập hàng vào kho và ghi sổ hóa đơn VAT
              </h2>
              <p style={{ color: '#6E655D', margin: '0 0 18px 0', fontSize: '13.5px' }}>
                Cập nhật số lượng nhập kho trực tiếp cho sản phẩm hiện hữu hoặc khởi tạo mã sản phẩm mới kèm chứng từ thuế.
              </p>

              <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setImportMode('EXISTING')}
                  style={{
                    flex: 1,
                    minWidth: '240px',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: importMode === 'EXISTING' ? '1.5px solid #2C2621' : '1px solid #EAE4DC',
                    backgroundColor: importMode === 'EXISTING' ? '#F3EFEA' : '#FAF8F5',
                    color: importMode === 'EXISTING' ? '#2C2621' : '#6E655D',
                    fontWeight: 600,
                    fontSize: '13.5px',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  Nhập thêm hàng đã có trong hệ thống
                </button>

                <button
                  type="button"
                  onClick={() => setImportMode('NEW')}
                  style={{
                    flex: 1,
                    minWidth: '240px',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: importMode === 'NEW' ? '1.5px solid #8C6D53' : '1px solid #EAE4DC',
                    backgroundColor: importMode === 'NEW' ? '#F3EFEA' : '#FAF8F5',
                    color: importMode === 'NEW' ? '#2C2621' : '#6E655D',
                    fontWeight: 600,
                    fontSize: '13.5px',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  Nhập mặt hàng hoàn toàn mới
                </button>
              </div>

              <form onSubmit={handleImportSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {importMode === 'EXISTING' ? (
                  <div>
                    <label style={{ display: 'block', color: '#2C2621', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                      Chọn mặt hàng có sẵn cần nhập thêm:
                    </label>
                    <select
                      value={selectedProductId}
                      onChange={(e) => {
                        setSelectedProductId(e.target.value);
                        const found = inventory.find((i) => i.id === e.target.value);
                        if (found && found.cost_price) setCostPrice(found.cost_price);
                      }}
                      className="lg-select"
                      style={{ fontWeight: 600 }}
                    >
                      {inventory.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} — Danh mục: {item.category} | Tồn hiện tại: {item.stock_quantity} cái
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
                    <div>
                      <label style={{ display: 'block', color: '#2C2621', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                        Tên sản phẩm mới nhập kho:
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ví dụ: Ghế thư giãn Bắc Âu GH_SD#01"
                        value={newProductName}
                        onChange={(e) => setNewProductName(e.target.value)}
                        className="lg-input"
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', color: '#2C2621', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                        Danh mục hàng hóa:
                      </label>
                      <select
                        value={newProductCategory}
                        onChange={(e) => setNewProductCategory(e.target.value)}
                        className="lg-select"
                      >
                        {PRODUCT_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: '16px',
                    backgroundColor: '#F3EFEA',
                    padding: '18px',
                    borderRadius: '12px',
                    border: '1px solid #EAE4DC'
                  }}
                >
                  <div>
                    <label style={{ display: 'block', color: '#2C2621', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                      Số lượng nhập thêm:
                    </label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={importQuantity}
                      onChange={(e) => setImportQuantity(Number(e.target.value))}
                      className="lg-input"
                      style={{ backgroundColor: '#FFFFFF' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', color: '#2C2621', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                      Giá vốn nhập/cái (chưa VAT):
                    </label>
                    <input
                      type="number"
                      required
                      placeholder="800000"
                      value={costPrice}
                      onChange={(e) => setCostPrice(e.target.value)}
                      className="lg-input"
                      style={{ backgroundColor: '#FFFFFF', fontWeight: 600 }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', color: '#2C2621', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                      Thuế suất VAT mua vào (%):
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={vatRate}
                      onChange={(e) => setVatRate(Number(e.target.value))}
                      className="lg-input"
                      style={{ backgroundColor: '#FFFFFF', fontWeight: 600 }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', color: '#2C2621', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                      Số hóa đơn GTGT nhập kho:
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="HDGTGT-2026-015"
                      value={invoiceNumber}
                      onChange={(e) => setInvoiceNumber(e.target.value)}
                      className="lg-input"
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', color: '#2C2621', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                      Tên nhà cung cấp:
                    </label>
                    <input
                      type="text"
                      required
                      value={supplierName}
                      onChange={(e) => setSupplierName(e.target.value)}
                      className="lg-input"
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', color: '#2C2621', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                      Mã số thuế nhà cung cấp:
                    </label>
                    <input
                      type="text"
                      required
                      value={supplierTaxCode}
                      onChange={(e) => setSupplierTaxCode(e.target.value)}
                      className="lg-input"
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', color: '#2C2621', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
                    Ghi chú lô hàng / người giao nhận:
                  </label>
                  <input
                    type="text"
                    placeholder="Ví dụ: Nhập bổ sung lô hàng tháng 12, kiểm đếm đủ..."
                    value={importNote}
                    onChange={(e) => setImportNote(e.target.value)}
                    className="lg-input"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingImport}
                  className="lg-btn-primary"
                  style={{ padding: '13px 20px', fontSize: '14px', marginTop: '4px' }}
                >
                  {submittingImport ? 'Đang ghi sổ kho...' : 'Xác nhận nhập kho và lưu sổ sách'}
                </button>
              </form>
            </div>

            <div className="lg-surface-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '18px',
                  flexWrap: 'wrap',
                  gap: '12px'
                }}
              >
                <h2 style={{ color: '#2C2621', margin: 0, fontSize: '17px', fontWeight: 700 }}>
                  Sổ sách lịch sử nhập kho và hóa đơn mua vào ({importHistory.length} phiếu)
                </h2>
                <button type="button" onClick={fetchImportHistory} className="lg-btn-secondary">
                  <RefreshCw size={15} strokeWidth={1.6} />
                  <span>Làm mới sổ sách</span>
                </button>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table className="lg-table">
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Số hóa đơn</th>
                      <th>Loại nhập</th>
                      <th>Mặt hàng</th>
                      <th>Số lượng</th>
                      <th>Tiền hàng (chưa VAT)</th>
                      <th>Thuế VAT</th>
                      <th>Tổng thanh toán</th>
                      <th>Nhà cung cấp (MST)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importHistory.length === 0 ? (
                      <tr>
                        <td colSpan="9" style={{ textAlign: 'center', padding: '36px', color: '#9A9086' }}>
                          Chưa có phiếu nhập kho nào được ghi nhận.
                        </td>
                      </tr>
                    ) : (
                      importHistory.map((rec) => (
                        <tr key={rec.id}>
                          <td style={{ color: '#6E655D', fontSize: '12.5px' }}>{rec.created_at}</td>
                          <td style={{ color: '#8C6D53', fontWeight: 700 }}>{rec.invoice_number}</td>
                          <td>
                            {rec.import_type === 'RESTOCK' ? (
                              <span
                                style={{
                                  backgroundColor: '#EEF2EC',
                                  color: '#4A6344',
                                  border: '1px solid #D5E0D2',
                                  padding: '3px 9px',
                                  borderRadius: '999px',
                                  fontWeight: 600,
                                  fontSize: '11.5px'
                                }}
                              >
                                Nhập thêm
                              </span>
                            ) : (
                              <span
                                style={{
                                  backgroundColor: '#E6DDD0',
                                  color: '#5C4D3C',
                                  border: '1px solid #D6C8B8',
                                  padding: '3px 9px',
                                  borderRadius: '999px',
                                  fontWeight: 600,
                                  fontSize: '11.5px'
                                }}
                              >
                                Hàng mới
                              </span>
                            )}
                          </td>
                          <td style={{ color: '#2C2621', fontWeight: 600 }}>{rec.product_name}</td>
                          <td style={{ color: '#4A6344', fontWeight: 700 }}>+{rec.quantity}</td>
                          <td>{rec.import_cost_before_tax.toLocaleString('vi-VN')} VNĐ</td>
                          <td style={{ color: '#6E655D' }}>
                            {rec.vat_amount.toLocaleString('vi-VN')} VNĐ ({rec.vat_rate}%)
                          </td>
                          <td style={{ color: '#2C2621', fontWeight: 700 }}>
                            {rec.total_amount.toLocaleString('vi-VN')} VNĐ
                          </td>
                          <td>
                            <div style={{ fontWeight: 600, color: '#2C2621' }}>{rec.supplier_name}</div>
                            <div style={{ fontSize: '11.5px', color: '#9A9086' }}>MST: {rec.supplier_tax_code}</div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {toast && <div className={`lg-toast ${toast.type === 'error' ? 'error' : ''}`}>{toast.message}</div>}
    </div>
  );
}