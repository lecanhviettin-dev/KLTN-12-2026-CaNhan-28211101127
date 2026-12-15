import axiosClient from './axiosClient';

export const authApi = {
  // 1. API Đăng ký (gửi JSON)
  register: (data) => {
    return axiosClient.post('/auth/register', data);
  },

  // 2. API Đăng nhập (dùng URLSearchParams để tương thích chuẩn OAuth2 Password Bearer)
  login: (credentials) => {
    const params = new URLSearchParams();
    params.append('username', credentials.email); // OAuth2 FastAPI dùng key là 'username'
    params.append('password', credentials.password);

    return axiosClient.post('/auth/login', params, {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });
  },

  // 3. API lấy thông tin người dùng đang đăng nhập
  getProfile: () => {
    return axiosClient.get('/auth/me');
  },
};