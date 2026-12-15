import axios from 'axios';

const axiosClient = axios.create({
  baseURL: 'http://localhost:8005/api/v1',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor tự động đính kèm Token JWT cho tất cả API cần bảo mật
axiosClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

export default axiosClient;