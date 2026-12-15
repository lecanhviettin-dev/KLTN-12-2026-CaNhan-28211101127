import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { Eye, EyeOff, ArrowLeft } from 'lucide-react';

export default function Register() {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({ full_name: '', email: '', phone: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successToast, setSuccessToast] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');

    try {
      await axiosClient.post('/auth/register', formData);
      setSuccessToast('Đăng ký tài khoản thành công. Đang chuyển sang trang đăng nhập...');
      setTimeout(() => {
        navigate('/login');
      }, 850);
    } catch (err) {
      const detail = err.response?.data?.detail;
      if (Array.isArray(detail)) {
        const msg = detail.map((d) => `${d.loc?.slice(-1)[0] || 'Trường'}: ${d.msg}`).join(' | ');
        setErrorMsg(msg);
      } else {
        setErrorMsg(detail || err.message || 'Không thể đăng ký tài khoản. Vui lòng kiểm tra lại thông tin.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fc-register-shell">
      <style>{`
        .fc-register-shell {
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

        .fc-register-watermark {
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

        @keyframes fcToastIn {
          from { opacity: 0; transform: translateY(12px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .fc-register-wrapper {
          position: relative;
          z-index: 1;
          max-width: 450px;
          width: 100%;
          margin: 0 auto;
          animation: fcFadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-back-link {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          color: #6E655D;
          text-decoration: none;
          font-size: 13px;
          font-weight: 500;
          margin-bottom: 14px;
          transition: color 0.2s ease, transform 0.2s ease;
        }

        .fc-back-link:hover {
          color: #2C2621;
          transform: translateX(-2px);
        }

        .fc-register-card {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 20px;
          padding: 38px 34px 32px;
          box-shadow: 0 14px 36px rgba(44, 38, 33, 0.045);
          box-sizing: border-box;
        }

        .fc-brand-kicker {
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.09em;
          text-transform: uppercase;
          color: #8C6D53;
          text-align: center;
          margin-bottom: 8px;
        }

        .fc-register-heading {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 31px;
          font-weight: 600;
          color: #2C2621;
          text-align: center;
          margin: 0 0 8px;
          line-height: 1.2;
        }

        .fc-register-subtitle {
          font-size: 13.5px;
          line-height: 1.6;
          color: #6E655D;
          text-align: center;
          margin: 0 0 26px;
        }

        .fc-field-group {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .fc-field-label {
          font-size: 12.5px;
          font-weight: 500;
          color: #4E463F;
        }

        .fc-optional-tag {
          font-size: 11.5px;
          font-weight: 400;
          color: #9A9086;
          margin-left: 4px;
        }

        .fc-input-wrap {
          position: relative;
          display: flex;
          align-items: center;
        }

        .fc-input {
          width: 100%;
          padding: 12px 14px;
          border-radius: 11px;
          border: 1px solid #DFD7CC;
          background-color: #FAF8F5;
          color: #2C2621;
          font-size: 14px;
          font-family: inherit;
          box-sizing: border-box;
          transition: border-color 0.2s ease, background-color 0.2s ease, box-shadow 0.2s ease;
        }

        .fc-input::placeholder {
          color: #A89E94;
        }

        .fc-input:focus {
          outline: none;
          background-color: #FFFFFF;
          border-color: #8C6D53;
          box-shadow: 0 0 0 3px rgba(140, 109, 83, 0.12);
        }

        .fc-eye-btn {
          position: absolute;
          right: 12px;
          background: none;
          border: none;
          color: #8E847A;
          cursor: pointer;
          padding: 4px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: color 0.2s ease;
        }

        .fc-eye-btn:hover {
          color: #2C2621;
        }

        .fc-error-alert {
          padding: 11px 14px;
          border-radius: 10px;
          background-color: #F8ECEA;
          border: 1px solid #EAD1CD;
          color: #9E473B;
          font-size: 12.5px;
          line-height: 1.5;
        }

        .fc-submit-btn {
          width: 100%;
          padding: 13px 20px;
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #2C2621;
          border-radius: 11px;
          font-size: 14px;
          font-weight: 500;
          letter-spacing: 0.01em;
          cursor: pointer;
          margin-top: 6px;
          transition: background-color 0.25s ease, transform 0.18s ease, box-shadow 0.25s ease;
        }

        .fc-submit-btn:hover:not(:disabled) {
          background-color: #433A33;
          box-shadow: 0 8px 20px rgba(44, 38, 33, 0.13);
        }

        .fc-submit-btn:active:not(:disabled) {
          transform: scale(0.985);
        }

        .fc-submit-btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .fc-divider-row {
          margin-top: 22px;
          padding-top: 18px;
          border-top: 1px solid #EAE4DC;
          text-align: center;
          font-size: 13px;
          color: #6E655D;
        }

        .fc-login-link {
          color: #8C6D53;
          text-decoration: none;
          font-weight: 600;
          margin-left: 4px;
          transition: color 0.2s ease;
        }

        .fc-login-link:hover {
          color: #2C2621;
          text-decoration: underline;
        }

        .fc-toast-pill {
          position: fixed;
          right: 24px;
          bottom: 24px;
          z-index: 50;
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #433A33;
          padding: 13px 18px;
          border-radius: 12px;
          font-size: 13px;
          font-weight: 500;
          box-shadow: 0 12px 28px rgba(44, 38, 33, 0.18);
          animation: fcToastIn 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
      `}</style>

      {/* Thủy ấn kiến trúc nội thất tinh giản ở nền */}
      <div className="fc-register-watermark" aria-hidden="true">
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

      <div className="fc-register-wrapper">
        <Link to="/" className="fc-back-link">
          <ArrowLeft size={14} strokeWidth={1.6} />
          <span>Quay về trang chủ</span>
        </Link>

        <div className="fc-register-card">
          <div className="fc-brand-kicker">Furniture AI Store</div>
          <h1 className="fc-register-heading">Tạo tài khoản mới</h1>
          <p className="fc-register-subtitle">
            Đăng ký thành viên để lưu cấu hình không gian nội thất và quản lý đơn hàng thuận tiện.
          </p>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            <div className="fc-field-group">
              <label htmlFor="reg-fullname" className="fc-field-label">
                Họ và tên
              </label>
              <input
                id="reg-fullname"
                type="text"
                required
                autoComplete="name"
                placeholder="Nguyễn Văn A"
                value={formData.full_name}
                onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                className="fc-input"
              />
            </div>

            <div className="fc-field-group">
              <label htmlFor="reg-email" className="fc-field-label">
                Email tài khoản
              </label>
              <input
                id="reg-email"
                type="email"
                required
                autoComplete="email"
                placeholder="name@example.com"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="fc-input"
              />
            </div>

            <div className="fc-field-group">
              <label htmlFor="reg-phone" className="fc-field-label">
                Số điện thoại
                <span className="fc-optional-tag">(tùy chọn)</span>
              </label>
              <input
                id="reg-phone"
                type="tel"
                autoComplete="tel"
                placeholder="0901 234 567"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="fc-input"
              />
            </div>

            <div className="fc-field-group">
              <label htmlFor="reg-password" className="fc-field-label">
                Mật khẩu
              </label>
              <div className="fc-input-wrap">
                <input
                  id="reg-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  placeholder="Tạo mật khẩu bảo mật"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="fc-input"
                  style={{ paddingRight: '40px' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="fc-eye-btn"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? <EyeOff size={16} strokeWidth={1.6} /> : <Eye size={16} strokeWidth={1.6} />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="fc-error-alert" role="alert">
                {errorMsg}
              </div>
            )}

            <button type="submit" disabled={loading || Boolean(successToast)} className="fc-submit-btn">
              {loading ? 'Đang khởi tạo tài khoản...' : 'Đăng Ký Tài Khoản'}
            </button>
          </form>

          <div className="fc-divider-row">
            Đã có tài khoản thành viên?
            <Link to="/login" className="fc-login-link">
              Đăng nhập ngay
            </Link>
          </div>
        </div>
      </div>

      {successToast && (
        <div className="fc-toast-pill" role="status" aria-live="polite">
          {successToast}
        </div>
      )}
    </div>
  );
}