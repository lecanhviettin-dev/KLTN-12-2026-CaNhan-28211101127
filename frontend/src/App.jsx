import React, { useState, useEffect } from 'react';
import { Routes, Route, Link, useLocation, useNavigate } from 'react-router-dom';
import ProductList from './pages/ProductList';
import ProductDetail from './pages/ProductDetail';
import PaymentResult from './pages/PaymentResult';
import Login from './pages/Login';
import Register from './pages/Register';
import MyOrders from './pages/MyOrders';
import AdminDashboard from './pages/AdminDashboard';
import CskhDashboard from './pages/CskhDashboard';
import LogisticsDashboard from './pages/LogisticsDashboard';
import TaxManagement from './pages/TaxManagement';
import Cart from './pages/Cart';
import CheckoutReview from './pages/CheckoutReview';
import KtsAssistantModal from './components/KtsAssistantModal';
import CskhSupportModal from './components/CskhSupportModal';
import ProtectedRoute from './components/ProtectedRoute';
import { CartProvider, useCart } from './context/CartContext';
import { PackageSearch, ShoppingBag } from 'lucide-react';

function HeaderNav({ user, handleLogout }) {
  const { totalCount } = useCart();
  const location = useLocation();
  const role = String(user?.role || 'USER').trim().toUpperCase();
  const currentPath = location.pathname.toLowerCase();

  // Ẩn hoàn toàn thanh công cụ khi đang ở trang Đăng nhập hoặc Đăng ký
  if (currentPath === '/login' || currentPath === '/register') {
    return null;
  }

  const isActive = (path) => currentPath === path.toLowerCase();
  const displayName =
    user?.full_name ||
    user?.username ||
    (user?.email ? user.email.split('@')[0] : 'Thành viên');

  return (
    <header className="fc-header">
      <div className="fc-header-inner">
        {/* Logo & Tên thương hiệu */}
        <Link to="/" className="fc-brand" aria-label="Furniture AI Store - Trang chủ">
          <div className="fc-brand-mark">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 20V11a8 8 0 0 1 16 0v9" />
              <path d="M8 20v-5a4 4 0 0 1 8 0v5" />
              <line x1="3" y1="20" x2="21" y2="20" />
            </svg>
          </div>
          <div className="fc-brand-text">
            <span className="fc-brand-name">Furniture AI Store</span>
            <span className="fc-brand-sub">Interior Curation</span>
          </div>
        </Link>

        {/* Thanh điều hướng theo vai trò */}
        <nav className="fc-nav-group" aria-label="Điều hướng chính">
          {user ? (
            <>
              {(['USER', 'CUSTOMER'].includes(role)) && (
                <>
                  <Link
                    to="/cart"
                    className={`fc-nav-item ${isActive('/cart') ? 'active' : ''}`}
                    aria-current={isActive('/cart') ? 'page' : undefined}
                    aria-label={`Giỏ hàng${totalCount > 0 ? `, ${totalCount} sản phẩm` : ''}`}
                  >
                    <ShoppingBag size={15} strokeWidth={1.6} />
                    <span>Giỏ hàng</span>
                    {totalCount > 0 && (
                      <span className="fc-cart-badge">{totalCount}</span>
                    )}
                  </Link>

                  <Link
                    to="/my-orders"
                    className={`fc-nav-item ${isActive('/my-orders') ? 'active' : ''}`}
                    aria-current={isActive('/my-orders') ? 'page' : undefined}
                  >
                    <PackageSearch size={16} strokeWidth={1.6} />
                    <span>Theo dõi đơn hàng</span>
                  </Link>
                </>
              )}

              {role === 'CSKH' && (
                <Link
                  to="/cskh"
                  className={`fc-nav-item fc-nav-role-link ${isActive('/cskh') ? 'active' : ''}`}
                >
                  Không Gian CSKH
                </Link>
              )}

              {role === 'LOGISTICS' && (
                <Link
                  to="/logistics"
                  className={`fc-nav-item fc-nav-role-link ${isActive('/logistics') ? 'active' : ''}`}
                >
                  Quản Lý Kho &amp; Vận Chuyển
                </Link>
              )}

              {role === 'ADMIN' && (
                <>
                  <Link
                    to="/cskh"
                    className={`fc-nav-item ${isActive('/cskh') ? 'active' : ''}`}
                  >
                    CSKH
                  </Link>
                  <Link
                    to="/logistics"
                    className={`fc-nav-item ${isActive('/logistics') ? 'active' : ''}`}
                  >
                    Kho vận
                  </Link>
                  <Link
                    to="/tax-management"
                    className={`fc-nav-item ${isActive('/tax-management') ? 'active' : ''}`}
                  >
                    Thuế (PIN 2)
                  </Link>
                  <Link
                    to="/admin"
                    className={`fc-nav-item fc-nav-role-link ${isActive('/admin') ? 'active' : ''}`}
                  >
                    Quản trị Admin
                  </Link>
                </>
              )}

              <div className="fc-nav-divider" />

              <div className="fc-user-chip" title={`${displayName} (${role})`}>
                <span className="fc-user-name">{displayName}</span>
                <span className="fc-user-role">{role}</span>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="fc-btn-logout"
              >
                Đăng xuất
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="fc-nav-item">
                Đăng nhập
              </Link>
              <Link to="/register" className="fc-btn-primary-nav">
                Đăng ký
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [showKtsModal, setShowKtsModal] = useState(false);
  const [showCskhModal, setShowCskhModal] = useState(false);
  const [authPromptToast, setAuthPromptToast] = useState('');
  const location = useLocation();
  const navigate = useNavigate();

  const syncAuthUser = () => {
    const token = localStorage.getItem('access_token');
    const userInfoStr = localStorage.getItem('user_info');
    if (token && userInfoStr) {
      try {
        setUser(JSON.parse(userInfoStr));
      } catch (e) {
        setUser(null);
      }
    } else {
      setUser(null);
    }
  };

  useEffect(() => {
    syncAuthUser();
    setShowKtsModal(false);
    setShowCskhModal(false);
  }, [location.pathname]);

  useEffect(() => {
    window.addEventListener('auth-change', syncAuthUser);
    return () => window.removeEventListener('auth-change', syncAuthUser);
  }, []);

  const isAuthenticated = Boolean(user && localStorage.getItem('access_token'));

  const requireLoginForFeature = (featureLabel) => {
    setAuthPromptToast(`Vui lòng đăng nhập để sử dụng ${featureLabel}.`);
    setTimeout(() => {
      setAuthPromptToast('');
      navigate('/login');
    }, 900);
  };

  const handleOpenCskh = () => {
    if (!isAuthenticated) {
      requireLoginForFeature('Live Chat CSKH & Đổi Trả');
      return;
    }
    setShowCskhModal(true);
  };

  const handleOpenKts = () => {
    if (!isAuthenticated) {
      requireLoginForFeature('Trợ lý AI KTS Virtual');
      return;
    }
    setShowKtsModal(true);
  };

  const handleLogout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('user_info');
    localStorage.removeItem('cart_items');
    localStorage.removeItem('guest_cart_items');
    sessionStorage.clear();
    window.dispatchEvent(new Event('auth-change'));
    setUser(null);
    setShowKtsModal(false);
    setShowCskhModal(false);
    navigate('/login', { replace: true });
  };

  const currentPath = location.pathname.toLowerCase();
  const hiddenFloatingPaths = [
    '/login',
    '/register',
    '/cskh',
    '/admin',
    '/logistics',
    '/tax-management',
    '/checkout-review'
  ];
  const shouldHideFloatingWidgets = hiddenFloatingPaths.some(
    (path) => currentPath === path || currentPath.startsWith(`${path}/`)
  );

  return (
    <CartProvider>
      <style>{`
        .fc-app-shell {
          background-color: #FAF8F5;
          min-height: 100vh;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          position: relative;
        }

        /* Header */
        .fc-header {
          position: sticky;
          top: 0;
          z-index: 900;
          background-color: rgba(250, 248, 245, 0.92);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border-bottom: 1px solid #EAE4DC;
          transition: background-color 0.25s ease, border-color 0.25s ease;
        }

        .fc-header-inner {
          max-width: 1440px;
          margin: 0 auto;
          min-height: 68px;
          padding: 10px 28px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 14px;
        }

        /* Brand & Logo */
        .fc-brand {
          display: inline-flex;
          align-items: center;
          gap: 12px;
          text-decoration: none;
          color: #2C2621;
          transition: opacity 0.2s ease;
        }

        .fc-brand:hover {
          opacity: 0.85;
        }

        .fc-brand-mark {
          width: 38px;
          height: 38px;
          border-radius: 10px;
          background-color: #F3EFEA;
          border: 1px solid #DFD7CC;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #8C6D53;
          flex-shrink: 0;
          transition: background-color 0.25s ease, border-color 0.25s ease;
        }

        .fc-brand:hover .fc-brand-mark {
          background-color: #EFE9E0;
          border-color: #C9BEB0;
        }

        .fc-brand-text {
          display: flex;
          flex-direction: column;
        }

        .fc-brand-name {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 22px;
          font-weight: 600;
          letter-spacing: -0.01em;
          line-height: 1.1;
          color: #2C2621;
        }

        .fc-brand-sub {
          font-size: 9.5px;
          font-weight: 600;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          color: #8C6D53;
          margin-top: 2px;
        }

        /* Nav Group */
        .fc-nav-group {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }

        .fc-nav-item {
          position: relative;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 8px 14px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 500;
          color: #6E655D;
          text-decoration: none;
          background-color: transparent;
          border: 1px solid transparent;
          transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;
        }

        .fc-nav-item:hover {
          background-color: #F3EFEA;
          color: #2C2621;
        }

        .fc-nav-item.active {
          background-color: #F3EFEA;
          color: #2C2621;
          border-color: #DFD7CC;
          font-weight: 600;
        }

        .fc-nav-role-link {
          background-color: #EFE9E0;
          color: #5C4D3C;
          border-color: #DFD7CC;
          font-weight: 600;
        }

        .fc-nav-role-link:hover,
        .fc-nav-role-link.active {
          background-color: #E6DDD0;
          color: #2C2621;
          border-color: #C9BEB0;
        }

        .fc-cart-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 19px;
          height: 19px;
          padding: 0 5px;
          border-radius: 999px;
          background-color: #8C6D53;
          color: #FAF8F5;
          font-size: 11px;
          font-weight: 600;
          line-height: 1;
        }

        .fc-nav-divider {
          width: 1px;
          height: 20px;
          background-color: #EAE4DC;
          margin: 0 4px;
        }

        .fc-user-chip {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 6px 12px;
          border-radius: 999px;
          background-color: #F3EFEA;
          border: 1px solid #EAE4DC;
          font-size: 12.5px;
          color: #2C2621;
        }

        .fc-user-name {
          font-weight: 500;
          max-width: 160px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .fc-user-role {
          font-size: 10px;
          font-weight: 600;
          letter-spacing: 0.06em;
          padding: 2px 7px;
          border-radius: 999px;
          background-color: #E6DDD0;
          color: #5C4D3C;
        }

        .fc-btn-logout {
          padding: 8px 14px;
          border-radius: 10px;
          background-color: #FFFFFF;
          color: #6E655D;
          border: 1px solid #DFD7CC;
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
          transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease, transform 0.15s ease;
        }

        .fc-btn-logout:hover {
          background-color: #F3EFEA;
          color: #2C2621;
          border-color: #C9BEB0;
        }

        .fc-btn-logout:active {
          transform: scale(0.985);
        }

        .fc-btn-primary-nav {
          padding: 8px 16px;
          border-radius: 10px;
          background-color: #2C2621;
          color: #FAF8F5;
          text-decoration: none;
          font-size: 13px;
          font-weight: 500;
          transition: background-color 0.2s ease, transform 0.15s ease;
        }

        .fc-btn-primary-nav:hover {
          background-color: #433A33;
        }

        /* Floating Widget Triggers */
        .fc-float-cskh {
          position: fixed;
          bottom: 24px;
          left: 24px;
          background-color: #FFFFFF;
          color: #2C2621;
          border: 1px solid #DFD7CC;
          padding: 11px 18px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          box-shadow: 0 10px 26px rgba(44, 38, 33, 0.08);
          display: inline-flex;
          align-items: center;
          gap: 8px;
          z-index: 999;
          transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1),
                      background-color 0.2s ease,
                      border-color 0.2s ease,
                      box-shadow 0.25s ease;
        }

        .fc-float-cskh:hover {
          transform: translateY(-2px);
          background-color: #F3EFEA;
          border-color: #C9BEB0;
          box-shadow: 0 14px 32px rgba(44, 38, 33, 0.12);
        }

        .fc-float-cskh:active {
          transform: scale(0.985);
        }

        .fc-float-kts {
          position: fixed;
          bottom: 24px;
          right: 24px;
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #2C2621;
          padding: 11px 20px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          box-shadow: 0 12px 28px rgba(44, 38, 33, 0.18);
          display: inline-flex;
          align-items: center;
          gap: 8px;
          z-index: 999;
          transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1),
                      background-color 0.2s ease,
                      box-shadow 0.25s ease;
        }

        .fc-float-kts:hover {
          transform: translateY(-2px);
          background-color: #433A33;
          box-shadow: 0 16px 34px rgba(44, 38, 33, 0.24);
        }

        .fc-float-kts:active {
          transform: scale(0.985);
        }

        .fc-status-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background-color: #4A6344;
          display: inline-block;
        }

        .fc-accent-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background-color: #C9A989;
          display: inline-block;
        }

        @media (max-width: 768px) {
          .fc-header-inner {
            padding: 10px 16px;
          }
          .fc-brand-sub,
          .fc-nav-divider {
            display: none;
          }
          .fc-float-cskh {
            bottom: 16px;
            left: 16px;
            padding: 10px 14px;
            font-size: 12.5px;
          }
          .fc-float-kts {
            bottom: 16px;
            right: 16px;
            padding: 10px 15px;
            font-size: 12.5px;
          }
        }
      `}</style>

      <div className="fc-app-shell">
        <HeaderNav user={user} handleLogout={handleLogout} />

        <Routes>
          <Route path="/" element={<ProductList />} />
          <Route path="/products/:id" element={<ProductDetail />} />

          {/* Chặn khách vãng lai vào Giỏ hàng & Xác nhận đặt hàng */}
          <Route
            path="/cart"
            element={
              <ProtectedRoute allowedRoles={['USER', 'CUSTOMER', 'ADMIN']}>
                <Cart />
              </ProtectedRoute>
            }
          />
          <Route
            path="/checkout-review"
            element={
              <ProtectedRoute allowedRoles={['USER', 'CUSTOMER', 'ADMIN']}>
                <CheckoutReview />
              </ProtectedRoute>
            }
          />

          <Route path="/payment-result" element={<PaymentResult />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          <Route
            path="/my-orders"
            element={
              <ProtectedRoute allowedRoles={['USER', 'CUSTOMER', 'ADMIN']}>
                <MyOrders />
              </ProtectedRoute>
            }
          />

          <Route
            path="/cskh"
            element={
              <ProtectedRoute allowedRoles={['CSKH', 'ADMIN']}>
                <CskhDashboard />
              </ProtectedRoute>
            }
          />

          <Route
            path="/logistics"
            element={
              <ProtectedRoute allowedRoles={['LOGISTICS', 'ADMIN']}>
                <LogisticsDashboard />
              </ProtectedRoute>
            }
          />

          <Route
            path="/tax-management"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <TaxManagement />
              </ProtectedRoute>
            }
          />

          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminDashboard />
              </ProtectedRoute>
            }
          />
        </Routes>

        {authPromptToast && (
          <div
            role="status"
            aria-live="polite"
            style={{
              position: 'fixed',
              bottom: '82px',
              left: '50%',
              transform: 'translateX(-50%)',
              backgroundColor: '#2C2621',
              color: '#FAF8F5',
              border: '1px solid #8C6D53',
              padding: '12px 20px',
              borderRadius: '12px',
              fontSize: '13.5px',
              fontWeight: 500,
              boxShadow: '0 12px 30px rgba(44, 38, 33, 0.22)',
              zIndex: 1300
            }}
          >
            {authPromptToast}
          </div>
        )}

        {!shouldHideFloatingWidgets && (
          <>
            <button
              type="button"
              onClick={handleOpenCskh}
              className="fc-float-cskh"
            >
              <span className="fc-status-dot" />
              <span>
                {isAuthenticated ? 'Live Chat CSKH & Đổi Trả' : 'Đăng nhập để Chat CSKH'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleOpenKts}
              className="fc-float-kts"
            >
              <span className="fc-accent-dot" />
              <span>
                {isAuthenticated ? 'Hỏi AI KTS Virtual' : 'Đăng nhập để dùng AI KTS'}
              </span>
            </button>

            {isAuthenticated && (
              <>
                <KtsAssistantModal isOpen={showKtsModal} onClose={() => setShowKtsModal(false)} />
                <CskhSupportModal isOpen={showCskhModal} onClose={() => setShowCskhModal(false)} />
              </>
            )}
          </>
        )}
      </div>
    </CartProvider>
  );
}