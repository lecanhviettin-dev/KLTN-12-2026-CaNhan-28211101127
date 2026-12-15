import React, { useState, useEffect } from 'react';
import axiosClient from '../api/axiosClient';
import { X, RefreshCw } from 'lucide-react';

const CATEGORIES = [
  { id: 'SOFA', name: 'Sofa & Ghế Thư Giãn' },
  { id: 'BAN', name: 'Bàn Trà & Bàn Ăn' },
  { id: 'GHE', name: 'Ghế Đơn & Ghế Ăn' },
  { id: 'TU', name: 'Tủ & Kệ Trang Trí' },
  { id: 'DEN', name: 'Đèn Treo & Chiếu Sáng' }
];

const STYLES = [
  { id: 'MINIMALIST', name: 'Minimalist (Tối giản)' },
  { id: 'JAPANDI', name: 'Japandi (Nhật & Bắc Âu)' },
  { id: 'MODERN', name: 'Modern (Hiện đại)' },
  { id: 'SCANDINAVIAN', name: 'Scandinavian (Bắc Âu)' },
  { id: 'INDUSTRIAL', name: 'Industrial (Công nghiệp)' }
];

export default function AdminDashboard() {
  const [activeStep, setActiveStep] = useState('import'); // 'import', 'publish', 'manage'
  const [draftProducts, setDraftProducts] = useState([]);
  const [allProducts, setAllProducts] = useState([]);
  const [loadingAll, setLoadingAll] = useState(false);

  // Toast & Confirm Modal thay thế alert/confirm mặc định
  const [toast, setToast] = useState(null); // { message, type: 'success' | 'error' }
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState(null); // { id, name }

  // BƯỚC 1: Form Nhập Kho & Hóa Đơn Thuế
  const [importName, setImportName] = useState('');
  const [importCategory, setImportCategory] = useState('SOFA');
  const [importQuantity, setImportQuantity] = useState(10);
  const [importWeight, setImportWeight] = useState(3000);
  const [costPrice, setCostPrice] = useState('');
  const [vatRate, setVatRate] = useState(8.0);
  const [supplierName, setSupplierName] = useState('Công ty Cung ứng Nội thất');
  const [supplierTaxCode, setSupplierTaxCode] = useState('0401990989');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [description, setDescription] = useState('');
  const [submittingImport, setSubmittingImport] = useState(false);

  // BƯỚC 2: Form Đăng Bán
  const [selectedDraftId, setSelectedDraftId] = useState('');
  const [salePrice, setSalePrice] = useState('');
  const [styleTag, setStyleTag] = useState('MINIMALIST');
  const [publishWeight, setPublishWeight] = useState(3000);
  const [productFile, setProductFile] = useState(null);
  const [submittingPublish, setSubmittingPublish] = useState(false);

  // MODAL CHỈNH SỬA SẢN PHẨM
  const [editingProduct, setEditingProduct] = useState(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('SOFA');
  const [editStyleTag, setEditStyleTag] = useState('MINIMALIST');
  const [editPrice, setEditPrice] = useState('');
  const [editCostPrice, setEditCostPrice] = useState('');
  const [editStock, setEditStock] = useState(10);
  const [editWeight, setEditWeight] = useState(3000);
  const [editStatus, setEditStatus] = useState('PUBLISHED');
  const [editDescription, setEditDescription] = useState('');
  const [editFile, setEditFile] = useState(null);
  const [submittingEdit, setSubmittingEdit] = useState(false);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3600);
  };

  const fetchDrafts = async () => {
    try {
      const res = await axiosClient.get('/admin/draft-products');
      if (res.data?.success) {
        setDraftProducts(res.data.data);
        if (res.data.data.length > 0 && !selectedDraftId) {
          const first = res.data.data[0];
          setSelectedDraftId(first.id);
          setSalePrice(first.cost_price * 1.35);
          setPublishWeight(first.weight || 3000);
        }
      }
    } catch (err) {
      console.error('Lỗi nạp sản phẩm DRAFT:', err);
    }
  };

  const fetchAllProducts = async () => {
    setLoadingAll(true);
    try {
      const res = await axiosClient.get('/products');
      if (res.data?.success) {
        setAllProducts(res.data.data);
      }
    } catch (err) {
      console.error('Lỗi nạp tất cả sản phẩm:', err);
    } finally {
      setLoadingAll(false);
    }
  };

  useEffect(() => {
    fetchDrafts();
    if (activeStep === 'manage') {
      fetchAllProducts();
    }
  }, [activeStep]);

  // Xử lý BƯỚC 1: Nhập Kho
  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (!importName || !costPrice || !importQuantity) {
      showToast('Vui lòng nhập Tên sản phẩm, Số lượng nhập kho và Giá vốn.', 'error');
      return;
    }

    const safeWeight = Math.max(1, Number(importWeight) || 3000);

    setSubmittingImport(true);
    try {
      const res = await axiosClient.post('/admin/import-goods', {
        name: importName,
        category: importCategory,
        quantity: Number(importQuantity),
        weight: safeWeight,
        cost_price: Number(costPrice),
        vat_rate: Number(vatRate),
        supplier_name: supplierName,
        supplier_tax_code: supplierTaxCode,
        invoice_number: invoiceNumber,
        description: description
      });

      if (res.data?.success) {
        showToast(res.data.message, 'success');
        setImportName('');
        setCostPrice('');
        setImportWeight(3000);
        setInvoiceNumber('');
        setDescription('');
        fetchDrafts();
        setActiveStep('publish');
      }
    } catch (err) {
      showToast('Lỗi nhập kho: ' + (err.response?.data?.detail || err.message), 'error');
    } finally {
      setSubmittingImport(false);
    }
  };

  // Xử lý BƯỚC 2: Niêm Yết & Đăng Bán
  const handlePublishSubmit = async (e) => {
    e.preventDefault();
    if (!selectedDraftId || !salePrice || !productFile) {
      showToast('Vui lòng chọn Sản phẩm từ kho, nhập Giá bán lẻ và tải Ảnh sản phẩm.', 'error');
      return;
    }

    const safeWeight = Math.max(1, Number(publishWeight) || 3000);

    setSubmittingPublish(true);
    const formData = new FormData();
    formData.append('price', salePrice);
    formData.append('style_tag', styleTag);
    formData.append('weight', safeWeight);
    formData.append('file', productFile);

    try {
      const res = await axiosClient.post(`/admin/publish-product/${selectedDraftId}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.success) {
        showToast(res.data.message, 'success');
        setSelectedDraftId('');
        setSalePrice('');
        setPublishWeight(3000);
        setProductFile(null);
        fetchDrafts();
        setActiveStep('manage');
      }
    } catch (err) {
      showToast('Lỗi đăng bán sản phẩm: ' + (err.response?.data?.detail || err.message), 'error');
    } finally {
      setSubmittingPublish(false);
    }
  };

  // Mở Modal Chỉnh Sửa
  const openEditModal = (product) => {
    setEditingProduct(product);
    setEditName(product.name || '');
    setEditCategory(product.category || 'SOFA');
    setEditStyleTag(product.style_tag || 'MINIMALIST');
    setEditPrice(product.price || 0);
    setEditCostPrice(product.cost_price || 0);
    setEditStock(product.stock_quantity || 10);
    setEditWeight(product.weight || 3000);
    setEditStatus(product.status || 'PUBLISHED');
    setEditDescription(product.description || '');
    setEditFile(null);
  };

  // Xử lý Cập Nhật Chỉnh Sửa Sản Phẩm
  const handleUpdateProductSubmit = async (e) => {
    e.preventDefault();
    if (!editingProduct) return;

    const safeWeight = Math.max(1, Number(editWeight) || 3000);

    setSubmittingEdit(true);
    const formData = new FormData();
    formData.append('name', editName);
    formData.append('category', editCategory);
    formData.append('style_tag', editStyleTag);
    formData.append('price', editPrice);
    formData.append('cost_price', editCostPrice);
    formData.append('stock_quantity', editStock);
    formData.append('weight', safeWeight);
    formData.append('status', editStatus);
    formData.append('description', editDescription);
    if (editFile) {
      formData.append('file', editFile);
    }

    try {
      const res = await axiosClient.put(`/admin/products/${editingProduct.id}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.success) {
        showToast(res.data.message, 'success');
        setEditingProduct(null);
        fetchAllProducts();
      }
    } catch (err) {
      showToast('Lỗi cập nhật sản phẩm: ' + (err.response?.data?.detail || err.message), 'error');
    } finally {
      setSubmittingEdit(false);
    }
  };

  // Xử lý Xóa Sản Phẩm
  const confirmDeleteProduct = async () => {
    if (!confirmDeleteTarget) return;
    const { id } = confirmDeleteTarget;
    setConfirmDeleteTarget(null);

    try {
      const res = await axiosClient.delete(`/admin/products/${id}`);
      if (res.data?.success) {
        showToast(res.data.message, 'success');
        fetchAllProducts();
      }
    } catch (err) {
      showToast(
        'Lỗi khi xóa sản phẩm khỏi hệ thống: ' +
          (err.response?.data?.detail || err.message || 'Vui lòng thử lại.'),
        'error'
      );
    }
  };

  return (
    <>
      <style>{`
        .fc-admin-wrap {
          max-width: 1220px;
          margin: 0 auto;
          padding: 32px 24px 64px;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          animation: fcAdminFadeUp 0.4s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        @keyframes fcAdminFadeUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes fcAdminShimmer {
          0% { background-position: -600px 0; }
          100% { background-position: 600px 0; }
        }

        @keyframes fcAdminToastIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .fc-admin-kicker {
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #8C6D53;
          margin-bottom: 6px;
        }

        .fc-admin-title {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 30px;
          font-weight: 600;
          color: #2C2621;
          margin: 0;
          line-height: 1.2;
        }

        .fc-admin-subtitle {
          color: #6E655D;
          font-size: 13.5px;
          margin: 6px 0 0;
        }

        /* Stepper Tabs */
        .fc-admin-steps {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 16px;
          margin: 28px 0;
        }

        .fc-step-card {
          padding: 18px 20px;
          border-radius: 14px;
          border: 1px solid #EAE4DC;
          background-color: #FFFFFF;
          text-align: left;
          cursor: pointer;
          display: flex;
          align-items: flex-start;
          gap: 14px;
          transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1),
                      background-color 0.2s ease,
                      border-color 0.2s ease,
                      box-shadow 0.25s ease;
        }

        .fc-step-card:hover {
          transform: translateY(-2px);
          border-color: #C9BEB0;
          box-shadow: 0 10px 24px rgba(44, 38, 33, 0.05);
        }

        .fc-step-card.active {
          background-color: #F3EFEA;
          border-color: #8C6D53;
          box-shadow: 0 8px 20px rgba(44, 38, 33, 0.05);
        }

        .fc-step-num {
          width: 30px;
          height: 30px;
          border-radius: 50%;
          background-color: #F3EFEA;
          border: 1px solid #DFD7CC;
          color: #6E655D;
          font-size: 12.5px;
          font-weight: 600;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          margin-top: 2px;
          transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;
        }

        .fc-step-card.active .fc-step-num {
          background-color: #2C2621;
          border-color: #2C2621;
          color: #FAF8F5;
        }

        .fc-step-title {
          font-size: 13.5px;
          font-weight: 600;
          color: #2C2621;
          margin-bottom: 3px;
        }

        .fc-step-desc {
          font-size: 12px;
          color: #6E655D;
        }

        /* Panels & Forms */
        .fc-admin-panel {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 18px;
          padding: 30px 32px;
          box-shadow: 0 8px 28px rgba(44, 38, 33, 0.03);
          animation: fcAdminFadeUp 0.35s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-panel-heading {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 22px;
          font-weight: 600;
          color: #2C2621;
          margin: 0 0 20px;
          padding-bottom: 14px;
          border-bottom: 1px solid #EAE4DC;
        }

        .fc-field-label {
          display: block;
          font-size: 12.5px;
          font-weight: 600;
          color: #5C4D3C;
          margin-bottom: 6px;
        }

        .fc-input,
        .fc-select,
        .fc-textarea {
          width: 100%;
          padding: 10px 13px;
          border-radius: 10px;
          border: 1px solid #DFD7CC;
          background-color: #FAF8F5;
          color: #2C2621;
          font-size: 13.5px;
          font-family: inherit;
          box-sizing: border-box;
          outline: none;
          transition: border-color 0.2s ease, background-color 0.2s ease;
        }

        .fc-input:focus,
        .fc-select:focus,
        .fc-textarea:focus {
          border-color: #8C6D53;
          background-color: #FFFFFF;
        }

        .fc-sub-box {
          background-color: #F3EFEA;
          border: 1px solid #EAE4DC;
          border-radius: 14px;
          padding: 18px 20px;
        }

        .fc-sub-box .fc-input {
          background-color: #FFFFFF;
        }

        .fc-btn-primary {
          background-color: #2C2621;
          color: #FAF8F5;
          border: none;
          padding: 13px 22px;
          border-radius: 10px;
          font-size: 13.5px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.2s ease, transform 0.15s ease, opacity 0.2s ease;
        }

        .fc-btn-primary:hover:not(:disabled) {
          background-color: #433A33;
        }

        .fc-btn-primary:active:not(:disabled) {
          transform: scale(0.985);
        }

        .fc-btn-primary:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .fc-btn-secondary {
          background-color: #F3EFEA;
          color: #2C2621;
          border: 1px solid #DFD7CC;
          padding: 8px 14px;
          border-radius: 9px;
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          transition: background-color 0.2s ease, border-color 0.2s ease;
        }

        .fc-btn-secondary:hover {
          background-color: #EFE9E0;
          border-color: #C9BEB0;
        }

        /* Table */
        .fc-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;
        }

        .fc-table thead tr {
          background-color: #F3EFEA;
          border-bottom: 1px solid #EAE4DC;
        }

        .fc-table th {
          padding: 12px 14px;
          font-size: 11.5px;
          font-weight: 600;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: #6E655D;
          text-align: left;
        }

        .fc-table tbody tr {
          border-bottom: 1px solid #EAE4DC;
          transition: background-color 0.2s ease;
        }

        .fc-table tbody tr:hover {
          background-color: #FAF8F5;
        }

        .fc-table td {
          padding: 13px 14px;
          color: #2C2621;
        }

        .fc-badge-cat {
          display: inline-block;
          background-color: #EEF2EC;
          color: #4A6344;
          border: 1px solid #D5E0D2;
          padding: 3px 9px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 600;
        }

        .fc-badge-style {
          display: inline-block;
          background-color: #E6DDD0;
          color: #5C4D3C;
          padding: 3px 9px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 500;
        }

        .fc-btn-edit {
          background-color: #F3EFEA;
          color: #2C2621;
          border: 1px solid #DFD7CC;
          padding: 6px 12px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.2s ease, border-color 0.2s ease;
        }

        .fc-btn-edit:hover {
          background-color: #E6DDD0;
          border-color: #C9BEB0;
        }

        .fc-btn-delete {
          background-color: #FAF3F2;
          color: #9E3B33;
          border: 1px solid #EBD3D0;
          padding: 6px 12px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.2s ease, border-color 0.2s ease;
        }

        .fc-btn-delete:hover {
          background-color: #F4E4E2;
          border-color: #DCAFA9;
        }

        /* Skeleton */
        .fc-skeleton-row {
          height: 16px;
          border-radius: 999px;
          background: linear-gradient(90deg, #F3EFEA 25%, #FAF8F5 50%, #F3EFEA 75%);
          background-size: 1200px 100%;
          animation: fcAdminShimmer 1.4s infinite linear;
        }

        /* Modals */
        .fc-modal-backdrop {
          position: fixed;
          inset: 0;
          background-color: rgba(44, 38, 33, 0.55);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1200;
          padding: 20px;
        }

        .fc-modal-card {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 18px;
          padding: 26px 28px;
          width: 660px;
          max-width: 100%;
          max-height: 90vh;
          overflow-y: auto;
          box-shadow: 0 22px 50px rgba(44, 38, 33, 0.2);
          animation: fcAdminFadeUp 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-admin-toast {
          position: fixed;
          bottom: 24px;
          right: 24px;
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #8C6D53;
          padding: 12px 18px;
          border-radius: 12px;
          font-size: 13.5px;
          box-shadow: 0 14px 32px rgba(44, 38, 33, 0.2);
          z-index: 1400;
          max-width: 380px;
          animation: fcAdminToastIn 0.25s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-admin-toast.error {
          background-color: #7A2E27;
          border-color: #B85D55;
        }

        @media (max-width: 900px) {
          .fc-admin-steps {
            grid-template-columns: 1fr;
          }
          .fc-grid-4,
          .fc-grid-3,
          .fc-grid-2 {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>

      {toast && (
        <div className={`fc-admin-toast ${toast.type === 'error' ? 'error' : ''}`} role="status">
          {toast.message}
        </div>
      )}

      <div className="fc-admin-wrap">
        <div>
          <div className="fc-admin-kicker">Furniture AI Store · Hệ thống vận hành</div>
          <h2 className="fc-admin-title">Bảng điều hành quản trị hàng hóa, kê khai thuế</h2>
          <p className="fc-admin-subtitle">
            Quy trình tiêu chuẩn: Nhập kho &amp; khai báo VAT mua vào → Định giá &amp; niêm yết AI → Quản lý danh mục bán lẻ
          </p>
        </div>

        {/* THANH CHUYỂN BƯỚC */}
        <div className="fc-admin-steps">
          <button
            type="button"
            onClick={() => setActiveStep('import')}
            className={`fc-step-card ${activeStep === 'import' ? 'active' : ''}`}
          >
            <span className="fc-step-num">1</span>
            <div>
              <div className="fc-step-title">Nhập kho &amp; khai thuế</div>
              <div className="fc-step-desc">Lập phiếu nhập &amp; hóa đơn VAT mua vào</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveStep('publish')}
            className={`fc-step-card ${activeStep === 'publish' ? 'active' : ''}`}
          >
            <span className="fc-step-num">2</span>
            <div>
              <div className="fc-step-title">Đăng bán lên store ({draftProducts.length})</div>
              <div className="fc-step-desc">Định giá bán lẻ, trích xuất Vector AI &amp; niêm yết</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveStep('manage')}
            className={`fc-step-card ${activeStep === 'manage' ? 'active' : ''}`}
          >
            <span className="fc-step-num">3</span>
            <div>
              <div className="fc-step-title">Danh sách &amp; sửa / xóa</div>
              <div className="fc-step-desc">Quản lý tồn kho, trọng lượng &amp; giá bán lẻ</div>
            </div>
          </button>
        </div>

        {/* BƯỚC 1: FORM NHẬP KHO & KHAI BÁO THUẾ */}
        {activeStep === 'import' && (
          <div className="fc-admin-panel">
            <h3 className="fc-panel-heading">Lập phiếu nhập kho, khai báo hóa đơn GTGT mua vào</h3>

            <form onSubmit={handleImportSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div className="fc-grid-2" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '16px' }}>
                <div>
                  <label className="fc-field-label">Tên sản phẩm nhập kho</label>
                  <input
                    type="text"
                    required
                    placeholder="Ví dụ: Bàn trà Japandi LT_JP#01"
                    value={importName}
                    onChange={(e) => setImportName(e.target.value)}
                    className="fc-input"
                  />
                </div>

                <div>
                  <label className="fc-field-label">Danh mục hàng hóa</label>
                  <select
                    value={importCategory}
                    onChange={(e) => setImportCategory(e.target.value)}
                    className="fc-select"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div
                className="fc-sub-box fc-grid-4"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px' }}
              >
                <div>
                  <label className="fc-field-label">Số lượng nhập kho</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={importQuantity}
                    onChange={(e) => setImportQuantity(Number(e.target.value))}
                    className="fc-input"
                  />
                </div>

                <div>
                  <label className="fc-field-label">Cân nặng đóng gói (gram)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    placeholder="3000"
                    value={importWeight}
                    onChange={(e) => setImportWeight(e.target.value)}
                    className="fc-input"
                    style={{ fontWeight: 600 }}
                  />
                  <span style={{ display: 'block', fontSize: '11.5px', color: '#6E655D', marginTop: '5px' }}>
                    ≈ {(Math.max(0, Number(importWeight) || 0) / 1000).toFixed(2)} kg (Tính cước GHN ngầm)
                  </span>
                </div>

                <div>
                  <label className="fc-field-label">Giá vốn/cái (Chưa thuế)</label>
                  <input
                    type="number"
                    required
                    placeholder="800000"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="fc-input"
                    style={{ color: '#4A6344', fontWeight: 600 }}
                  />
                </div>

                <div>
                  <label className="fc-field-label">Thuế suất VAT mua vào (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={vatRate}
                    onChange={(e) => setVatRate(Number(e.target.value))}
                    className="fc-input"
                    style={{ color: '#735740', fontWeight: 600 }}
                  />
                </div>
              </div>

              <div className="fc-grid-3" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '16px' }}>
                <div>
                  <label className="fc-field-label">Số hóa đơn GTGT mua vào</label>
                  <input
                    type="text"
                    placeholder="HDGTGT-2026-010"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="fc-input"
                  />
                </div>

                <div>
                  <label className="fc-field-label">Tên nhà cung cấp</label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="fc-input"
                  />
                </div>

                <div>
                  <label className="fc-field-label">Mã số thuế nhà cung cấp</label>
                  <input
                    type="text"
                    value={supplierTaxCode}
                    onChange={(e) => setSupplierTaxCode(e.target.value)}
                    className="fc-input"
                  />
                </div>
              </div>

              <div>
                <label className="fc-field-label">Ghi chú phiếu nhập kho</label>
                <textarea
                  rows="2"
                  placeholder="Ghi chú thêm quy cách đóng gói, lô hàng..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="fc-textarea"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
                <button type="submit" disabled={submittingImport} className="fc-btn-primary">
                  {submittingImport
                    ? 'Đang lưu kho & hóa đơn thuế...'
                    : 'Xác Nhận Nhập Kho & Kê Khai Thuế Mua Vào'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* BƯỚC 2: FORM ĐĂNG BÁN SẢN PHẨM */}
        {activeStep === 'publish' && (
          <div className="fc-admin-panel">
            <h3 className="fc-panel-heading">
              Định giá bán lẻ, tải ảnh - Trích xuất vector AI để đăng bán
            </h3>

            {draftProducts.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '48px 20px', color: '#6E655D' }}>
                <p style={{ margin: '0 0 16px', fontSize: '14px' }}>
                  Hiện không có sản phẩm nào trong kho chờ đăng bán.
                </p>
                <button type="button" onClick={() => setActiveStep('import')} className="fc-btn-primary">
                  + Nhập hàng mới ngay
                </button>
              </div>
            ) : (
              <form onSubmit={handlePublishSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                <div>
                  <label className="fc-field-label">Chọn sản phẩm từ kho chờ (DRAFT)</label>
                  <select
                    value={selectedDraftId}
                    onChange={(e) => {
                      setSelectedDraftId(e.target.value);
                      const selectedItem = draftProducts.find((d) => d.id === e.target.value);
                      if (selectedItem) {
                        setSalePrice(selectedItem.cost_price * 1.35);
                        setPublishWeight(selectedItem.weight || 3000);
                      }
                    }}
                    className="fc-select"
                    style={{ fontWeight: 600 }}
                  >
                    {draftProducts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} · Danh mục: {d.category} · Kho: {d.stock_quantity} · Nặng:{' '}
                        {Number(d.weight || 3000).toLocaleString('vi-VN')}g · Giá gốc:{' '}
                        {Number(d.cost_price).toLocaleString('vi-VN')} VNĐ
                      </option>
                    ))}
                  </select>
                </div>

                <div className="fc-grid-3" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '16px' }}>
                  <div>
                    <label className="fc-field-label">Giá bán lẻ niêm yết (VNĐ)</label>
                    <input
                      type="number"
                      required
                      placeholder="1200000"
                      value={salePrice}
                      onChange={(e) => setSalePrice(e.target.value)}
                      className="fc-input"
                      style={{ color: '#735740', fontWeight: 700, fontSize: '15px' }}
                    />
                  </div>

                  <div>
                    <label className="fc-field-label">Cân nặng tính ship GHN (gram)</label>
                    <input
                      type="number"
                      min="1"
                      required
                      placeholder="3000"
                      value={publishWeight}
                      onChange={(e) => setPublishWeight(e.target.value)}
                      className="fc-input"
                      style={{ fontWeight: 600, fontSize: '15px' }}
                    />
                    <span style={{ display: 'block', fontSize: '11.5px', color: '#6E655D', marginTop: '5px' }}>
                      ≈ {(Math.max(0, Number(publishWeight) || 0) / 1000).toFixed(2)} kg (Ẩn với khách hàng)
                    </span>
                  </div>

                  <div>
                    <label className="fc-field-label">Phong cách thiết kế</label>
                    <select
                      value={styleTag}
                      onChange={(e) => setStyleTag(e.target.value)}
                      className="fc-select"
                    >
                      {STYLES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="fc-sub-box">
                  <label className="fc-field-label">Hình ảnh sản phẩm (AI tự động quét Vector nhận diện)</label>
                  <input
                    type="file"
                    accept="image/*"
                    required
                    onChange={(e) => setProductFile(e.target.files[0])}
                    style={{ color: '#2C2621', fontSize: '13px', marginTop: '4px' }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
                  <button type="submit" disabled={submittingPublish} className="fc-btn-primary">
                    {submittingPublish
                      ? 'AI đang phân tích Vector & niêm yết...'
                      : 'Đăng Bán Sản Phẩm Lên Storefront'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* TAB 3: DANH SÁCH & CHỈNH SỬA / XÓA SẢN PHẨM */}
        {activeStep === 'manage' && (
          <div className="fc-admin-panel">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '20px',
                paddingBottom: '14px',
                borderBottom: '1px solid #EAE4DC',
                gap: '12px',
                flexWrap: 'wrap'
              }}
            >
              <h3
                style={{
                  fontFamily: "'Be Vietnam Pro', 'Segoe UI', sans-serif",
                  fontSize: '22px',
                  fontWeight: 600,
                  color: '#2C2621',
                  margin: 0
                }}
              >
                Danh sách sản phẩm trong hệ thống ({allProducts.length})
              </h3>
              <button type="button" onClick={fetchAllProducts} className="fc-btn-secondary">
                <RefreshCw size={14} strokeWidth={1.6} />
                <span>Làm mới dữ liệu</span>
              </button>
            </div>

            {loadingAll ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px 0' }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <div key={n} className="fc-skeleton-row" style={{ width: `${100 - n * 4}%` }} />
                ))}
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="fc-table">
                  <thead>
                    <tr>
                      <th>Tên sản phẩm</th>
                      <th>Danh mục</th>
                      <th>Phong cách</th>
                      <th>Cân nặng</th>
                      <th>Giá vốn</th>
                      <th>Giá bán lẻ</th>
                      <th>Tồn kho</th>
                      <th style={{ textAlign: 'center' }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allProducts.map((p) => {
                      const weightGram = Number(p.weight || 3000);
                      return (
                        <tr key={p.id}>
                          <td style={{ fontWeight: 600 }}>{p.name}</td>
                          <td>
                            <span className="fc-badge-cat">{p.category || 'SOFA'}</span>
                          </td>
                          <td>
                            <span className="fc-badge-style">{p.style_tag || 'MINIMALIST'}</span>
                          </td>
                          <td style={{ color: '#6E655D', fontWeight: 500 }}>
                            {weightGram.toLocaleString('vi-VN')}g ({(weightGram / 1000).toFixed(1)}kg)
                          </td>
                          <td style={{ color: '#6E655D' }}>
                            {Number(p.cost_price || 0).toLocaleString('vi-VN')} VNĐ
                          </td>
                          <td style={{ color: '#735740', fontWeight: 700 }}>
                            {Number(p.price || 0).toLocaleString('vi-VN')} VNĐ
                          </td>
                          <td style={{ fontWeight: 600 }}>{p.stock_quantity || 10} cái</td>
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                              <button
                                type="button"
                                onClick={() => openEditModal(p)}
                                className="fc-btn-edit"
                              >
                                Sửa
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTarget({ id: p.id, name: p.name })}
                                className="fc-btn-delete"
                              >
                                Xóa
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* MODAL CHỈNH SỬA SẢN PHẨM */}
        {editingProduct && (
          <div className="fc-modal-backdrop" onClick={() => setEditingProduct(null)}>
            <div className="fc-modal-card" onClick={(e) => e.stopPropagation()}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '18px',
                  borderBottom: '1px solid #EAE4DC',
                  paddingBottom: '12px'
                }}
              >
                <div>
                  <div className="fc-admin-kicker" style={{ marginBottom: '2px' }}>
                    Cập nhật dữ liệu catalog
                  </div>
                  <h3
                    style={{
                      fontFamily: "'Be Vietnam Pro', 'Segoe UI', sans-serif",
                      fontSize: '22px',
                      fontWeight: 600,
                      color: '#2C2621',
                      margin: 0
                    }}
                  >
                    Chỉnh Sửa Sản Phẩm #{editingProduct.id.slice(0, 8)}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  aria-label="Đóng"
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '50%',
                    border: '1px solid #EAE4DC',
                    backgroundColor: '#FAF8F5',
                    color: '#6E655D',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                >
                  <X size={16} strokeWidth={1.6} />
                </button>
              </div>

              <form onSubmit={handleUpdateProductSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                <div>
                  <label className="fc-field-label">Tên sản phẩm</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="fc-input"
                  />
                </div>

                <div className="fc-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                  <div>
                    <label className="fc-field-label">Danh mục hàng hóa</label>
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value)}
                      className="fc-select"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="fc-field-label">Phong cách thiết kế</label>
                    <select
                      value={editStyleTag}
                      onChange={(e) => setEditStyleTag(e.target.value)}
                      className="fc-select"
                    >
                      {STYLES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="fc-grid-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
                  <div>
                    <label className="fc-field-label">Giá vốn (VNĐ)</label>
                    <input
                      type="number"
                      required
                      value={editCostPrice}
                      onChange={(e) => setEditCostPrice(e.target.value)}
                      className="fc-input"
                    />
                  </div>

                  <div>
                    <label className="fc-field-label">Giá bán lẻ (VNĐ)</label>
                    <input
                      type="number"
                      required
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                      className="fc-input"
                      style={{ color: '#735740', fontWeight: 700 }}
                    />
                  </div>

                  <div>
                    <label className="fc-field-label">Tồn kho</label>
                    <input
                      type="number"
                      required
                      value={editStock}
                      onChange={(e) => setEditStock(Number(e.target.value))}
                      className="fc-input"
                    />
                  </div>

                  <div>
                    <label className="fc-field-label">Cân nặng (gram)</label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={editWeight}
                      onChange={(e) => setEditWeight(e.target.value)}
                      className="fc-input"
                      style={{ fontWeight: 600 }}
                    />
                    <span style={{ display: 'block', fontSize: '11px', color: '#6E655D', marginTop: '4px' }}>
                      ≈ {(Math.max(0, Number(editWeight) || 0) / 1000).toFixed(2)} kg
                    </span>
                  </div>
                </div>

                <div>
                  <label className="fc-field-label">Mô tả sản phẩm</label>
                  <textarea
                    rows="3"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="fc-textarea"
                  />
                </div>

                <div className="fc-sub-box">
                  <label className="fc-field-label">
                    Đổi ảnh sản phẩm mới (Tùy chọn — AI sẽ trích xuất lại Vector)
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setEditFile(e.target.files[0])}
                    style={{ color: '#2C2621', fontSize: '12.5px', marginTop: '4px' }}
                  />
                </div>

                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setEditingProduct(null)}
                    className="fc-btn-secondary"
                  >
                    Hủy bỏ
                  </button>
                  <button type="submit" disabled={submittingEdit} className="fc-btn-primary">
                    {submittingEdit ? 'Đang lưu thay đổi...' : 'Lưu Thay Đổi'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL XÁC NHẬN XÓA SẢN PHẨM */}
        {confirmDeleteTarget && (
          <div className="fc-modal-backdrop" onClick={() => setConfirmDeleteTarget(null)}>
            <div
              className="fc-modal-card"
              style={{ width: '430px' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="fc-admin-kicker">Xác nhận thao tác</div>
              <h3
                style={{
                  fontFamily: "'Be Vietnam Pro', 'Segoe UI', sans-serif",
                  fontSize: '22px',
                  fontWeight: 600,
                  color: '#2C2621',
                  margin: '0 0 10px'
                }}
              >
                Xóa sản phẩm khỏi hệ thống?
              </h3>
              <p style={{ margin: '0 0 22px', fontSize: '13.5px', lineHeight: 1.6, color: '#6E655D' }}>
                Bạn có chắc chắn muốn xóa <strong style={{ color: '#2C2621' }}>"{confirmDeleteTarget.name}"</strong>? Dữ liệu này sẽ bị gỡ khỏi danh mục Storefront.
              </p>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTarget(null)}
                  className="fc-btn-secondary"
                >
                  Giữ lại
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteProduct}
                  className="fc-btn-delete"
                  style={{ padding: '9px 16px', fontSize: '13px' }}
                >
                  Xác nhận xóa
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}