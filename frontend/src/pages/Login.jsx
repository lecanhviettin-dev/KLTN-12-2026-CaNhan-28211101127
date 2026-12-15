import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { Eye, EyeOff, ArrowLeft } from 'lucide-react';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [welcomeToast, setWelcomeToast] = useState('');
  const navigate = useNavigate();

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');

    try {
      // Gọi API Đăng nhập
      const res = await axiosClient.post('/auth/login', { email, password });

      if (res.data?.access_token) {
        const { access_token, user } = res.data;

        // 1. Lưu thông tin Token và User vào LocalStorage
        localStorage.setItem('access_token', access_token);
        localStorage.setItem('user_info', JSON.stringify(user));
        window.dispatchEvent(new Event('auth-change'));

        const role = user.role || 'USER';
        const displayName = user.full_name || user.email;

        // 2. Xác định cổng chức năng và lời chào theo vai trò
        let targetPath = '/';
        let welcomeText = `Chào mừng ${displayName} quay trở lại Furniture AI Store`;

        if (role === 'ADMIN') {
          welcomeText = `Chào mừng Quản trị viên: ${displayName}`;
          targetPath = '/admin';
        } else if (role === 'LOGISTICS') {
          welcomeText = `Chào mừng Nhân viên Kho & Logistics: ${displayName}`;
          targetPath = '/logistics';
        } else if (role === 'CSKH') {
          welcomeText = `Chào mừng Nhân viên CSKH: ${displayName}`;
          targetPath = '/cskh';
        }

        setWelcomeToast(welcomeText);
        setTimeout(() => {
          navigate(targetPath);
        }, 650);
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.detail || 'Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra lại.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fc-login-shell">
      <style>{`
        .fc-login-shell {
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

        .fc-login-watermark {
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

        .fc-login-wrapper {
          position: relative;
          z-index: 1;
          max-width: 430px;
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

        .fc-login-card {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 20px;
          padding: 40px 34px 34px;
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

        .fc-login-heading {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 31px;
          font-weight: 600;
          color: #2C2621;
          text-align: center;
          margin: 0 0 8px;
          line-height: 1.2;
        }

        .fc-login-subtitle {
          font-size: 13.5px;
          line-height: 1.6;
          color: #6E655D;
          text-align: center;
          margin: 0 0 28px;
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
          margin-top: 24px;
          padding-top: 20px;
          border-top: 1px solid #EAE4DC;
          text-align: center;
          font-size: 13px;
          color: #6E655D;
        }

        .fc-register-link {
          color: #8C6D53;
          text-decoration: none;
          font-weight: 600;
          margin-left: 4px;
          transition: color 0.2s ease;
        }

        .fc-register-link:hover {
          color: #2C2621;
          text-decoration: underline;
        }

        .fc-welcome-toast {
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
      <div className="fc-login-watermark" aria-hidden="true">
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

      <div className="fc-login-wrapper">
        <Link to="/" className="fc-back-link">
          <ArrowLeft size={14} strokeWidth={1.6} />
          <span>Quay về trang chủ</span>
        </Link>

        <div className="fc-login-card">
          <div className="fc-brand-kicker">Furniture AI Store</div>
          <h1 className="fc-login-heading">Đăng nhập tài khoản</h1>
          <p className="fc-login-subtitle">
            Truy cập không gian mua sắm nội thất cá nhân hóa và theo dõi đơn hàng của bạn.
          </p>

          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="fc-field-group">
              <label htmlFor="login-email" className="fc-field-label">
                Email tài khoản
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="fc-input"
              />
            </div>

            <div className="fc-field-group">
              <label htmlFor="login-password" className="fc-field-label">
                Mật khẩu
              </label>
              <div className="fc-input-wrap">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="Nhập mật khẩu của bạn"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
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

            <button type="submit" disabled={loading || Boolean(welcomeToast)} className="fc-submit-btn">
              {loading ? 'Đang xác thực tài khoản...' : 'Đăng Nhập'}
            </button>
          </form>

          <div className="fc-divider-row">
            Chưa có tài khoản thành viên?
            <Link to="/register" className="fc-register-link">
              Đăng ký ngay
            </Link>
          </div>
        </div>
      </div>

      {welcomeToast && (
        <div className="fc-welcome-toast" role="status" aria-live="polite">
          {welcomeToast}
        </div>
      )}
    </div>
  );
}