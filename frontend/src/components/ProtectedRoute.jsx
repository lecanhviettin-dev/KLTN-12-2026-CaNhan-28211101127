import React from 'react';
import { Navigate } from 'react-router-dom';

export default function ProtectedRoute({ allowedRoles, children }) {
  const userInfoStr = localStorage.getItem('user_info');
  const token = localStorage.getItem('access_token');

  if (!token || !userInfoStr) {
    alert('Vui lòng đăng nhập để truy cập tính năng này!');
    return <Navigate to="/login" replace />;
  }

  try {
    const user = JSON.parse(userInfoStr);
    const role = String(user.role || '').trim().toUpperCase();
    if (!allowedRoles.includes(role)) {
      alert(`⚠️ Tài khoản vai trò [${user.role}] không có quyền truy cập trang này!`);
      return <Navigate to="/" replace />;
    }
  } catch (e) {
    return <Navigate to="/login" replace />;
  }

  return children;
}