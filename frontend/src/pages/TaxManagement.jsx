import React, { useState, useEffect } from 'react';
import axiosClient from '../api/axiosClient';
import { RefreshCw, Download, Lock } from 'lucide-react';

const TAX_TYPES = [
  {
    label: 'Thuế GTGT hàng sản xuất kinh doanh trong nước (8%)',
    sub_item: '1701',
    chapter: '754',
    hint: 'Khấu trừ VAT đầu ra 8% trên doanh thu trừ VAT đầu vào hóa đơn nhập kho'
  },
  {
    label: 'Thuế Thu nhập doanh nghiệp tạm tính (TNDN 20%)',
    sub_item: '1052',
    chapter: '754',
    hint: 'Tính trên lợi nhuận gộp thực tế sau khi trừ giá vốn hàng bán'
  },
  {
    label: 'Lệ phí môn bài doanh nghiệp',
    sub_item: '2862',
    chapter: '754',
    hint: 'Kê khai và nộp định kỳ đầu năm tài chính theo bậc vốn điều lệ'
  },
  {
    label: 'Thuế Thu nhập cá nhân khấu trừ (TNCN)',
    sub_item: '1001',
    chapter: '754',
    hint: 'Khấu trừ tại nguồn trên thu nhập chịu thuế của nhân sự'
  }
];

const TAX_AUTHORITIES = [
  'Cục Thuế TP. Đà Nẵng',
  'Chi cục Thuế Quận Hải Châu - TP. Đà Nẵng',
  'Chi cục Thuế Quận Sơn Trà - TP. Đà Nẵng',
  'Chi cục Thuế Quận Thanh Khê - TP. Đà Nẵng'
];

const PERIOD_OPTIONS = [
  { type: 'MONTH', value: '12/2026', label: 'Tháng 12/2026' },
  { type: 'QUARTER', value: 'Q4/2026', label: 'Quý 4/2026' },
  { type: 'YEAR', value: '2026', label: 'Năm 2026' }
];

export default function TaxManagement() {
  const [pin, setPin] = useState('');
  const [verified, setVerified] = useState(false);

  // Kỳ tổng hợp nghĩa vụ thuế
  const [selectedPeriodIdx, setSelectedPeriodIdx] = useState(0);

  // Biểu mẫu nộp thuế
  const [companyName, setCompanyName] = useState('Công ty Nội thất Furniture AI Store');
  const [taxCode, setTaxCode] = useState('0401990989');
  const [taxTypeObj, setTaxTypeObj] = useState(TAX_TYPES[0]);
  const [taxAuthority, setTaxAuthority] = useState(TAX_AUTHORITIES[0]);
  const [taxPeriod, setTaxPeriod] = useState('Tháng 12/2026');
  const [taxAmount, setTaxAmount] = useState('0');
  const [taxNote, setTaxNote] = useState('');

  const [loading, setLoading] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [autoTaxSummary, setAutoTaxSummary] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [history, setHistory] = useState([]);
  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3800);
  };

  const fetchHistoryAndTaxSummary = async (periodOpt = PERIOD_OPTIONS[selectedPeriodIdx], syncFormAmount = true) => {
    setSummaryLoading(true);
    try {
      const [resH, resS] = await Promise.all([
        axiosClient.get('/tax/history'),
        axiosClient.get(`/tax/monthly-summary?period_type=${periodOpt.type}&period_value=${encodeURIComponent(periodOpt.value)}`)
      ]);

      if (resH.data?.success) {
        setHistory(resH.data.data);
      }

      if (resS.data?.success) {
        const sData = resS.data.data;
        setAutoTaxSummary(sData);
        if (syncFormAmount) {
          setTaxPeriod(sData.period);
          if (taxTypeObj.sub_item === '1701') {
            setTaxAmount(String(Math.round(sData.tax_amount_due || 0)));
          } else if (taxTypeObj.sub_item === '1052') {
            setTaxAmount(String(Math.round(sData.estimated_cit || 0)));
          }
        }
      }
    } catch (err) {
      console.error('Lỗi nạp dữ liệu thuế:', err);
      showToast('Không thể tải dữ liệu tổng hợp thuế.', 'error');
    } finally {
      setSummaryLoading(false);
    }
  };

  useEffect(() => {
    if (verified) {
      fetchHistoryAndTaxSummary(PERIOD_OPTIONS[selectedPeriodIdx], true);
    }
  }, [verified, selectedPeriodIdx]);

  const handleVerifyPin = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await axiosClient.post('/tax/verify-pin', { pin });
      if (res.data?.success) {
        setVerified(true);
        showToast(res.data.message || 'Đã mở khóa phân hệ tài chính và thuế.');
      }
    } catch (err) {
      showToast(err.response?.data?.detail || 'Mã PIN cấp 2 không chính xác hoặc không hợp lệ.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const downloadTaxReceiptPDF = (taxId) => {
    window.open(`http://localhost:8005/api/v1/tax/receipt/${taxId}/print`, '_blank', 'noopener,noreferrer');
  };

  const handleApplyCalculatedTax = (mode) => {
    if (!autoTaxSummary) return;
    setTaxPeriod(autoTaxSummary.period);
    if (mode === 'VAT') {
      setTaxTypeObj(TAX_TYPES[0]);
      setTaxAmount(String(Math.round(autoTaxSummary.tax_amount_due || 0)));
      showToast('Đã áp dụng số thuế GTGT 8% còn phải nộp vào tờ khai.');
    } else if (mode === 'CIT') {
      setTaxTypeObj(TAX_TYPES[1]);
      setTaxAmount(String(Math.round(autoTaxSummary.estimated_cit || 0)));
      showToast('Đã áp dụng số thuế TNDN tạm tính vào tờ khai.');
    }
  };

  const handlePayTax = async (e) => {
    e.preventDefault();
    const amount = Number(taxAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('Số tiền nộp ngân sách phải lớn hơn 0 VNĐ.', 'error');
      return;
    }

    setLoading(true);
    try {
      const res = await axiosClient.post('/tax/pay-treasury-tax', {
        tax_code: taxCode,
        company_name: companyName,
        tax_type: taxTypeObj.label,
        sub_item_code: taxTypeObj.sub_item,
        chapter_code: taxTypeObj.chapter,
        tax_authority: taxAuthority,
        tax_period: taxPeriod,
        amount,
        note: taxNote
      });

      if (res.data?.success) {
        const data = res.data.data;
        setReceipt(data);
        setTaxNote('');
        showToast('Đã xuất lệnh nộp thuế Kho bạc Nhà nước và ký số thành công.');
        await fetchHistoryAndTaxSummary(PERIOD_OPTIONS[selectedPeriodIdx], false);

        setTimeout(() => {
          downloadTaxReceiptPDF(data.transaction_id);
        }, 700);
      }
    } catch (err) {
      showToast('Lỗi nộp thuế: ' + (err.response?.data?.detail || err.message), 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="tx-page-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap');

        @keyframes txFadeSlideUp {
          from {
            opacity: 0;
            transform: translateY(10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes txShimmerPulse {
          0% {
            background-position: 200% 0;
          }
          100% {
            background-position: -200% 0;
          }
        }

        @keyframes txToastIn {
          from {
            opacity: 0;
            transform: translateY(14px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .tx-page-root {
          min-height: 100vh;
          background-color: #FAF8F5;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          padding: 32px 24px 60px;
        }

        .tx-container {
          max-width: 1200px;
          margin: 0 auto;
        }

        .tx-animate-in {
          animation: txFadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .tx-header-banner {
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

        .tx-kicker {
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #8C6D53;
          margin-bottom: 6px;
        }

        .tx-main-title {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 30px;
          font-weight: 700;
          color: #2C2621;
          margin: 0;
          line-height: 1.2;
        }

        .tx-subtitle {
          color: #6E655D;
          font-size: 13.5px;
          margin: 8px 0 0 0;
          line-height: 1.55;
          max-width: 660px;
        }

        .tx-surface-card {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 16px;
          padding: 26px 28px;
          box-shadow: 0 4px 20px rgba(44, 38, 33, 0.025);
        }

        .tx-stat-tile {
          background-color: #FAF8F5;
          border: 1px solid #EAE4DC;
          border-radius: 12px;
          padding: 16px 18px;
          transition: transform 0.25s ease, box-shadow 0.25s ease;
        }

        .tx-stat-tile:hover {
          transform: translateY(-2px);
          box-shadow: 0 10px 24px rgba(44, 38, 33, 0.045);
        }

        .tx-btn-primary {
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #2C2621;
          padding: 11px 18px;
          border-radius: 10px;
          font-size: 13.5px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.25s ease, transform 0.15s ease;
        }

        .tx-btn-primary:hover:not(:disabled) {
          background-color: #433A33;
        }

        .tx-btn-primary:active:not(:disabled),
        .tx-btn-taupe:active:not(:disabled),
        .tx-btn-secondary:active:not(:disabled) {
          transform: scale(0.985);
        }

        .tx-btn-primary:disabled,
        .tx-btn-taupe:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .tx-btn-taupe {
          background-color: #8C6D53;
          color: #FAF8F5;
          border: 1px solid #8C6D53;
          padding: 10px 16px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 0.25s ease, transform 0.15s ease;
        }

        .tx-btn-taupe:hover:not(:disabled) {
          background-color: #735740;
        }

        .tx-btn-secondary {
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
          transition: all 0.2s ease;
        }

        .tx-btn-secondary:hover:not(:disabled) {
          background-color: #F3EFEA;
          border-color: #8C6D53;
        }

        .tx-input,
        .tx-select {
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

        .tx-input:focus,
        .tx-select:focus {
          outline: none;
          border-color: #8C6D53;
          background-color: #FFFFFF;
        }

        .tx-input[readonly] {
          background-color: #F3EFEA;
          color: #5C4D3C;
          font-weight: 600;
        }

        .tx-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;
          color: #2C2621;
        }

        .tx-table thead tr {
          background-color: #F3EFEA;
          border-bottom: 1px solid #EAE4DC;
          text-align: left;
        }

        .tx-table th {
          padding: 11px 12px;
          font-size: 12px;
          font-weight: 600;
          color: #6E655D;
        }

        .tx-table td {
          padding: 12px;
          border-bottom: 1px solid #F0EBE3;
          vertical-align: middle;
        }

        .tx-table tbody tr:hover {
          background-color: #FAF8F5;
        }

        .tx-skeleton {
          background: linear-gradient(90deg, #F3EFEA 25%, #FAF8F5 50%, #F3EFEA 75%);
          background-size: 200% 100%;
          animation: txShimmerPulse 1.5s infinite linear;
          border-radius: 12px;
        }

        .tx-toast {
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
          animation: txToastIn 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
          max-width: 420px;
        }

        .tx-toast.error {
          background-color: #FFFFFF;
          color: #8C3B3B;
          border-color: #D9A7A7;
        }

        @media (max-width: 860px) {
          .tx-two-col {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>

      {!verified ? (
        <div
          className="tx-animate-in"
          style={{
            maxWidth: '440px',
            margin: '64px auto',
            padding: '36px 32px',
            backgroundColor: '#FFFFFF',
            borderRadius: '18px',
            border: '1px solid #EAE4DC',
            boxShadow: '0 14px 34px rgba(44, 38, 33, 0.05)',
            textAlign: 'center'
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '999px',
              backgroundColor: '#F3EFEA',
              border: '1px solid #E6DDD0',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#8C6D53',
              marginBottom: '16px'
            }}
          >
            <Lock size={18} strokeWidth={1.6} />
          </div>

          <div className="tx-kicker">Bảo mật tài chính</div>
          <h1
            style={{
              fontFamily: "'Be Vietnam Pro', 'Segoe UI', sans-serif",
              fontSize: '26px',
              fontWeight: 700,
              color: '#2C2621',
              margin: '0 0 8px 0'
            }}
          >
            Xác thực mã PIN cấp 2
          </h1>
          <p style={{ color: '#6E655D', fontSize: '13.5px', lineHeight: 1.55, margin: '0 0 22px 0' }}>
            Nhập mã PIN bảo mật từ 4 đến 6 chữ số để truy cập sổ thuế điện tử và ký số chứng từ nộp ngân sách.
          </p>

          <form onSubmit={handleVerifyPin}>
            <input
              type="password"
              maxLength={6}
              required
              placeholder="Nhập mã PIN cấp 2"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="tx-input"
              style={{
                fontSize: '18px',
                textAlign: 'center',
                letterSpacing: '6px',
                padding: '12px',
                marginBottom: '16px',
                fontWeight: 600
              }}
            />
            <button type="submit" disabled={loading} className="tx-btn-primary" style={{ width: '100%' }}>
              {loading ? 'Đang xác minh...' : 'Mở khóa phân hệ tài chính'}
            </button>
          </form>
        </div>
      ) : (
        <div className="tx-container tx-animate-in">
          {/* Header khu vực Thuế */}
          <div className="tx-header-banner">
            <div>
              <div className="tx-kicker">Kế toán thuế và ngân sách nhà nước</div>
              <h1 className="tx-main-title">Quản lý nghĩa vụ thuế và nộp tiền vào ngân sách</h1>
              <p className="tx-subtitle">
                Tự động tổng hợp thuế GTGT đầu ra 8% từ đơn hàng đã giao thành công, đối trừ thuế GTGT đầu vào từ hóa đơn nhập kho và lập giấy nộp tiền mẫu C1-02/NS.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              {PERIOD_OPTIONS.map((opt, idx) => {
                const active = selectedPeriodIdx === idx;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setSelectedPeriodIdx(idx)}
                    style={{
                      padding: '9px 16px',
                      borderRadius: '999px',
                      border: active ? '1px solid #2C2621' : '1px solid #DCD3C6',
                      backgroundColor: active ? '#2C2621' : '#FFFFFF',
                      color: active ? '#FAF8F5' : '#6E655D',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      transition: 'all 0.2s ease'
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => fetchHistoryAndTaxSummary(PERIOD_OPTIONS[selectedPeriodIdx], false)}
                className="tx-btn-secondary"
              >
                <RefreshCw size={15} strokeWidth={1.6} />
                <span>Làm mới</span>
              </button>
            </div>
          </div>

          {/* Khối tổng hợp nghĩa vụ thuế thực tế 8% */}
          <div className="tx-surface-card" style={{ marginBottom: '26px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '12px',
                marginBottom: '18px'
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#2C2621' }}>
                  Bảng kê tính thuế GTGT 8% và lợi nhuận kinh doanh ({autoTaxSummary?.period || taxPeriod})
                </h2>
                <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#6E655D' }}>
                  Số liệu được đối soát tự động từ các đơn hàng trạng thái đã giao thành công và sổ hóa đơn GTGT nhập kho.
                </p>
              </div>

              {autoTaxSummary && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => handleApplyCalculatedTax('VAT')}
                    className="tx-btn-taupe"
                    style={{ fontSize: '12.5px', padding: '8px 14px' }}
                  >
                    Áp dụng thuế GTGT 8% vào tờ khai
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyCalculatedTax('CIT')}
                    className="tx-btn-secondary"
                    style={{ fontSize: '12.5px' }}
                  >
                    Áp dụng thuế TNDN tạm tính
                  </button>
                </div>
              )}
            </div>

            {summaryLoading || !autoTaxSummary ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="tx-skeleton" style={{ height: '84px' }} />
                ))}
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                    gap: '14px'
                  }}
                >
                  <div className="tx-stat-tile">
                    <div style={{ fontSize: '12px', color: '#6E655D', fontWeight: 600 }}>
                      Doanh thu đơn hoàn tất ({autoTaxSummary.total_delivered_orders} đơn)
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#2C2621', marginTop: '6px' }}>
                      {autoTaxSummary.total_revenue.toLocaleString('vi-VN')} VNĐ
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#9A9086', marginTop: '4px' }}>
                      Giá vốn hàng bán: {autoTaxSummary.total_cost.toLocaleString('vi-VN')} VNĐ
                    </div>
                  </div>

                  <div className="tx-stat-tile">
                    <div style={{ fontSize: '12px', color: '#6E655D', fontWeight: 600 }}>
                      Thuế GTGT đầu ra (8%)
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#8C6D53', marginTop: '6px' }}>
                      {autoTaxSummary.output_vat_8.toLocaleString('vi-VN')} VNĐ
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#9A9086', marginTop: '4px' }}>
                      Tính 8% trên doanh thu bán hàng
                    </div>
                  </div>

                  <div className="tx-stat-tile">
                    <div style={{ fontSize: '12px', color: '#6E655D', fontWeight: 600 }}>
                      Thuế GTGT đầu vào khấu trừ ({autoTaxSummary.import_invoices_count} hóa đơn)
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#4A6344', marginTop: '6px' }}>
                      {autoTaxSummary.input_vat_deductible.toLocaleString('vi-VN')} VNĐ
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#9A9086', marginTop: '4px' }}>
                      Từ hóa đơn GTGT mua hàng nhập kho
                    </div>
                  </div>

                  <div
                    className="tx-stat-tile"
                    style={{
                      backgroundColor: '#F3EFEA',
                      borderColor: '#8C6D53'
                    }}
                  >
                    <div style={{ fontSize: '12px', color: '#5C4D3C', fontWeight: 700 }}>
                      Thuế GTGT 8% còn phải nộp kỳ này
                    </div>
                    <div style={{ fontSize: '19px', fontWeight: 700, color: '#2C2621', marginTop: '6px' }}>
                      {autoTaxSummary.tax_amount_due.toLocaleString('vi-VN')} VNĐ
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#6E655D', marginTop: '4px' }}>
                      Phát sinh: {autoTaxSummary.net_vat_payable.toLocaleString('vi-VN')} đ | Đã nộp: {autoTaxSummary.already_paid_vat.toLocaleString('vi-VN')} đ
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    marginTop: '14px',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    backgroundColor: '#FAF8F5',
                    border: '1px solid #EAE4DC',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '10px',
                    fontSize: '12.5px',
                    color: '#6E655D'
                  }}
                >
                  <span>
                    Lãi gộp sau giá vốn: <strong style={{ color: '#2C2621' }}>{autoTaxSummary.total_profit.toLocaleString('vi-VN')} VNĐ</strong>
                  </span>
                  <span>
                    Thuế TNDN tạm tính ({autoTaxSummary.cit_rate_percent}%):{' '}
                    <strong style={{ color: '#2C2621' }}>{autoTaxSummary.estimated_cit.toLocaleString('vi-VN')} VNĐ</strong>
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Bố cục 2 cột: Tờ khai nộp ngân sách & Chứng từ / Lịch sử */}
          <div
            className="tx-two-col"
            style={{ display: 'grid', gridTemplateColumns: '1.08fr 0.92fr', gap: '24px', alignItems: 'start' }}
          >
            {/* Cột trái: Biểu mẫu Giấy nộp tiền vào Ngân sách Nhà nước */}
            <div className="tx-surface-card">
              <h2 style={{ color: '#2C2621', marginTop: 0, marginBottom: '6px', fontSize: '18px', fontWeight: 700 }}>
                Giấy nộp tiền vào ngân sách nhà nước (Mẫu C1-02/NS)
              </h2>
              <p style={{ color: '#6E655D', fontSize: '13px', marginTop: 0, marginBottom: '18px' }}>
                Kê khai thông tin sắc thuế, tiểu mục ngân sách và xác nhận ký số điện tử chuyển Kho bạc Nhà nước.
              </p>

              <form onSubmit={handlePayTax} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#2C2621', marginBottom: '5px' }}>
                      Tên đơn vị nộp thuế:
                    </label>
                    <input
                      type="text"
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="tx-input"
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#2C2621', marginBottom: '5px' }}>
                      Mã số thuế:
                    </label>
                    <input
                      type="text"
                      required
                      value={taxCode}
                      onChange={(e) => setTaxCode(e.target.value)}
                      className="tx-input"
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#2C2621', marginBottom: '5px' }}>
                    Cơ quan quản lý thu:
                  </label>
                  <select
                    value={taxAuthority}
                    onChange={(e) => setTaxAuthority(e.target.value)}
                    className="tx-select"
                  >
                    {TAX_AUTHORITIES.map((auth) => (
                      <option key={auth} value={auth}>
                        {auth}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#2C2621', marginBottom: '5px' }}>
                    Khoản nộp ngân sách (sắc thuế):
                  </label>
                  <select
                    value={taxTypeObj.sub_item}
                    onChange={(e) => {
                      const selected = TAX_TYPES.find((t) => t.sub_item === e.target.value);
                      if (selected) {
                        setTaxTypeObj(selected);
                        if (autoTaxSummary) {
                          if (selected.sub_item === '1701') {
                            setTaxAmount(String(Math.round(autoTaxSummary.tax_amount_due || 0)));
                          } else if (selected.sub_item === '1052') {
                            setTaxAmount(String(Math.round(autoTaxSummary.estimated_cit || 0)));
                          }
                        }
                      }
                    }}
                    className="tx-select"
                  >
                    {TAX_TYPES.map((t) => (
                      <option key={t.sub_item} value={t.sub_item}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <div style={{ fontSize: '12px', color: '#8C6D53', marginTop: '5px' }}>
                    {taxTypeObj.hint}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.3fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#2C2621', marginBottom: '5px' }}>
                      Mã chương:
                    </label>
                    <input type="text" readOnly value={taxTypeObj.chapter} className="tx-input" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#2C2621', marginBottom: '5px' }}>
                      Mã tiểu mục:
                    </label>
                    <input type="text" readOnly value={taxTypeObj.sub_item} className="tx-input" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#2C2621', marginBottom: '5px' }}>
                      Kỳ kê khai thuế:
                    </label>
                    <input
                      type="text"
                      required
                      value={taxPeriod}
                      onChange={(e) => setTaxPeriod(e.target.value)}
                      className="tx-input"
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#2C2621', marginBottom: '5px' }}>
                    Số tiền nộp ngân sách (VNĐ):
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={taxAmount}
                    onChange={(e) => setTaxAmount(e.target.value)}
                    className="tx-input"
                    style={{ fontSize: '16px', fontWeight: 700 }}
                  />
                  {(!Number.isFinite(Number(taxAmount)) || Number(taxAmount) <= 0) && (
                    <div style={{ fontSize: '12px', color: '#9E473B', marginTop: '5px', fontWeight: 500 }}>
                      Số tiền nộp bằng 0 VNĐ: nút “Ký số Token” đã được vô hiệu hóa. Vui lòng chọn khoản thuế đang phát sinh nghĩa vụ nộp (ví dụ Thuế TNDN tạm tính 20%).
                    </div>
                  )}
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#2C2621', marginBottom: '5px' }}>
                    Nội dung diễn giải nộp thuế (không bắt buộc):
                  </label>
                  <input
                    type="text"
                    placeholder="Ví dụ: Nộp thuế GTGT 8% kỳ tháng 12/2026 sau khấu trừ đầu vào"
                    value={taxNote}
                    onChange={(e) => setTaxNote(e.target.value)}
                    className="tx-input"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading || !Number.isFinite(Number(taxAmount)) || Number(taxAmount) <= 0}
                  className="tx-btn-primary"
                  style={{ width: '100%', padding: '13px', marginTop: '4px' }}
                >
                  {loading ? 'Đang ký số chứng thư điện tử...' : 'Ký số Token và xuất lệnh nộp thuế'}
                </button>
              </form>
            </div>

            {/* Cột phải: Chứng từ vừa lập & Lịch sử giao dịch Kho bạc */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {receipt ? (
                <div
                  className="tx-surface-card"
                  style={{
                    backgroundColor: '#EEF2EC',
                    borderColor: '#C8D8C4'
                  }}
                >
                  <div
                    style={{
                      display: 'inline-block',
                      fontSize: '11px',
                      fontWeight: 700,
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                      color: '#4A6344',
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #D5E0D2',
                      padding: '3px 10px',
                      borderRadius: '999px',
                      marginBottom: '10px'
                    }}
                  >
                    Đã xác nhận Kho bạc Nhà nước
                  </div>

                  <h3 style={{ color: '#2C2621', margin: '0 0 12px 0', fontSize: '17px', fontWeight: 700 }}>
                    Chứng từ nộp thuế điện tử thành công
                  </h3>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px', color: '#2C2621' }}>
                    <div>
                      <span style={{ color: '#6E655D' }}>Mã giao dịch: </span>
                      <strong>{receipt.transaction_id}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#6E655D' }}>Sắc thuế: </span>
                      <strong>{receipt.tax_type}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#6E655D' }}>Kỳ thuế / Tiểu mục: </span>
                      <strong>
                        {receipt.tax_period} — Chương {receipt.chapter_code} / Tiểu mục {receipt.sub_item_code}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: '#6E655D' }}>Số tiền đã nộp: </span>
                      <strong style={{ color: '#4A6344', fontSize: '16px' }}>
                        {Number(receipt.amount).toLocaleString('vi-VN')} VNĐ
                      </strong>
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#6E655D', wordBreak: 'break-all', marginTop: '4px' }}>
                      Chữ ký số: {receipt.digital_signature}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => downloadTaxReceiptPDF(receipt.transaction_id)}
                    className="tx-btn-primary"
                    style={{
                      width: '100%',
                      marginTop: '16px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px'
                    }}
                  >
                    <Download size={15} strokeWidth={1.6} />
                    <span>Tải hoặc in Giấy nộp tiền (Mẫu C1-02/NS)</span>
                  </button>
                </div>
              ) : (
                <div
                  className="tx-surface-card"
                  style={{
                    backgroundColor: '#F3EFEA',
                    borderStyle: 'dashed',
                    borderColor: '#DCD3C6',
                    textAlign: 'center',
                    padding: '28px 22px'
                  }}
                >
                  <div style={{ fontWeight: 600, color: '#2C2621', fontSize: '14.5px', marginBottom: '6px' }}>
                    Chưa có lệnh nộp thuế mới trong phiên làm việc
                  </div>
                  <p style={{ color: '#6E655D', fontSize: '13px', margin: 0, lineHeight: 1.55 }}>
                    Kiểm tra số liệu thuế GTGT 8% đã đối trừ hóa đơn đầu vào, sau đó bấm ký số để xuất chứng từ Kho bạc mẫu C1-02/NS.
                  </p>
                </div>
              )}

              {/* Lịch sử nộp thuế ngân sách */}
              <div className="tx-surface-card">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '14px'
                  }}
                >
                  <h3 style={{ color: '#2C2621', margin: 0, fontSize: '16px', fontWeight: 700 }}>
                    Lịch sử nộp thuế ngân sách ({history.length})
                  </h3>
                </div>

                <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
                  <table className="tx-table">
                    <thead>
                      <tr>
                        <th>Kỳ thuế / Tiểu mục</th>
                        <th>Số tiền</th>
                        <th style={{ textAlign: 'right' }}>Chứng từ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.length === 0 ? (
                        <tr>
                          <td colSpan="3" style={{ textAlign: 'center', padding: '28px', color: '#9A9086' }}>
                            Chưa có giao dịch nộp thuế ngân sách nào.
                          </td>
                        </tr>
                      ) : (
                        history.map((h) => (
                          <tr key={h.id}>
                            <td>
                              <div style={{ fontWeight: 600, color: '#2C2621' }}>{h.tax_period}</div>
                              <div style={{ fontSize: '11.5px', color: '#6E655D' }}>
                                TM {h.sub_item_code || '1701'} • {h.created_at}
                              </div>
                            </td>
                            <td style={{ color: '#4A6344', fontWeight: 700 }}>
                              {Number(h.amount).toLocaleString('vi-VN')} VNĐ
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                type="button"
                                onClick={() => downloadTaxReceiptPDF(h.id)}
                                className="tx-btn-secondary"
                                style={{ padding: '5px 10px', fontSize: '12px' }}
                              >
                                <Download size={14} strokeWidth={1.6} />
                                <span>In C1-02/NS</span>
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && <div className={`tx-toast ${toast.type === 'error' ? 'error' : ''}`}>{toast.message}</div>}
    </div>
  );
}