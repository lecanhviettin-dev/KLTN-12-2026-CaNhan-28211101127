import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';

const formatVnpAmount = (rawAmount) => {
  const num = Number(rawAmount);
  if (!num || Number.isNaN(num)) return null;
  // VNPAY trả về số tiền nhân 100
  return new Intl.NumberFormat('vi-VN').format(Math.round(num / 100)) + ' VNĐ';
};

const formatVnpPayDate = (rawDate) => {
  if (!rawDate || String(rawDate).length !== 14) return null;
  const s = String(rawDate);
  const year = s.slice(0, 4);
  const month = s.slice(4, 6);
  const day = s.slice(6, 8);
  const hour = s.slice(8, 10);
  const minute = s.slice(10, 12);
  return `${hour}:${minute} · ${day}/${month}/${year}`;
};

export default function PaymentResult() {
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [success, setSuccess] = useState(false);
  const [message, setMessage] = useState('');

  const txnRef = searchParams.get('vnp_TxnRef');
  const formattedAmount = formatVnpAmount(searchParams.get('vnp_Amount'));
  const bankCode = searchParams.get('vnp_BankCode');
  const formattedDate = formatVnpPayDate(searchParams.get('vnp_PayDate'));

  useEffect(() => {
    const verify = async () => {
      try {
        // Chuyển toàn bộ tham số từ URL VNPAY trả về thành Object
        const params = Object.fromEntries([...searchParams]);

        // Gọi API backend để cập nhật trạng thái đơn hàng trong CSDL
        const res = await axiosClient.post('/orders/verify-payment', params);

        if (res.data && res.data.success) {
          setSuccess(true);
          setMessage(res.data.message || 'Thanh toán đơn hàng thành công!');
        } else {
          setSuccess(false);
          setMessage(res.data?.message || 'Giao dịch không thành công hoặc đã bị hủy.');
        }
      } catch (err) {
        console.error('Lỗi xác thực thanh toán:', err);
        setSuccess(false);
        setMessage(err.response?.data?.detail || 'Có lỗi xảy ra khi xác thực thanh toán.');
      } finally {
        setLoading(false);
      }
    };

    verify();
  }, [searchParams]);

  return (
    <div className="fc-pay-shell">
      <style>{`
        .fc-pay-shell {
          min-height: 100vh;
          background-color: #FAF8F5;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          position: relative;
          display: flex;
          flex-direction: column;
          justify-content: center;
          padding: 36px 20px;
          box-sizing: border-box;
        }

        .fc-pay-watermark {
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

        @keyframes fcShimmer {
          0% { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }

        .fc-pay-card {
          position: relative;
          z-index: 1;
          max-width: 500px;
          width: 100%;
          margin: 0 auto;
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 20px;
          padding: 40px 32px 34px;
          box-shadow: 0 14px 36px rgba(44, 38, 33, 0.045);
          text-align: center;
          animation: fcFadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
          box-sizing: border-box;
        }

        .fc-skeleton-line {
          background: linear-gradient(90deg, #F3EFEA 25%, #FAF8F5 50%, #F3EFEA 75%);
          background-size: 200% 100%;
          animation: fcShimmer 1.5s infinite linear;
          border-radius: 8px;
        }

        .fc-status-pill {
          display: inline-flex;
          align-items: center;
          padding: 5px 14px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          margin-bottom: 16px;
        }

        .fc-status-pill.success {
          background-color: #EEF2EC;
          color: #4A6344;
          border: 1px solid #D5E0D2;
        }

        .fc-status-pill.failed {
          background-color: #F8ECEA;
          color: #9E473B;
          border: 1px solid #EAD1CD;
        }

        .fc-pay-heading {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 30px;
          font-weight: 600;
          color: #2C2621;
          margin: 0 0 10px;
          line-height: 1.25;
        }

        .fc-pay-message {
          font-size: 14px;
          line-height: 1.65;
          color: #6E655D;
          margin: 0 0 24px;
        }

        .fc-receipt-box {
          background-color: #FAF8F5;
          border: 1px solid #EAE4DC;
          border-radius: 13px;
          padding: 15px 18px;
          margin-bottom: 26px;
          text-align: left;
          display: flex;
          flex-direction: column;
          gap: 9px;
          font-size: 13px;
        }

        .fc-receipt-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
        }

        .fc-receipt-label {
          color: #8E847A;
        }

        .fc-receipt-val {
          color: #2C2621;
          font-weight: 500;
        }

        .fc-actions-stack {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .fc-btn-primary {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 100%;
          padding: 13px 22px;
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #2C2621;
          border-radius: 11px;
          font-size: 14px;
          font-weight: 500;
          text-decoration: none;
          box-sizing: border-box;
          transition: background-color 0.25s ease, transform 0.18s ease, box-shadow 0.25s ease;
        }

        .fc-btn-primary:hover {
          background-color: #433A33;
          box-shadow: 0 8px 20px rgba(44, 38, 33, 0.12);
        }

        .fc-btn-primary:active {
          transform: scale(0.985);
        }

        .fc-btn-secondary {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 100%;
          padding: 12px 22px;
          background-color: #FFFFFF;
          color: #2C2621;
          border: 1px solid #DFD7CC;
          border-radius: 11px;
          font-size: 13.5px;
          font-weight: 500;
          text-decoration: none;
          box-sizing: border-box;
          transition: background-color 0.25s ease, border-color 0.25s ease, transform 0.18s ease;
        }

        .fc-btn-secondary:hover {
          background-color: #F3EFEA;
          border-color: #C9BEB0;
        }

        .fc-btn-secondary:active {
          transform: scale(0.985);
        }
      `}</style>

      {/* Thủy ấn kiến trúc nội thất tinh giản ở nền */}
      <div className="fc-pay-watermark" aria-hidden="true">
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

      {loading ? (
        <div className="fc-pay-card" role="status" aria-live="polite">
          <div
            className="fc-skeleton-line"
            style={{ width: '130px', height: '24px', margin: '0 auto 18px', borderRadius: '999px' }}
          />
          <div
            className="fc-skeleton-line"
            style={{ width: '74%', height: '30px', margin: '0 auto 12px' }}
          />
          <div
            className="fc-skeleton-line"
            style={{ width: '88%', height: '16px', margin: '0 auto 24px' }}
          />
          <div
            style={{
              backgroundColor: '#FAF8F5',
              border: '1px solid #EAE4DC',
              borderRadius: '13px',
              padding: '16px',
              marginBottom: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}
          >
            <div className="fc-skeleton-line" style={{ width: '100%', height: '14px' }} />
            <div className="fc-skeleton-line" style={{ width: '82%', height: '14px' }} />
          </div>
          <div style={{ fontSize: '13.5px', color: '#6E655D', fontWeight: 500 }}>
            Đang xác minh kết quả giao dịch với cổng thanh toán VNPAY...
          </div>
        </div>
      ) : (
        <div className="fc-pay-card">
          <div style={{ fontSize: '11.5px', letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9A9086', marginBottom: '12px' }}>
            Furniture AI Store · Cổng thanh toán VNPAY
          </div>

          {success ? (
            <>
              <span className="fc-status-pill success">Giao dịch hoàn tất</span>
              <h1 className="fc-pay-heading">Thanh toán thành công</h1>
              <p className="fc-pay-message">{message}</p>
            </>
          ) : (
            <>
              <span className="fc-status-pill failed">Giao dịch gián đoạn</span>
              <h1 className="fc-pay-heading">Thanh toán chưa hoàn tất</h1>
              <p className="fc-pay-message">{message}</p>
            </>
          )}

          {(txnRef || formattedAmount || bankCode || formattedDate) && (
            <div className="fc-receipt-box">
              {txnRef && (
                <div className="fc-receipt-row">
                  <span className="fc-receipt-label">Mã tham chiếu</span>
                  <span className="fc-receipt-val">#{txnRef}</span>
                </div>
              )}
              {formattedAmount && (
                <div className="fc-receipt-row">
                  <span className="fc-receipt-label">Số tiền giao dịch</span>
                  <span className="fc-receipt-val" style={{ color: '#735740', fontWeight: 600 }}>
                    {formattedAmount}
                  </span>
                </div>
              )}
              {bankCode && (
                <div className="fc-receipt-row">
                  <span className="fc-receipt-label">Ngân hàng / Ví</span>
                  <span className="fc-receipt-val">{bankCode}</span>
                </div>
              )}
              {formattedDate && (
                <div className="fc-receipt-row">
                  <span className="fc-receipt-label">Thời gian ghi nhận</span>
                  <span className="fc-receipt-val">{formattedDate}</span>
                </div>
              )}
            </div>
          )}

          <div className="fc-actions-stack">
            <Link to="/" className="fc-btn-primary">
              {success ? 'Tiếp tục khám phá bộ sưu tập' : 'Quay lại trang chủ'}
            </Link>

            {success && (
              <Link to="/my-orders" className="fc-btn-secondary">
                Theo dõi đơn hàng của tôi
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}